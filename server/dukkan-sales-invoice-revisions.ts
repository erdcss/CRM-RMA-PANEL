import {normalizeShippingCost,normalizeShippingCarrier,type ShippingCostInput} from "../shared/dukkan-shipping-cost";
import type {PoolClient} from "pg";
import {resolveFreightSelection} from "./dukkan-logistics";

export type EditableInvoiceLine = {
  productId:number; quantity:number; unitPrice:number; taxRate:number;
};
export type SalesInvoiceRevision = {
  storeId:number; invoiceId:number; actorId:number; expectedRevision:number;
  action:"edit"|"delete";
  payload?:ShippingCostInput & {partyId:number;date?:string;time?:string;kind:"sale"|"sale_return"|"purchase"|"purchase_return";lines:EditableInvoiceLine[];shippingType?:string;packageCount?:number|null;freightCompanyId?:number|null};
};
const fail=(message:string,status=409):never=>{
  throw Object.assign(new Error(message),{status});
};
const cents=(n:number)=>Math.round((n+Number.EPSILON)*100)/100;
const milli=(n:number)=>Number(n.toFixed(3));

/** Revise a posted, internal purchase or sales document in one database transaction.
 * The row lock + revision prevent stale edits. All stock and cari deltas
 * are recalculated, with an immutable before/after audit snapshot.
 */
export async function reviseDukkanSalesInvoice(c:PoolClient,input:SalesInvoiceRevision){
  const {storeId,invoiceId,actorId,action,expectedRevision}=input;
  const source=await c.query("SELECT b2b_order_id FROM dukkan_invoices WHERE store_id=$1 AND id=$2",[storeId,invoiceId]);
  const orderId=source.rows[0]?.b2b_order_id;
  let order:any=null;
  if(orderId){
    const locked=await c.query("SELECT id,fulfillment_status,status,EXISTS(SELECT 1 FROM b2b_order_shipments s WHERE s.order_id=b2b_orders.id::text AND s.voided_at IS NULL) AS partly_shipped FROM b2b_orders WHERE id::text=$1 FOR UPDATE",[orderId]);
    order=locked.rows[0];
    if(!order)fail("Bağlantılı B2B siparişi bulunamadı.");
  }
  const original=await c.query(
    "SELECT * FROM dukkan_invoices WHERE store_id=$1 AND id=$2 FOR UPDATE",
    [storeId,invoiceId]
  );
  if(!original.rowCount)fail("Bu mağazada fatura bulunamadı",404);
  const doc=original.rows[0];
  const b2b=Boolean(doc.b2b_order_id);
  if(b2b&&String(doc.b2b_order_id)!==String(orderId))fail("Sipariş bağlantısı değişti; faturayı yenileyin.");
  if(!["sale","sale_return","purchase","purchase_return"].includes(doc.kind))fail("Desteklenmeyen fatura türü",403);
  if(doc.status!=="posted")fail("Bu fatura daha önce silinmiş veya iptal edilmiş");
  if(Number(doc.revision)!==expectedRevision)
    fail("Fatura başka bir kullanıcı tarafından değiştirildi. Listeyi yenileyin.");
  if(action==="edit"&&(!input.payload||input.payload.kind!==doc.kind))
    fail("Fatura türü değiştirilemez. Gerekirse yeni fatura düzenleyin.",400);

  const previous=await c.query(
    "SELECT product_id,quantity,unit_price,tax_rate,line_total,recorded_unit_cost FROM dukkan_invoice_lines WHERE invoice_id=$1 ORDER BY id",
    [invoiceId]
  );
  const oldState={invoice:doc,lines:previous.rows};
  const data=input.payload;
  if(b2b&&action==="edit"&&String(data!.partyId)!==String(doc.party_id))fail("Doğrulanmış B2B tahsilatı bağlı müşteri carisinde korunmalıdır.");
  if(b2b&&action==="delete"&&(order?.partly_shipped===true||[order?.fulfillment_status,order?.status].some(v=>["shipped","delivered","completed"].includes(String(v).toLowerCase()))))fail("Sevk edilmiş B2B siparişinin faturası silinemez. İade sürecini kullanın.");
  if(action==="edit"){
    const party=await c.query("SELECT id FROM dukkan_parties WHERE store_id=$1 AND id=$2",[storeId,data!.partyId]);
    if(!party.rowCount)fail("Seçilen cari hesap bu mağazada bulunamadı",404);
  }
  const calculated=(action==="edit"?data!.lines:[]).map(line=>{
    const net=cents(line.quantity*cents(line.unitPrice));
    const tax=cents(net*line.taxRate/100);
    return {...line,total:cents(net+tax),net,tax};
  });
  const sign=doc.kind==="purchase"||doc.kind==="sale_return"?1:-1;
  const quantities=(lines:Array<{productId:number;quantity:number}>)=>{
    const result=new Map<number,number>();
    for(const line of lines)
      result.set(line.productId,milli((result.get(line.productId)||0)+Number(line.quantity)));
    return result;
  };
  const before=quantities(previous.rows.map(row=>({productId:Number(row.product_id),quantity:Number(row.quantity)})));
  const after=quantities(calculated);
  const productIds=[...new Set([...before.keys(),...after.keys()])].sort((a,b)=>a-b);
  if(b2b&&(action==="delete"||productIds.some(p=>(before.get(p)||0)!==(after.get(p)||0)))){
    const received=await c.query("SELECT 1 FROM dukkan_b2b_return_receipts WHERE store_id=$1 AND order_id=$2 LIMIT 1",[storeId,orderId]);
    if(received.rowCount)fail("Fiziksel iade kaydı bulunan B2B faturasında ürün miktarı değiştirilemez veya fatura silinemez.");
  }
  const costs=new Map<number,string|null>();
  for(const productId of productIds){
    const delta=milli(sign*((after.get(productId)||0)-(before.get(productId)||0)));
    if(after.has(productId)){
      const eligible=await c.query("SELECT id,purchase_price FROM dukkan_products WHERE store_id=$1 AND id=$2 AND (archived_at IS NULL AND deleted_at IS NULL OR $3::boolean) FOR UPDATE",[storeId,productId,before.has(productId)]);
      if(!eligible.rowCount)fail("Ürün bu mağazaya ait değil veya aktif değil: "+productId);
      if(doc.kind==="sale"){const prior=previous.rows.filter(r=>Number(r.product_id)===productId);const known=prior.length&&prior.every(r=>r.recorded_unit_cost!=null&&String(r.recorded_unit_cost)===String(prior[0].recorded_unit_cost));costs.set(productId,prior.length?(known?String(prior[0].recorded_unit_cost):null):Number(eligible.rows[0]?.purchase_price)>0?String(eligible.rows[0].purchase_price):null);}
    }
    if(delta===0)continue;
    const updated=await c.query(
      "UPDATE dukkan_products SET stock=stock+$3 WHERE store_id=$1 AND id=$2 AND ($4::boolean OR $3::numeric>=0 OR stock+$3>=0) RETURNING id",
      [storeId,productId,delta,doc.kind==="sale"]
    );
    if(!updated.rowCount)fail(doc.kind==="sale"?"Ürün bu mağazaya ait değil: "+productId:"Stok yetersiz veya ürün bu mağazaya ait değil: "+productId);
  }

  // Existing ledger postings are replaced, not double-booked. Other payments
  // and unrelated manual stock/cari movements are never modified.
  await c.query("DELETE FROM dukkan_stock_movements WHERE store_id=$1 AND invoice_id=$2",[storeId,invoiceId]);
  // B2B verified collection is real money: keep its credit on both edit and void.
  // Only the invoice debit is replaced; unrelated payment records are never erased.
  if(b2b)await c.query("DELETE FROM dukkan_cari_entries WHERE store_id=$1 AND invoice_id=$2 AND payment_id IS NULL AND debit>0 AND credit=0",[storeId,invoiceId]);
  else await c.query("DELETE FROM dukkan_cari_entries WHERE store_id=$1 AND invoice_id=$2",[storeId,invoiceId]);
  let changed;
  if(action==="delete"){
    changed=await c.query(
      "UPDATE dukkan_invoices SET status='voided',revision=revision+1 WHERE store_id=$1 AND id=$2 RETURNING *",
      [storeId,invoiceId]
    );
  }else{
    const subtotal=cents(calculated.reduce((sum,line)=>sum+line.net,0));
    const taxTotal=cents(calculated.reduce((sum,line)=>sum+line.tax,0));
    const grandTotal=cents(subtotal+taxTotal);
    await c.query("DELETE FROM dukkan_invoice_lines WHERE invoice_id=$1",[invoiceId]);
    for(const line of calculated){
      await c.query(
        "INSERT INTO dukkan_invoice_lines(invoice_id,product_id,quantity,unit_price,tax_rate,line_total,recorded_unit_cost) VALUES($1,$2,$3,$4,$5,$6,$7)",
        [invoiceId,line.productId,line.quantity,cents(line.unitPrice),line.taxRate,line.total,costs.get(line.productId)??null]
      );
      await c.query(
        "INSERT INTO dukkan_stock_movements(store_id,product_id,delta,reason,invoice_id,created_by) VALUES($1,$2,$3,$4,$5,$6)",
        [storeId,line.productId,sign*line.quantity,doc.kind,invoiceId,actorId]
      );
    }
    const debit=doc.kind==="sale"||doc.kind==="purchase_return"?grandTotal:0;
    const credit=doc.kind==="sale_return"||doc.kind==="purchase"?grandTotal:0;
    await c.query(
      "INSERT INTO dukkan_cari_entries(store_id,party_id,debit,credit,description,invoice_id) VALUES($1,$2,$3,$4,$5,$6)",
      [storeId,data!.partyId,debit,credit,(b2b?"Çalışkan B2B müşterisi · Satış ":doc.kind+" ")+doc.invoice_no,invoiceId]
    );
    const freight=await resolveFreightSelection(c,storeId,doc.kind,data!.shippingType??doc.shipping_type,data!.freightCompanyId,doc);
    const shippingCost=normalizeShippingCost(doc.kind,data!.shippingType??doc.shipping_type,data!,{previous:doc});
    const carrier=normalizeShippingCarrier(doc.kind,data!.shippingType??doc.shipping_type,data!.shippingCarrierName,doc);
    changed=await c.query(
      "UPDATE dukkan_invoices SET party_id=$3,issued_at=COALESCE($4::date,issued_at),subtotal=$5,tax_total=$6,grand_total=$7,shipping_type=CASE WHEN $8::text IS NULL THEN shipping_type ELSE NULLIF($8::text,\'\') END,issued_time=CASE WHEN kind IN (\'purchase\',\'purchase_return\') THEN COALESCE($9::time,issued_time) ELSE issued_time END,package_count=CASE WHEN $8::text=\'\' THEN NULL WHEN $10::boolean THEN $11::integer ELSE package_count END,freight_company_id=$12,freight_snapshot=$13::jsonb,shipping_cost_payer=$14,shipping_cost_amount=$15,shipping_carrier_name=$16,revision=revision+1 WHERE store_id=$1 AND id=$2 RETURNING *",
      [storeId,invoiceId,data!.partyId,data!.date||null,subtotal,taxTotal,grandTotal,data!.shippingType??null,data!.time??null,data!.packageCount!==undefined,data!.packageCount??null,freight.id,JSON.stringify(freight.snapshot),shippingCost.payer,shippingCost.amount,carrier]
    );
  }
  await c.query(
    "INSERT INTO dukkan_invoice_audit(store_id,invoice_id,action,previous_data,next_data,changed_by) VALUES($1,$2,$3,$4::jsonb,$5::jsonb,$6)",
    [storeId,invoiceId,action,JSON.stringify(oldState),JSON.stringify({
      invoice:changed.rows[0],lines:action==="edit"?calculated:previous.rows
    }),actorId]
  );
  return changed.rows[0];
}
