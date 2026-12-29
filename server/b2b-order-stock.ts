import type {Pool,PoolClient} from "pg";

/** Stock of verified bank-transfer orders leaves the shop when the payment is
 * approved, not when the invoice is written. The posting carries b2b_order_id
 * and no invoice_id; the later invoice replaces it without a second deduction. */
export const B2B_ORDER_STOCK_SCHEMA=[
  "ALTER TABLE dukkan_stock_movements ADD COLUMN IF NOT EXISTS b2b_order_id TEXT",
  "CREATE UNIQUE INDEX IF NOT EXISTS dukkan_stock_b2b_order_unique ON dukkan_stock_movements(b2b_order_id,product_id) WHERE b2b_order_id IS NOT NULL AND voided_at IS NULL",
];
const fail=(message:string,status=409):never=>{throw Object.assign(new Error(message),{status});};
const openPostings="b2b_order_id=$1 AND invoice_id IS NULL AND voided_at IS NULL";

function orderUnits(items:unknown){
  const units=new Map<string,number>();
  for(const line of Array.isArray(items)?items:[]){
    const id=String(line?.productId??"").trim();
    // Supplier products have their own stock, handled by the marketplace code.
    if(!id||/^mp-[1-9]\d*$/.test(id)||line.supplierId||line.marketplaceRevisionId)continue;
    const n=Number(line.totalUnits||Number(line.quantity)*Number(line.unitsPerBox||1));
    if(!Number.isSafeInteger(n)||n<=0||n>999999999)fail("Sipariş ürün miktarı doğrulanamadı.");
    units.set(id,(units.get(id)||0)+n);
  }
  // A fixed lock order keeps two concurrent approvals from deadlocking.
  return [...units].sort((a,b)=>a[0]<b[0]?-1:1);
}

/** Caller holds the order row lock in a transaction. Like an invoice, a paid sale
 * may take the shop stock below zero; the public B2B stock stops at zero. */
export async function deductB2BOrderStock(c:PoolClient,order:{id:unknown;order_number:unknown;items:unknown},actor:number){
  const orderId=String(order.id);
  const done=await c.query("SELECT 1 FROM dukkan_stock_movements WHERE "+openPostings+" LIMIT 1",[orderId]);
  if(done.rows.length)return {deducted:0,alreadyDeducted:true};
  let deducted=0;
  for(const [productId,units] of orderUnits(order.items)){
    const shop=await c.query("UPDATE dukkan_products SET stock=stock-$2 WHERE b2b_product_id=$1 RETURNING id,store_id",[productId,units]);
    if(!shop.rows[0]){
      // No shop card: only the B2B catalog keeps this product's stock.
      await c.query("UPDATE b2b_products SET stock=GREATEST(0,stock-$2),updated_at=NOW() WHERE id::text=$1",[productId,units]);
      continue;
    }
    await c.query("INSERT INTO dukkan_stock_movements(store_id,product_id,delta,reason,note,created_by,b2b_order_id) VALUES($1,$2,$3,'sale',$4,$5,$6)",
      [shop.rows[0].store_id,shop.rows[0].id,-units,"Çalışkan B2B müşterisi · Sipariş "+String(order.order_number),actor,orderId]);
    deducted++;
  }
  return {deducted,alreadyDeducted:false};
}

/** For orders approved before stock was deducted at approval. */
export async function deductApprovedOrderStock(c:PoolClient,storeId:number,orderId:string,actor:number){
  const order=(await c.query("SELECT id,order_number,items,status,payment_method,payment_status,fulfillment_status FROM b2b_orders WHERE id::text=$1 FOR UPDATE",[orderId])).rows[0];
  if(!order)fail("Sipariş bulunamadı.",404);
  if(order.payment_method!=="bank_transfer"||order.payment_status!=="bank_confirmed")fail("Yalnız ödemesi onaylanmış Havale/EFT siparişleri stoktan düşülebilir.");
  if(order.fulfillment_status==="cancelled"||/cancel|iptal|refund/i.test(String(order.status)))fail("İptal edilmiş sipariş stoktan düşülemez.");
  if((await c.query("SELECT 1 FROM dukkan_invoices WHERE b2b_order_id=$1 LIMIT 1",[orderId])).rows.length)fail("Bu siparişin faturası var; stok çıkışı faturadan takip edilir.");
  const ids=orderUnits(order.items).map(([id])=>id);
  if(!(await c.query("SELECT 1 FROM dukkan_products WHERE store_id=$1 AND b2b_product_id=ANY($2::text[]) LIMIT 1",[storeId,ids])).rows.length)fail("Siparişin ürünleri bu mağazada bulunamadı.");
  return deductB2BOrderStock(c,order,actor);
}

/** Removes the order's own postings so the invoice can write its priced lines.
 * Returns the products whose stock has already left the shop. */
export async function takeOverB2BOrderStock(c:PoolClient,storeId:number,orderId:string){
  const rows=await c.query("DELETE FROM dukkan_stock_movements WHERE "+openPostings+" AND store_id=$2 RETURNING product_id",[orderId,storeId]);
  return new Set<string>(rows.rows.map(row=>String(row.product_id)));
}

/** Cancelled before invoicing: put back the units that never left the shop.
 * Dispatched units (by B2B product id) stay out until they are physically returned. */
export async function restoreB2BOrderStock(c:PoolClient,orderId:string,actor:number,dispatched=new Map<string,number>()){
  // Dükkan adds this column on startup; without it no order has been deducted yet.
  const ready=await c.query("SELECT 1 FROM information_schema.columns WHERE table_schema=current_schema() AND table_name='dukkan_stock_movements' AND column_name='b2b_order_id'");
  if(!ready.rows.length)return 0;
  const rows=(await c.query("SELECT m.id,m.store_id,m.product_id,m.delta,p.b2b_product_id FROM dukkan_stock_movements m JOIN dukkan_products p ON p.id=m.product_id AND p.store_id=m.store_id WHERE m.b2b_order_id=$1 AND m.invoice_id IS NULL AND m.voided_at IS NULL ORDER BY m.product_id FOR UPDATE OF m",[orderId])).rows;
  let restored=0;
  for(const row of rows){
    const out=Math.min(-Number(row.delta),dispatched.get(String(row.b2b_product_id))||0),back=-Number(row.delta)-out;
    if(back<=0)continue;
    await c.query("UPDATE dukkan_products SET stock=stock+$3 WHERE store_id=$1 AND id=$2",[row.store_id,row.product_id,back]);
    if(out>0)await c.query("UPDATE dukkan_stock_movements SET delta=$2,edited_at=NOW(),edited_by=$3 WHERE id=$1",[row.id,-out,actor]);
    else await c.query("UPDATE dukkan_stock_movements SET voided_at=NOW(),voided_by=$2 WHERE id=$1",[row.id,actor]);
    restored++;
  }
  return restored;
}
export async function b2bOrderStockDeducted(db:Pool|PoolClient,orderId:string){
  return (await db.query("SELECT 1 FROM dukkan_stock_movements WHERE "+openPostings+" LIMIT 1",[orderId])).rows.length>0;
}
