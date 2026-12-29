import {normalizeShippingCost,normalizeShippingCarrier,type ShippingCostInput} from "../shared/dukkan-shipping-cost";
import type {Pool,PoolClient} from "pg";
import {randomUUID} from "node:crypto";
import {b2bOrderStockDeducted,takeOverB2BOrderStock} from "./b2b-order-stock";
import {linkedB2BParty} from "./dukkan-b2b-customers";
import {isValidB2BOrderId} from "./b2b-order-reference-schema";
import {ADMIN_PAID_B2B_ORDER_SQL,SHIPPED_BOXES_SQL} from "./b2b-approved-order-filter";
import {orderedBoxes} from "../shared/b2b-order-shipments";

type DB=Pool|PoolClient;
const fail=(message:string,status=409):never=>{throw Object.assign(new Error(message),{status});};
const cents=(value:unknown)=>Math.round(Number(value)*100);
const money=(value:number)=>value/100;
const clean=(value:unknown)=>String(value??"").trim();
const note="Çalışkan B2B müşterisi";
const quantity=(line:any)=>{
  const n=Number(line.totalUnits||Number(line.quantity)*Number(line.unitsPerBox||1));
  if(!Number.isSafeInteger(n)||n<=0||n>999999999)fail("Sipariş ürün miktarı doğrulanamadı.");
  return n;
};
const paidStatus=(order:any)=>["paid","completed","shipped","delivered"].includes(clean(order.status).toLowerCase())&&
  ((order.payment_method==="card"&&clean(order.payment_status).toLowerCase()==="success")||
   (order.payment_method==="bank_transfer"&&order.payment_status==="bank_confirmed"));
function orderTotals(order:any){
  const items: any[]=Array.isArray(order.items)?order.items:[];
  if(!items.length||items.length>200)fail("Sipariş ürün bilgileri eksik.");
  const weights:number[]=items.map((item:any)=>{
    if(!clean(item.productId)||item.supplierId||item.marketplaceRevisionId)fail("Pazaryeri veya bağlantısız ürün içeren sipariş otomatik faturalanamaz.");
    quantity(item);
    const v=cents(item.total);
    if(!Number.isSafeInteger(v)||v<=0||v>99999999900)fail("Sipariş satır tutarı doğrulanamadı.");
    return v;
  });
  const sum=weights.reduce((a,b)=>a+b,0),total=cents(order.total_amount);
  if(!Number.isSafeInteger(sum)||!Number.isSafeInteger(total)||total<=0||total>99999999900)fail("Sipariş toplamı doğrulanamadı.");
  if(sum===total)return {items,allocated:weights,total};
  const discount=order.checkout_trace?.bankTransferDiscount;
  if(order.payment_method!=="bank_transfer"||!discount||cents(discount.subtotal)!==sum||cents(discount.total)!==total||
    cents(discount.discountAmount)!==sum-total||total>sum)fail("Ödeme ve ürün toplamları farklı. İndirim veya ek ücret manuel olarak incelenmelidir.");
  // Allocate the verified EFT discount in integer cents, preserving the paid total exactly.
  const scaled=weights.map(w=>BigInt(w)*BigInt(total));
  const allocated=scaled.map(v=>Number(v/BigInt(sum)));
  const rank=scaled.map((v,i)=>({i,rem:v%BigInt(sum)})).sort((a,b)=>a.rem===b.rem?a.i-b.i:a.rem>b.rem?-1:1);
  let remainder=total-allocated.reduce((a,b)=>a+b,0);
  for(const entry of rank){if(remainder<=0)break;allocated[entry.i]++;remainder--;}
  if(allocated.some(v=>v<=0)||remainder!==0)fail("İndirim ürünlere güvenli biçimde dağıtılamadı.");
  return {items,allocated,total};
}
// Dükkan stores two-decimal net unit prices. Split at adjacent cent prices
// only when needed and reject unrepresentable totals rather than changing the payment.
export function splitB2BInvoiceLine(qty:number,gross:number,taxRate:number){
  const center=Math.round(gross*100/(100+taxRate));
  for(let offset=0;offset<=5;offset++){
    for(const net of offset===0?[center]:[center-offset,center+offset]){
      if(net<0)continue;
      const low=Math.floor(net/qty),highQty=net-low*qty;
      const groups=[{quantity:qty-highQty,price:low},{quantity:highQty,price:low+1}].filter(g=>g.quantity>0);
      const parts=groups.map(g=>{const n=g.quantity*g.price;const tax=Math.round(n*taxRate/100);return {quantity:g.quantity,unitPrice:g.price,net:n,tax,total:n+tax};});
      if(parts.reduce((a,b)=>a+b.total,0)===gross)return parts;
    }
  }
  return fail("Seçilen KDV ile ödeme toplamı kuruş düzeyinde eşleşmiyor. Faturayı muhasebe kontrolüyle hazırlayın.");
}
async function loadOrder(db:DB,orderId:string,lock=false){
  if(!isValidB2BOrderId(orderId))fail("Geçersiz sipariş.",400);
  const r=await db.query("SELECT id,order_number,status,payment_method,payment_status,total_amount,items,billing_details,shipping_method,shipping_details,customer_email,checkout_trace,created_at,user_id,fulfillment_status FROM b2b_orders WHERE id::text=$1"+(lock?" FOR UPDATE":""),[orderId]);
  const order=r.rows[0];
  if(!order)fail("Sipariş bulunamadı.",404);
  if(!clean(order.order_number)||/^(DEMO|TEST|SAMPLE)-/i.test(order.order_number))fail("Test veya numarasız sipariş faturalanamaz.");
  if(order.fulfillment_status==="cancelled")fail("İptal edilmiş sipariş için yeni fatura oluşturulamaz; mevcut tahsilat ve faturayı muhasebeden kontrol edin.");
  if(!paidStatus(order))fail("Yalnız ödemesi doğrulanmış, stok kontrolü tamamlanmış siparişler faturalanabilir.");
  return order;
}
async function linkedProducts(db:DB,storeId:number,items:any[]){
  const ids=[...new Set(items.map(item=>clean(item.productId)))];
  const r=await db.query("SELECT id,b2b_product_id,name,stock FROM dukkan_products WHERE store_id=$1 AND b2b_product_id=ANY($2::text[]) AND archived_at IS NULL AND deleted_at IS NULL ORDER BY id",[storeId,ids]);
  const byId=new Map<string,any>(r.rows.map(row=>[String(row.b2b_product_id),row]));
  if(ids.some(id=>!byId.has(id)))fail("Siparişin tüm ürünleri seçili mağazanın aktif ürün kartlarıyla eşleşmelidir.");
  return byId;
}
export async function previewB2BInvoice(db:DB,storeId:number,orderId:string){
  const existing=(await db.query("SELECT id,invoice_no,store_id,status,shipping_type,shipping_cost_payer,shipping_cost_amount FROM dukkan_invoices WHERE b2b_order_id=$1",[orderId])).rows[0];
  if(existing){
    if(String(existing.store_id)!==String(storeId))fail("Sipariş başka mağazada faturalanmış.");
    return {existing};
  }
  const order=await loadOrder(db,orderId);
  const {items,allocated,total}=orderTotals(order);
  const products=await linkedProducts(db,storeId,items);
  const parties=(await db.query("SELECT p.id,p.name,p.tax_number,p.email,EXISTS(SELECT 1 FROM dukkan_b2b_party_links l WHERE l.store_id=p.store_id AND l.party_id=p.id) AS is_b2b_customer FROM dukkan_parties p WHERE p.store_id=$1 AND p.type IN ('customer','both') ORDER BY p.name,p.id LIMIT 10000",[storeId])).rows;
  const billing=order.billing_details||{};
  const tax=clean(billing.taxNumber);
  const email=clean(order.customer_email).toLowerCase();
  const matches=tax?parties.filter(p=>clean(p.tax_number)===tax):parties.filter(p=>email&&clean(p.email).toLowerCase()===email);
  const linkedParty=await linkedB2BParty(db,storeId,order.user_id);
  return {stockDeducted:await b2bOrderStockDeducted(db,orderId),orderNumber:order.order_number,total:money(total),paymentMethod:order.payment_method,shippingType:order.shipping_method==="freight"?"Ambar":order.shipping_method==="cargo"?"Kargo":"",
    shippingCarrierName:clean(order.shipping_details?.carrier||order.shipping_details?.companyName),customer:clean(billing.companyName)||clean(order.customer_email),taxNumber:tax,
    suggestedPartyId:linkedParty?String(linkedParty):matches.length===1?String(matches[0].id):"",
    linkedPartyId:linkedParty?String(linkedParty):"",
    parties,lines:items.map((item:any,i:number)=>({name:products.get(clean(item.productId)).name,quantity:quantity(item),stock:Number(products.get(clean(item.productId)).stock),productId:String(products.get(clean(item.productId)).id),gross:money(allocated[i])}))};
}
export async function postB2BInvoice(c:PoolClient,storeId:number,orderId:string,actor:number,input:ShippingCostInput & {partyId:number;taxRates:number[];stockMode:"already_applied"|"deduct";confirmed:boolean;date?:string;shippingType?:string;packageCount?:number|null}){
  // The advisory lock also serializes retries before any financial/stock writes.
  await c.query("SELECT pg_advisory_xact_lock(hashtext($1))",["dukkan-b2b-invoice:"+orderId]);
  const previous=(await c.query("SELECT id,invoice_no,store_id,status,shipping_type,shipping_cost_payer,shipping_cost_amount FROM dukkan_invoices WHERE b2b_order_id=$1",[orderId])).rows[0];
  if(previous){if(String(previous.store_id)!==String(storeId))fail("Sipariş başka mağazada faturalanmış.");if(previous.status==="voided")fail("Bu siparişin faturası iptal edilmiş. Tahsilat ve stok kontrolü olmadan yeniden fatura oluşturulamaz.");return previous;}
  if(!input.confirmed)fail("Cari, KDV, stok ve tahsilat kontrolünü onaylayın.",400);
  const order=await loadOrder(c,orderId,true);
  const {items,allocated,total}=orderTotals(order);
  if(input.taxRates.length!==items.length)fail("Her ürün için KDV oranı seçilmeli.",400);
  if(order.payment_method==="card"&&input.stockMode!=="already_applied")fail("Kart siparişinin stoğu ödeme sırasında düşürüldüğü için ikinci stok çıkışı yapılamaz.");
  const products=await linkedProducts(c,storeId,items);
  const party=(await c.query("SELECT id,type,name,tax_number FROM dukkan_parties WHERE store_id=$1 AND id=$2 FOR UPDATE",[storeId,input.partyId])).rows[0];
  if(!party||!["customer","both"].includes(party.type))fail("Seçili müşteri carisi bu mağazada bulunamadı.");
  const linkedParty=await linkedB2BParty(c,storeId,order.user_id);
  if(linkedParty&&String(linkedParty)!==String(input.partyId))fail("Siparişin bağlı olduğu B2B müşteri carisini seçin.");
  const tax=clean(order.billing_details?.taxNumber);
  if(tax&&clean(party.tax_number)&&tax!==clean(party.tax_number))fail("Siparişin vergi numarası ile seçili carinin vergi numarası farklı.");
  const duplicate=await c.query("SELECT 1 FROM dukkan_invoices WHERE store_id=$1 AND (source_document_no=$2 OR invoice_no=$2) UNION ALL SELECT 1 FROM dukkan_cari_import_entries WHERE store_id=$1 AND document_no=$2 AND voided_at IS NULL LIMIT 1",[storeId,order.order_number]);
  if(duplicate.rowCount)fail("Bu sipariş numarasıyla kayıtlı belge zaten bulunuyor. Mükerrer fatura oluşturulmadı.");
  const lines=items.flatMap((item:any,i:number)=>splitB2BInvoiceLine(quantity(item),allocated[i],input.taxRates[i]).map(line=>({...line,taxRate:input.taxRates[i],productId:products.get(clean(item.productId)).id})));
  const subtotal=lines.reduce((s,l)=>s+l.net,0),taxTotal=lines.reduce((s,l)=>s+l.tax,0);
  if(subtotal+taxTotal!==total)fail("Fatura toplamı ödenen tutarla eşleşmiyor.");
  const shippingCost=normalizeShippingCost("sale",input.shippingType,input,{required:true});
  const carrier=normalizeShippingCarrier("sale",input.shippingType,input.shippingCarrierName??(order.shipping_details?.carrier||order.shipping_details?.companyName));
  const inserted=await c.query("INSERT INTO dukkan_invoices(store_id,party_id,kind,invoice_no,issued_at,subtotal,tax_total,grand_total,request_key,created_by,source_document_no,b2b_order_id,shipping_type,package_count,shipping_cost_payer,shipping_cost_amount,shipping_carrier_name) VALUES($1,$2,'sale',nextval('dukkan_invoice_number_seq')::text,COALESCE($10::date,(NOW() AT TIME ZONE 'Europe/Istanbul')::date),$3,$4,$5,$6,$7,$8,$9,NULLIF($11::text,''),$12,$13,$14,$15) RETURNING id,invoice_no,store_id,shipping_type,package_count,shipping_cost_payer,shipping_cost_amount",[storeId,input.partyId,money(subtotal),money(taxTotal),money(total),randomUUID(),actor,order.order_number,orderId,input.date||null,input.shippingType||null,input.shippingType?input.packageCount??null:null,shippingCost.payer,shippingCost.amount,carrier]);
  const invoice=inserted.rows[0];
  // Update stock only when the verified payment path did not already do so.
  const alreadyOut=await takeOverB2BOrderStock(c,storeId,orderId);
  for(const line of lines){
    const checked=await c.query("SELECT id,purchase_price FROM dukkan_products WHERE store_id=$1 AND id=$2 AND archived_at IS NULL AND deleted_at IS NULL FOR UPDATE",[storeId,line.productId]);
    if(!checked.rowCount)fail("Ürün artık aktif değil.");
    if(input.stockMode==="deduct"&&!alreadyOut.has(String(line.productId))){
      const changed=await c.query("UPDATE dukkan_products SET stock=stock-$3 WHERE store_id=$1 AND id=$2 AND deleted_at IS NULL AND archived_at IS NULL RETURNING id",[storeId,line.productId,line.quantity]);
      if(!changed.rowCount)fail("Ürün artık bu mağazada aktif değil. Hiçbir fatura veya hareket kaydedilmedi.");
    }
    await c.query("INSERT INTO dukkan_invoice_lines(invoice_id,product_id,quantity,unit_price,tax_rate,line_total,recorded_unit_cost) VALUES($1,$2,$3,$4,$5,$6,$7)",[invoice.id,line.productId,line.quantity,money(line.unitPrice),line.taxRate,money(line.total),Number(checked.rows[0]?.purchase_price)>0?checked.rows[0].purchase_price:null]);
    await c.query("INSERT INTO dukkan_stock_movements(store_id,product_id,delta,reason,invoice_id,note,created_by) VALUES($1,$2,$3,'sale',$4,$5,$6)",[storeId,line.productId,-line.quantity,invoice.id,note+" · Sipariş "+order.order_number,actor]);
  }
  // Verified payment is recorded against the same invoice, not as a fabricated bank deposit.
  await c.query("INSERT INTO dukkan_cari_entries(store_id,party_id,debit,credit,description,invoice_id) VALUES($1,$2,$3,0,$4,$5),($1,$2,0,$3,$6,$5)",[storeId,input.partyId,money(total),note+" · Satış "+invoice.invoice_no,invoice.id,note+" · Doğrulanmış tahsilat "+order.order_number]);
  return invoice;
}
/** The Siparişler queue for the sales screen: collected payments only, so transfers awaiting bank approval never appear. */
export async function listB2BSalesOrders(db:DB,storeId:number,search=""){
  const term=search.trim().slice(0,160).replace(/[\\%_]/g,"\\$&");
  const r=await db.query("SELECT id::text AS id,order_number,COALESCE(NULLIF(billing_details->>'companyName',''),customer_email,'B2B müşteri') AS customer,status,payment_method,shipping_method,total_amount,created_at,fulfillment_status,items,"+SHIPPED_BOXES_SQL+",(SELECT jsonb_build_object('id',i.id::text,'invoice_no',i.invoice_no,'status',i.status) FROM dukkan_invoices i WHERE i.b2b_order_id=b2b_orders.id::text AND i.store_id=$1 LIMIT 1) AS invoice FROM b2b_orders WHERE ("+ADMIN_PAID_B2B_ORDER_SQL+") AND ($2='' OR concat_ws(' ',order_number,customer_email,billing_details->>'companyName') ILIKE '%'||$2||'%') ORDER BY created_at DESC LIMIT 250",[storeId,term]);
  return r.rows.map(({items,...row})=>({...row,ordered_boxes:orderedBoxes(items)}));
}
export async function listB2BReturnReceipts(db:DB,storeId:number){
  const rows=await db.query("SELECT r.id::text,r.order_number,r.status,r.reason,r.created_at,o.id::text AS order_id,i.id AS invoice_id,receipt.return_id AS received_id,COALESCE(p.name,NULLIF(o.billing_details->>'companyName',''),o.customer_email,'B2B müşteri') AS customer FROM b2b_returns r JOIN b2b_orders o ON o.order_number=r.order_number AND o.user_id=r.user_id LEFT JOIN dukkan_invoices i ON i.b2b_order_id=o.id::text AND i.store_id=$1 AND i.status='posted' LEFT JOIN dukkan_parties p ON p.id=i.party_id AND p.store_id=i.store_id LEFT JOIN dukkan_b2b_return_receipts receipt ON receipt.return_id=r.id::text WHERE i.id IS NOT NULL OR EXISTS (SELECT 1 FROM dukkan_products dp JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(o.items)='array' THEN o.items ELSE '[]'::jsonb END) line(item) ON line.item->>'productId'=dp.b2b_product_id WHERE dp.store_id=$1) ORDER BY r.created_at DESC,r.id DESC LIMIT 200",[storeId]);
  return rows.rows;
}
async function returnInfo(db:DB,storeId:number,returnId:string,lock=false){
  if(!/^\d{1,20}$/.test(returnId))fail("Geçersiz iade.",400);
  const r=await db.query("SELECT r.id::text,r.order_number,r.status,o.id::text AS order_id,i.id AS invoice_id,p.name AS customer FROM b2b_returns r JOIN b2b_orders o ON o.order_number=r.order_number AND o.user_id=r.user_id JOIN dukkan_invoices i ON i.b2b_order_id=o.id::text AND i.store_id=$1 AND i.status='posted' JOIN dukkan_parties p ON p.id=i.party_id AND p.store_id=i.store_id WHERE r.id::text=$2"+(lock?" FOR UPDATE OF r,o":""),[storeId,returnId]);
  const row=r.rows[0];
  if(!row||row.status!=="approved")fail("Onaylı iade ve bağlantılı B2B satış faturası gerekli.");
  const received=(await db.query("SELECT return_id FROM dukkan_b2b_return_receipts WHERE return_id=$1",[returnId])).rows[0];
  const items=(await db.query<{product_id:string;name:string;sold:string;returned:string}>("SELECT l.product_id::text AS product_id,p.name,SUM(l.quantity)::numeric AS sold,COALESCE((SELECT SUM(rl.quantity) FROM dukkan_b2b_return_receipt_lines rl JOIN dukkan_b2b_return_receipts rr ON rr.return_id=rl.return_id WHERE rr.order_id=$3 AND rr.store_id=$1 AND rl.product_id=l.product_id),0) AS returned FROM dukkan_invoice_lines l JOIN dukkan_products p ON p.id=l.product_id AND p.store_id=$1 WHERE l.invoice_id=$2 GROUP BY l.product_id,p.name ORDER BY p.name",[storeId,row.invoice_id,row.order_id])).rows;
  return {...row,received:Boolean(received),items:items.map(i=>({...i,remaining:Math.max(0,Number(i.sold)-Number(i.returned))}))};
}
export const previewB2BReturn=(db:DB,storeId:number,returnId:string)=>returnInfo(db,storeId,returnId);
export async function receiveB2BReturn(c:PoolClient,storeId:number,returnId:string,actor:number,input:{confirmed:boolean;lines:{productId:number;quantity:number}[]}){
  if(!input.confirmed)fail("İade ürünlerinin fiziksel olarak teslim alındığını doğrulayın.",400);
  await c.query("SELECT pg_advisory_xact_lock(hashtext($1))",["dukkan-b2b-return:"+returnId]);
  const info=await returnInfo(c,storeId,returnId,true);
  if(info.received)return {alreadyReceived:true};
  if(new Set(input.lines.map(l=>l.productId)).size!==input.lines.length)fail("Aynı ürün birden çok satırda bulunamaz.",400);
  for(const line of input.lines){
    const product=info.items.find((p:{product_id:string;remaining:number})=>String(p.product_id)===String(line.productId));
    if(!product||line.quantity>product.remaining)fail("İade miktarı kalan satış miktarını aşıyor.");
  }
  await c.query("INSERT INTO dukkan_b2b_return_receipts(return_id,order_id,store_id,created_by) VALUES($1,$2,$3,$4)",[returnId,info.order_id,storeId,actor]);
  for(const line of input.lines){
    const changed=await c.query("UPDATE dukkan_products SET stock=stock+$3 WHERE store_id=$1 AND id=$2 AND deleted_at IS NULL AND archived_at IS NULL RETURNING id",[storeId,line.productId,line.quantity]);
    if(!changed.rowCount)fail("İade ürünü bu mağazada aktif değil.");
    await c.query("INSERT INTO dukkan_b2b_return_receipt_lines(return_id,product_id,quantity) VALUES($1,$2,$3)",[returnId,line.productId,line.quantity]);
    await c.query("INSERT INTO dukkan_stock_movements(store_id,product_id,delta,reason,note,created_by) VALUES($1,$2,$3,'sale_return',$4,$5)",[storeId,line.productId,line.quantity,note+" · "+info.customer+" · İade #"+returnId+" · Sipariş "+info.order_number,actor]);
  }
  return {ok:true};
}
export async function unpostedB2BProductSales(db:DB,storeId:number,productId:number){
  // Separate source evidence from posted stock totals; never infer a quantity for returns.
  const r=await db.query("SELECT o.id::text AS order_id,o.order_number,o.created_at,o.status,o.payment_method,COALESCE(o.billing_details->>'companyName','B2B müşteri') AS customer,line.item->>'totalUnits' AS units,line.item->>'quantity' AS boxes,line.item->>'unitsPerBox' AS box_size,line.item->>'total' AS total,EXISTS(SELECT 1 FROM dukkan_stock_movements m WHERE m.b2b_order_id=o.id::text AND m.product_id=p.id AND m.store_id=p.store_id AND m.voided_at IS NULL) AS stock_deducted FROM dukkan_products p JOIN b2b_orders o ON o.items @> jsonb_build_array(jsonb_build_object('productId',p.b2b_product_id)) CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(o.items)='array' THEN o.items ELSE '[]'::jsonb END) line(item) WHERE p.store_id=$1 AND p.id=$2 AND line.item->>'productId'=p.b2b_product_id AND COALESCE(line.item->>'supplierId','')='' AND COALESCE(o.order_number,'') !~* '^(DEMO|TEST|SAMPLE)-' AND o.status IN ('paid','paid_stock_review','completed','shipped','delivered') AND ((o.payment_method='card' AND LOWER(o.payment_status)='success') OR (o.payment_method='bank_transfer' AND o.payment_status='bank_confirmed')) AND NOT EXISTS(SELECT 1 FROM dukkan_invoices i WHERE i.b2b_order_id=o.id::text) ORDER BY o.created_at DESC,o.id DESC LIMIT 100",[storeId,productId]);
  return r.rows.map(row=>({...row,quantity:Number(row.units)||Number(row.boxes)*Number(row.box_size||1)})).filter(row=>Number.isSafeInteger(row.quantity)&&row.quantity>0);
}
