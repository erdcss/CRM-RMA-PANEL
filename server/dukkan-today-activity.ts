/** Activity date is the actual event timestamp in Europe/Istanbul, not the invoice's issue date. */
export const dukkanTodaySql = `
WITH bounds AS (
 SELECT date_trunc('day',NOW() AT TIME ZONE 'Europe/Istanbul') AT TIME ZONE 'Europe/Istanbul' AS start_at,
 (date_trunc('day',NOW() AT TIME ZONE 'Europe/Istanbul')+interval '1 day') AT TIME ZONE 'Europe/Istanbul' AS end_at
), events AS (
 SELECT 'invoice:'||i.id AS id,i.kind AS kind,i.created_at AS at,
 p.name AS title,'Fatura #'||i.invoice_no AS detail,i.grand_total AS amount,NULL::numeric AS quantity
 FROM dukkan_invoices i JOIN dukkan_parties p ON p.store_id=i.store_id AND p.id=i.party_id
 WHERE i.store_id=$1 AND i.status='posted'
 UNION ALL SELECT 'stock:'||m.id,'stock',m.created_at,p.name,COALESCE(m.note,m.reason),NULL,m.delta
 FROM dukkan_stock_movements m JOIN dukkan_products p ON p.store_id=m.store_id AND p.id=m.product_id
 WHERE m.store_id=$1 AND m.invoice_id IS NULL AND m.voided_at IS NULL
 UNION ALL SELECT 'payment:'||a.id,a.direction,a.created_at,p.name,COALESCE(a.note,a.method),a.amount,NULL
 FROM dukkan_payments a JOIN dukkan_parties p ON p.store_id=a.store_id AND p.id=a.party_id WHERE a.store_id=$1
 UNION ALL SELECT 'bank:'||a.id,'bank',a.created_at,b.name,COALESCE(a.note,a.type),a.amount,NULL
 FROM dukkan_bank_movements a JOIN dukkan_banks b ON b.store_id=a.store_id AND b.id=a.bank_id
 WHERE a.store_id=$1 AND a.payment_id IS NULL
 UNION ALL SELECT 'instrument:'||a.id,a.kind,a.created_at,p.name,a.document_no||' · '||a.direction,a.amount,NULL
 FROM dukkan_instruments a JOIN dukkan_parties p ON p.store_id=a.store_id AND p.id=a.party_id WHERE a.store_id=$1
 UNION ALL SELECT 'order:'||a.id,'order',a.created_at,p.name,a.order_no||' · '||a.kind,NULL,NULL
 FROM dukkan_orders a JOIN dukkan_parties p ON p.store_id=a.store_id AND p.id=a.party_id WHERE a.store_id=$1
 UNION ALL SELECT 'cari:'||a.id,'cari',a.created_at,p.name,a.description,a.debit-a.credit,NULL
 FROM dukkan_cari_entries a JOIN dukkan_parties p ON p.store_id=a.store_id AND p.id=a.party_id
 WHERE a.store_id=$1 AND a.invoice_id IS NULL AND a.payment_id IS NULL
 AND NOT EXISTS(SELECT 1 FROM dukkan_cari_import_entries ie WHERE ie.entry_id=a.id)
 UNION ALL SELECT 'archive:'||b.id,'archive',b.imported_at,p.name,b.source_filename,NULL,b.entry_count::numeric
 FROM dukkan_cari_import_batches b JOIN dukkan_parties p ON p.store_id=b.store_id AND p.id=b.party_id WHERE b.store_id=$1
 UNION ALL SELECT 'invoice-audit:'||a.id,'invoice_revision',a.changed_at,'Fatura #'||i.invoice_no,a.action,NULL,NULL
 FROM dukkan_invoice_audit a JOIN dukkan_invoices i ON i.store_id=a.store_id AND i.id=a.invoice_id WHERE a.store_id=$1
 UNION ALL SELECT 'stock-audit:'||a.id,'stock_revision',a.changed_at,p.name,a.action,NULL,a.new_delta-a.previous_delta
 FROM dukkan_stock_movement_audit a JOIN dukkan_stock_movements m ON m.id=a.movement_id AND m.store_id=a.store_id
 JOIN dukkan_products p ON p.id=m.product_id AND p.store_id=m.store_id WHERE a.store_id=$1
 UNION ALL SELECT 'archive-audit:'||a.id,'archive_revision',a.changed_at,'Arşiv #'||i.document_no,a.action,NULL,NULL
 FROM dukkan_archive_invoice_audit a JOIN dukkan_cari_import_entries i ON i.id=a.import_entry_id AND i.store_id=a.store_id WHERE a.store_id=$1
), today AS (
 SELECT events.* FROM events CROSS JOIN bounds WHERE at>=start_at AND at<end_at
)
SELECT *,COUNT(*) OVER() AS total_count FROM today ORDER BY at DESC,id DESC LIMIT $2 OFFSET $3
`;
