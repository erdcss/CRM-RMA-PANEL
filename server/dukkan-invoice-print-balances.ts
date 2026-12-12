import type {Pool} from "pg";

/** Keep invoice-time chronology for non-payment entries. Show every payment
 * on the invoice document date exactly once, including payments made earlier. */
export const invoicePrintBalancesSql = [
 "WITH movements AS (",
 "SELECT e.id,e.debit-e.credit AS delta,e.invoice_id,e.payment_id,legacy.id AS archive_id,",
 "COALESCE(legacy.document_date,p.paid_on,i.issued_at,o.opened_on,e.corrected_document_date,(e.created_at AT TIME ZONE 'Europe/Istanbul')::date) AS document_date,",
 "CASE WHEN i.id IS NOT NULL AND e.payment_id IS NULL AND (",
 "(i.kind IN ('sale','purchase_return') AND e.credit=0) OR (i.kind IN ('purchase','sale_return') AND e.debit=0))",
 "THEN i.created_at ELSE e.created_at END AS event_at,",
 "CASE WHEN i.id IS NOT NULL AND e.payment_id IS NULL AND (",
 "(i.kind IN ('sale','purchase_return') AND e.credit=0 AND e.debit=i.grand_total) OR",
 "(i.kind IN ('purchase','sale_return') AND e.debit=0 AND e.credit=i.grand_total)) THEN TRUE ELSE FALSE END AS posting,",
 "CASE WHEN p.direction IN ('collection','payment') THEN p.direction WHEN legacy.voided_at IS NULL AND legacy.kind IN ('collection','payment') THEN legacy.kind END AS direction,",
 "p.method AS method,lower(translate(COALESCE(legacy.source_description,'')||' '||COALESCE(p.note,''),'İIŞĞÜÖÇ','iışğüöç')) AS method_note",
 "FROM dukkan_cari_entries e",
 "LEFT JOIN dukkan_invoices i ON i.id=e.invoice_id AND i.store_id=e.store_id AND i.party_id=e.party_id",
 "LEFT JOIN dukkan_payments p ON p.id=e.payment_id AND p.store_id=e.store_id AND p.party_id=e.party_id",
 "LEFT JOIN dukkan_cari_openings o ON o.entry_id=e.id AND o.store_id=e.store_id AND o.party_id=e.party_id",
 "LEFT JOIN dukkan_cari_import_entries legacy ON legacy.entry_id=e.id AND legacy.store_id=e.store_id AND legacy.party_id=e.party_id",
 "WHERE e.store_id=$1 AND e.party_id=$2",
 "), target AS (SELECT * FROM movements WHERE ($3::bigint IS NOT NULL AND invoice_id=$3 AND posting) OR ($4::bigint IS NOT NULL AND archive_id=$4)),",
 "classified AS (SELECT *, CASE",
 "WHEN method='cash' THEN 'cash' WHEN method='card' THEN 'card' WHEN method='bank' THEN 'bank' WHEN method='other' THEN 'other'",
 "WHEN method IS NULL AND method_note ~ '(pos|kart)' THEN 'card'",
 "WHEN method IS NULL AND method_note ~ '(nakit|nakıt|kasa)' THEN 'cash'",
 "WHEN method IS NULL AND method_note ~ '(eft|havale|fast|banka)' THEN 'bank'",
 "ELSE 'unknown' END AS payment_method",
 "FROM movements WHERE direction IS NOT NULL AND delta<>0),",
 "same_day AS (SELECT c.* FROM classified c JOIN target t ON c.document_date=t.document_date),",
 "grouped AS (SELECT direction,payment_method,SUM(delta) AS delta FROM same_day GROUP BY direction,payment_method),",
 "previous AS (SELECT COALESCE(SUM(m.delta),0) AS balance FROM movements m CROSS JOIN target t",
 "WHERE (m.document_date,m.event_at,m.id)<(t.document_date,t.event_at,t.id)",
 "AND NOT EXISTS(SELECT 1 FROM same_day d WHERE d.id=m.id))",
 "SELECT previous.balance::text AS before_balance,(previous.balance+t.delta+COALESCE((SELECT SUM(delta) FROM grouped),0))::text AS after_balance,",
 "COALESCE((SELECT jsonb_agg(jsonb_build_object('direction',direction,'method',payment_method,'delta',delta::text) ORDER BY direction,payment_method) FROM grouped),'[]'::jsonb) AS payments",
 "FROM target t CROSS JOIN previous"
].join(" ");

export async function invoicePrintBalances(db:Pick<Pool,"query">,sid:number,partyId:number|string,invoiceId:number|null,archiveId:number|null){
 const result=await db.query(invoicePrintBalancesSql,[sid,partyId,invoiceId,archiveId]);
 const row=result.rows.length===1?result.rows[0]:null;
 return {party_previous_balance:row?.before_balance??null,party_invoice_balance:row?.after_balance??null,party_same_day_payments:row?.payments??[]};
}
