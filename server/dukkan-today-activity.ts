import {ADMIN_PAID_B2B_ORDER_SQL} from "./b2b-approved-order-filter";

/** Lists operations whose own document date is today in Europe/Istanbul. A record
 * entered today for another date is left out; without a document date the entry time counts.
 * Invoice revisions stay in audit history and are not separate dashboard events.
 * Verified paid B2B orders count on the day the bank transfer was approved, otherwise the order day;
 * once invoiced only the invoice is listed. Payments posted with a B2B invoice are listed too.
 * Imported cari entries are listed only when their document is dated today and is not already an invoice.
 * Stock changes have their own page and are left out here. */
export const dukkanTodaySql = `
WITH bounds AS (
 SELECT (NOW() AT TIME ZONE 'Europe/Istanbul')::date AS today
), paid_b2b AS (
 SELECT q.*,COALESCE(ap.approved_at,q.created_at) AS sold_at FROM (
  SELECT id::text AS id,order_number,created_at,total_amount,items,billing_details,customer_email,fulfillment_status FROM b2b_orders
  WHERE (${ADMIN_PAID_B2B_ORDER_SQL}) AND COALESCE(order_number,'')<>'' AND order_number !~* '^(DEMO|TEST|SAMPLE)-'
  AND LOWER(TRIM(COALESCE(status,''))) NOT IN ('cancelled','canceled')
 ) q LEFT JOIN b2b_bank_payment_approvals ap ON ap.order_id::text=q.id
 WHERE COALESCE(q.fulfillment_status,'')<>'cancelled'
), events AS (
 SELECT 'invoice:'||i.id AS id,i.kind AS kind,i.created_at AS at,
 p.name AS title,'Fatura #'||i.invoice_no||CASE WHEN i.b2b_order_id IS NOT NULL THEN ' · B2B' ELSE '' END AS detail,i.grand_total AS amount,NULL::numeric AS quantity,COALESCE(i.issued_at,(i.created_at AT TIME ZONE 'Europe/Istanbul')::date) AS on_date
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
 UNION ALL SELECT 'cari:'||a.id,'cari',a.created_at,p.name,CONCAT_WS(' · ',NULLIF(a.description,''),'Belge '||ie.document_no),a.debit-a.credit,NULL,ie.document_date
 FROM dukkan_cari_import_entries ie JOIN dukkan_cari_entries a ON a.id=ie.entry_id AND a.store_id=ie.store_id
 JOIN dukkan_parties p ON p.store_id=a.store_id AND p.id=a.party_id
 WHERE ie.store_id=$1 AND ie.voided_at IS NULL
 AND NOT EXISTS(SELECT 1 FROM dukkan_invoices i WHERE i.store_id=ie.store_id AND i.party_id=ie.party_id AND i.status='posted' AND i.kind=ie.kind AND i.invoice_no=ie.document_no)
 UNION ALL SELECT 'b2b-collection:'||a.id,'b2b_collection',a.created_at,p.name,a.description,a.credit,NULL,COALESCE(i.issued_at,(a.created_at AT TIME ZONE 'Europe/Istanbul')::date)
 FROM dukkan_cari_entries a JOIN dukkan_invoices i ON i.id=a.invoice_id AND i.store_id=a.store_id
 JOIN dukkan_parties p ON p.store_id=a.store_id AND p.id=a.party_id
 WHERE a.store_id=$1 AND a.credit>0 AND i.kind='sale' AND i.status='posted' AND i.b2b_order_id IS NOT NULL
 UNION ALL SELECT 'b2b:'||o.id,'b2b_sale',o.sold_at,COALESCE(NULLIF(BTRIM(o.billing_details->>'companyName'),''),NULLIF(o.customer_email,''),'B2B müşteri'),
 o.order_number||' · Faturalanmadı',o.total_amount,NULL,(o.sold_at AT TIME ZONE 'Europe/Istanbul')::date
 FROM paid_b2b o
 WHERE NOT EXISTS(SELECT 1 FROM dukkan_invoices i WHERE i.b2b_order_id=o.id)
 AND EXISTS(SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(o.items)='array' THEN o.items ELSE '[]'::jsonb END) line(item)
  JOIN dukkan_products dp ON dp.b2b_product_id=line.item->>'productId' AND dp.store_id=$1 WHERE COALESCE(line.item->>'supplierId','')='')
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
