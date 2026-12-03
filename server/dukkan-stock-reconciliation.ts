import type {PoolClient} from "pg";

/** Documentary evidence is not inventory. Only exact, store-scoped product links
 * or unique exact archive names are shown; no fuzzy SKU/name auto-posting. */
export const dukkanStockDocumentGapsSql = `
WITH target AS (
 SELECT id, sku, COALESCE(NULLIF(b2b_source_sku,''),sku) AS source_sku,
 trim(regexp_replace(lower(translate(name,'Iİ','ıi')),'[[:space:]]+',' ','g')) AS normalized_name
 FROM dukkan_products WHERE store_id=$1 AND id=$2
), related AS (
 SELECT p.id FROM dukkan_products p CROSS JOIN target t
 WHERE p.store_id=$1 AND (p.id=t.id OR
   (t.source_sku<>'' AND COALESCE(NULLIF(p.b2b_source_sku,''),p.sku)=t.source_sku))
), posted AS (
 SELECT i.id::text AS document_id,i.invoice_no AS document_no,i.kind,i.issued_at::text AS document_date,
 p.name AS party_name,l.product_id::text AS product_id,
 SUM(l.quantity)::text AS quantity, SUM(l.line_total)::text AS line_total,
 CASE WHEN l.product_id<>$2 THEN 'other_product' ELSE 'missing_movement' END AS source,
 i.revision
 FROM dukkan_invoices i JOIN dukkan_invoice_lines l ON l.invoice_id=i.id
 JOIN related r ON r.id=l.product_id
 JOIN dukkan_parties p ON p.id=i.party_id AND p.store_id=i.store_id
 WHERE i.store_id=$1 AND i.status='posted'
 AND (l.product_id<>$2 OR NOT EXISTS(
   SELECT 1 FROM dukkan_stock_movements m WHERE m.store_id=$1 AND m.invoice_id=i.id AND m.product_id=l.product_id
 ))
 GROUP BY i.id,p.name,l.product_id
), archived AS (
 SELECT ie.id::text AS document_id,ie.document_no,ie.kind,ie.document_date::text AS document_date,
 p.name AS party_name,t.id::text AS product_id,SUM(l.quantity)::text AS quantity,
 SUM(l.line_total)::text AS line_total,'archive'::text AS source,ie.revision
 FROM dukkan_cari_import_entries ie
 JOIN dukkan_cari_entries e ON e.id=ie.entry_id AND e.store_id=ie.store_id AND e.party_id=ie.party_id
 JOIN dukkan_cari_import_lines l ON l.import_entry_id=ie.id
 JOIN dukkan_parties p ON p.id=ie.party_id AND p.store_id=ie.store_id
 CROSS JOIN target t
 WHERE ie.store_id=$1 AND ie.voided_at IS NULL AND ie.kind IN ('purchase','sale')
 AND (l.product_id=t.id OR (l.product_id IS NULL AND length(t.normalized_name)>=4
   AND trim(regexp_replace(lower(translate(l.product_name,'Iİ','ıi')),'[[:space:]]+',' ','g'))=t.normalized_name
   AND NOT EXISTS(SELECT 1 FROM dukkan_products other WHERE other.store_id=$1 AND other.id<>t.id
     AND other.deleted_at IS NULL AND trim(regexp_replace(lower(translate(other.name,'Iİ','ıi')),'[[:space:]]+',' ','g'))=t.normalized_name)))
 AND NOT EXISTS(SELECT 1 FROM dukkan_invoices i WHERE i.store_id=ie.store_id AND i.party_id=ie.party_id
   AND i.kind=ie.kind AND i.invoice_no=ie.document_no AND i.status='posted')
 GROUP BY ie.id,p.name,t.id
)
SELECT * FROM (SELECT * FROM posted UNION ALL SELECT * FROM archived) evidence
ORDER BY document_date DESC,document_id DESC LIMIT 100
`;

const conflict=(message:string,status=409):never=>{throw Object.assign(new Error(message),{status});};

/** Restore a missing posted-invoice ledger only after the accountant explicitly
 * states whether its stock effect is already present. No cari changes. */
export async function reconcileMissingInvoiceStock(c:PoolClient,args:{
 storeId:number;productId:number;invoiceId:number;actorId:number;expectedRevision:number;applyStock:boolean
}){
 const {storeId,productId,invoiceId,actorId,expectedRevision,applyStock}=args;
 const doc=(await c.query("SELECT * FROM dukkan_invoices WHERE store_id=$1 AND id=$2 FOR UPDATE",[storeId,invoiceId])).rows[0];
 if(!doc||doc.status!=="posted"||Number(doc.revision)!==expectedRevision)conflict("Fatura değişmiş veya iptal edilmiş. Yenileyin.");
 const lines=(await c.query("SELECT quantity FROM dukkan_invoice_lines WHERE invoice_id=$1 AND product_id=$2 ORDER BY id",[invoiceId,productId])).rows;
 if(!lines.length)conflict("Bu ürün faturaya bağlı değil.");
 const product=(await c.query("SELECT id,stock FROM dukkan_products WHERE store_id=$1 AND id=$2 AND deleted_at IS NULL AND archived_at IS NULL FOR UPDATE",[storeId,productId])).rows[0];
 if(!product)conflict("Aktif ürün bulunamadı.");
 const existing=await c.query("SELECT id FROM dukkan_stock_movements WHERE store_id=$1 AND product_id=$2 AND invoice_id=$3 LIMIT 1",[storeId,productId,invoiceId]);
 if(existing.rowCount)conflict("Bu faturanın stok kaydı zaten var. Tekrar işlenmedi.");
 const sign=["purchase","sale_return"].includes(doc.kind)?1:-1;
 const delta=Number((sign*lines.reduce((n,l)=>n+Number(l.quantity),0)).toFixed(3));
 if(!Number.isFinite(delta)||delta===0)conflict("Fatura miktarı geçersiz.");
 if(applyStock){
   const changed=await c.query("UPDATE dukkan_products SET stock=stock+$3 WHERE store_id=$1 AND id=$2 AND stock+$3>=0 RETURNING id",[storeId,productId,delta]);
   if(!changed.rowCount)conflict("Yetersiz stok; işlem uygulanmadı.");
 }
 for(const line of lines)await c.query("INSERT INTO dukkan_stock_movements(store_id,product_id,delta,reason,invoice_id,note,created_by) VALUES($1,$2,$3,$4,$5,$6,$7)",[storeId,productId,sign*Number(line.quantity),doc.kind,invoiceId,applyStock?"Eksik fatura stok kaydı tamamlandı":"Eksik hareket kaydı tamamlandı; stok önceden işlenmiş",actorId]);
 return {invoiceId,productId,delta,stockApplied:applyStock};
}
