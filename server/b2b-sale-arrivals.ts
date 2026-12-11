import type {Pool} from "pg";

// Derive a merchandising window from finalized sales, not product edits.
// Join by the existing B2B product link, never by a fuzzy SKU or name.
// Only public, active, published product links are eligible.
export const RECENT_SALE_ARRIVALS_SQL = 
 "SELECT d.b2b_product_id AS product_id, MAX(i.created_at) AS arrival_at "+
 "FROM dukkan_invoices i "+
 "JOIN dukkan_invoice_lines l ON l.invoice_id=i.id "+
 "JOIN dukkan_products d ON d.id=l.product_id AND d.store_id=i.store_id "+
 "JOIN b2b_products p ON p.id::text=d.b2b_product_id "+
 "WHERE i.kind='sale' AND i.status='posted' "+
 "AND i.created_at>NOW()-INTERVAL '24 hours' AND i.created_at<=NOW() "+
 "AND d.publish_b2b=TRUE AND d.deleted_at IS NULL AND d.archived_at IS NULL "+
 "AND p.is_active IS DISTINCT FROM FALSE AND p.assigned_customer_id IS NULL "+
 "AND d.b2b_product_id=ANY($1::text[]) "+
 "GROUP BY d.b2b_product_id";

export async function recentSaleArrivals(db:Pick<Pool,"query">,ids:readonly (string|number)[]):Promise<Map<string,Date|string>>{
 if(!ids.length)return new Map();
 try{
  const result=await db.query(RECENT_SALE_ARRIVALS_SQL,[[...new Set(ids.map(String))]]);
  return new Map(result.rows.map(row=>[String(row.product_id),row.arrival_at]));
 }catch(error){
  // The storefront must remain usable while the Dukkan schema is initializing.
  // Never publish more products as a fallback.
  if(!["42P01","42703"].includes(String((error as {code?:string})?.code)))console.warn("Recent sale arrival lookup failed; using original arrival dates.");
  return new Map();
 }
}
