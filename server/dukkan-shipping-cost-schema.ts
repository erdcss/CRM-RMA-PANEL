// Additive migration; no defaults or backfill. Legacy invoices remain unknown.
// A carrier document is still required before an official expense is posted.
export const SHIPPING_COST_SCHEMA_SQL = `
 ALTER TABLE dukkan_invoices ADD COLUMN IF NOT EXISTS shipping_carrier_name TEXT CHECK (char_length(shipping_carrier_name)<=200);
 ALTER TABLE dukkan_invoices ADD COLUMN IF NOT EXISTS shipping_cost_payer TEXT
   CHECK (shipping_cost_payer IS NULL OR shipping_cost_payer IN ('buyer','company'));
 ALTER TABLE dukkan_invoices ADD COLUMN IF NOT EXISTS shipping_cost_amount NUMERIC(18,2)
   CHECK ((shipping_cost_payer IS NOT DISTINCT FROM 'company' AND shipping_cost_amount IS NOT NULL AND shipping_cost_amount >= 0 AND shipping_cost_amount <= 999999999.99)
     OR (shipping_cost_payer IS DISTINCT FROM 'company' AND shipping_cost_amount IS NULL));
`;
export const SHIPPING_COST_DRAFT_SCHEMA_SQL = `
 ALTER TABLE dukkan_sales_drafts ADD COLUMN IF NOT EXISTS shipping_carrier_name TEXT CHECK (char_length(shipping_carrier_name)<=200);
 ALTER TABLE dukkan_sales_drafts ADD COLUMN IF NOT EXISTS shipping_cost_payer TEXT
   CHECK (shipping_cost_payer IS NULL OR shipping_cost_payer IN ('buyer','company'));
 ALTER TABLE dukkan_sales_drafts ADD COLUMN IF NOT EXISTS shipping_cost_amount NUMERIC(18,2)
   CHECK ((shipping_cost_payer IS NOT DISTINCT FROM 'company' AND shipping_cost_amount IS NOT NULL AND shipping_cost_amount >= 0 AND shipping_cost_amount <= 999999999.99)
     OR (shipping_cost_payer IS DISTINCT FROM 'company' AND shipping_cost_amount IS NULL));
`;
