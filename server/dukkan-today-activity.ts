/** Lists operations whose own document date is today in Europe/Istanbul. A record
 * entered today for another date is left out; without a document date the entry time counts.
 * Invoice revisions stay in audit history and are not separate dashboard events.
 * Stock changes and imported documents have their own pages and are left out here. */
export const dukkanTodaySql = `
WITH bounds AS (
 SELECT (NOW() AT TIME ZONE 'Europe/Istanbul')::date AS today
), events AS (
 SELECT 'invoice:'||i.id AS id,i.kind AS kind,i.created_at AS at,
 p.name AS title,'Fatura #'||i.invoice_no AS detail,i.grand_total AS amount,NULL::numeric AS quantity,COALESCE(i.issued_at,(i.created_at AT TIME ZONE 'Europe/Istanbul')::date) AS on_date
 FROM dukkan_invoices i JOIN dukkan_parties p ON p.store_id=i.store_id AND p.id=i.party_id
 WHERE i.store_id=$1 AND i.status='posted'
 UNION ALL SELECT 'payment:'||a.id,a.direction,a.created_at,p.name,COALESCE(a.note,CASE a.method WHEN 'cash' THEN 'Nakit' WHEN 'bank' THEN 'Havale / EFT' WHEN 'card' THEN 'Kart' ELSE 'Diğer' END),a.amount,NULL,COALESCE(a.paid_on,(a.created_at AT TIME ZONE 'Europe/Istanbul')::date)
 FROM dukkan_payments a JOIN dukkan_parties p ON p.store_id=a.store_id AND p.id=a.party_id WHERE a.store_id=$1
 UNION ALL SELECT 'bank:'||a.id,'bank',a.created_at,b.name,COALESCE(a.note,a.type),a.amount,NULL,(a.created_at AT TIME ZONE 'Europe/Istanbul')::date
 FROM dukkan_bank_movements a JOIN dukkan_banks b ON b.store_id=a.store_id AND b.id=a.bank_id
 WHERE a.store_id=$1 AND a.payment_id IS NULL
 UNION ALL SELECT 'instrument:'||a.id,a.kind,a.created_at,p.name,a.document_no||' · '||a.direction,a.amount,NULL,COALESCE(a.issued_on,(a.created_at AT TIME ZONE 'Europe/Istanbul')::date)
 FROM dukkan_instruments a JOIN dukkan_parties p ON p.store_id=a.store_id AND p.id=a.party_id WHERE a.store_id=$1
 UNION ALL SELECT 'order:'||a.id,'order',a.created_at,p.name,a.order_no||' · '||a.kind,NULL,NULL,(a.created_at AT TIME ZONE 'Europe/Istanbul')::date
 FROM dukkan_orders a JOIN dukkan_parties p ON p.store_id=a.store_id AND p.id=a.party_id WHERE a.store_id=$1
 UNION ALL SELECT 'cari:'||a.id,'cari',a.created_at,p.name,a.description,a.debit-a.credit,NULL,COALESCE(o.opened_on,a.corrected_document_date,(a.created_at AT TIME ZONE 'Europe/Istanbul')::date)
 FROM dukkan_cari_entries a JOIN dukkan_parties p ON p.store_id=a.store_id AND p.id=a.party_id
 LEFT JOIN dukkan_cari_openings o ON o.store_id=a.store_id AND o.party_id=a.party_id AND o.entry_id=a.id
 WHERE a.store_id=$1 AND a.invoice_id IS NULL AND a.payment_id IS NULL
 AND NOT EXISTS(SELECT 1 FROM dukkan_cari_import_entries ie WHERE ie.entry_id=a.id)
), today AS (
 SELECT id,kind,at,title,detail,amount,quantity FROM events CROSS JOIN bounds WHERE on_date=bounds.today
)
SELECT *,COUNT(*) OVER() AS total_count FROM today ORDER BY at DESC,id DESC LIMIT $2 OFFSET $3
`;
/** Product lines of the invoices created today, for the daily PDF. */
export const dukkanTodayLinesSql=`
SELECT l.invoice_id::text AS invoice_id,prod.name,prod.sku,prod.unit,l.quantity::text AS quantity,l.unit_price::text AS unit_price,l.tax_rate::text AS tax_rate,l.line_total::text AS line_total
 FROM dukkan_invoice_lines l JOIN dukkan_invoices i ON i.id=l.invoice_id AND i.store_id=$1
 JOIN dukkan_products prod ON prod.id=l.product_id AND prod.store_id=$1
 WHERE l.invoice_id=ANY($2::bigint[]) ORDER BY l.invoice_id,l.id`;
export const dukkanTodayInvoicesSql=`SELECT id::text AS id,subtotal::text AS subtotal,tax_total::text AS tax_total,shipping_type FROM dukkan_invoices WHERE store_id=$1 AND id=ANY($2::bigint[])`;
export const dukkanTodayPaymentsSql=`SELECT a.id::text AS id,a.method,a.document_no,a.note,b.name AS bank FROM dukkan_payments a LEFT JOIN dukkan_banks b ON b.store_id=a.store_id AND b.id=a.bank_id WHERE a.store_id=$1 AND a.id=ANY($2::bigint[])`;
