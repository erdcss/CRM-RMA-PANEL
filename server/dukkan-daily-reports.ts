/** YYYY-MM-DD validated before sending a date to PostgreSQL. */
export function isDailyReportDate(value:string):boolean{
 if(!/^\d{4}-\d{2}-\d{2}$/.test(value)||value.startsWith("0000"))return false;
 const d=new Date(value+"T00:00:00Z");
 return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===value;
}
/** Use the same ledger timestamp as the original report, but in Istanbul time.
 * One statement gives consistent totals and paginated rows even on empty days.
 * No 500-row cap on daily totals; existing ledger records remain untouched.
 */
export const dukkanDailyCariSql=`
WITH day AS (
 SELECT COALESCE($2::date,(NOW() AT TIME ZONE 'Europe/Istanbul')::date) AS d
), bounds AS (
 SELECT d,d::timestamp AT TIME ZONE 'Europe/Istanbul' AS start_at,
 (d+1)::timestamp AT TIME ZONE 'Europe/Istanbul' AS end_at FROM day
), movements AS (
 SELECT e.id::text AS id,e.created_at,e.party_id::text AS party_id,p.name AS party_name,
 e.debit,e.credit,e.description,
 to_char(e.created_at AT TIME ZONE 'Europe/Istanbul','HH24:MI') AS local_time
 FROM dukkan_cari_entries e JOIN dukkan_parties p ON p.id=e.party_id AND p.store_id=e.store_id
 CROSS JOIN bounds b WHERE e.store_id=$1 AND e.created_at>=b.start_at AND e.created_at<b.end_at
), totals AS (
 SELECT COUNT(*) AS total,COALESCE(SUM(debit),0) AS debit,COALESCE(SUM(credit),0) AS credit,
 COALESCE(SUM(debit-credit),0) AS net FROM movements
), paged AS (
 SELECT * FROM movements ORDER BY created_at DESC,id::bigint DESC LIMIT $3 OFFSET $4
)
SELECT to_char(day.d,'YYYY-MM-DD') AS date,totals.total,totals.debit,totals.credit,totals.net,
 COALESCE((SELECT jsonb_agg(to_jsonb(paged) ORDER BY created_at DESC,id::bigint DESC) FROM paged),'[]'::jsonb) AS entries
FROM day CROSS JOIN totals
`;
