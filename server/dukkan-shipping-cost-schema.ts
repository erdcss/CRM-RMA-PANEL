// Additive migration; no defaults or backfill. Legacy invoices remain unknown.
// A carrier document is still required before an official expense is posted.
export const SHIPPING_COST_SCHEMA_SQL = `
 ALTER TABLE dukkan_invoices ADD COLUMN IF NOT EXISTS shipping_carrier_name TEXT CHECK (char_length(shipping_carrier_name)<=200);
 ALTER TABLE dukkan_invoices ADD COLUMN IF NOT EXISTS shipping_cost_payer TEXT
   CHECK (shipping_cost_payer IS NULL OR shipping_cost_payer IN ('buyer','company'));
 ALTER TABLE dukkan_invoices ADD COLUMN IF NOT EXISTS shipping_cost_amount NUMERIC(18,2)
   CHECK ((shipping_cost_payer IS NOT DISTINCT FROM 'company' AND shipping_cost_amount IS NOT NULL AND shipping_cost_amount >= 0 AND shipping_cost_amount <= 999999999.99)
     OR (shipping_cost_payer IS DISTINCT FROM 'company' AND shipping_cost_amount IS NULL));
 CREATE TABLE IF NOT EXISTS dukkan_shipping_expense_documents (
   id BIGSERIAL PRIMARY KEY,
   store_id BIGINT NOT NULL REFERENCES dukkan_stores(id),
   invoice_id BIGINT NOT NULL REFERENCES dukkan_invoices(id),
   document_no TEXT NOT NULL CHECK(char_length(document_no) BETWEEN 1 AND 100),
   document_date DATE NOT NULL,
   supplier_name TEXT NOT NULL CHECK(char_length(supplier_name) BETWEEN 1 AND 200),
   linked_amount NUMERIC(18,2) NOT NULL CHECK(linked_amount>=0),
   sha256 TEXT NOT NULL CHECK(sha256 ~ '^[0-9a-f]{64} = `
 ALTER TABLE dukkan_sales_drafts ADD COLUMN IF NOT EXISTS shipping_carrier_name TEXT CHECK (char_length(shipping_carrier_name)<=200);
 ALTER TABLE dukkan_sales_drafts ADD COLUMN IF NOT EXISTS shipping_cost_payer TEXT
   CHECK (shipping_cost_payer IS NULL OR shipping_cost_payer IN ('buyer','company'));
 ALTER TABLE dukkan_sales_drafts ADD COLUMN IF NOT EXISTS shipping_cost_amount NUMERIC(18,2)
   CHECK ((shipping_cost_payer IS NOT DISTINCT FROM 'company' AND shipping_cost_amount IS NOT NULL AND shipping_cost_amount >= 0 AND shipping_cost_amount <= 999999999.99)
     OR (shipping_cost_payer IS DISTINCT FROM 'company' AND shipping_cost_amount IS NULL));
`;
),
   pdf BYTEA NOT NULL CHECK(octet_length(pdf) BETWEEN 5 AND 5242880),
   created_by INTEGER NOT NULL REFERENCES users(id),
   created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
   UNIQUE(store_id,invoice_id,sha256,linked_amount)
 );
 CREATE INDEX IF NOT EXISTS dukkan_shipping_expense_documents_lookup ON dukkan_shipping_expense_documents(store_id,invoice_id,id DESC);
`;
export const SHIPPING_COST_DRAFT_SCHEMA_SQL = `
 ALTER TABLE dukkan_sales_drafts ADD COLUMN IF NOT EXISTS shipping_carrier_name TEXT CHECK (char_length(shipping_carrier_name)<=200);
 ALTER TABLE dukkan_sales_drafts ADD COLUMN IF NOT EXISTS shipping_cost_payer TEXT
   CHECK (shipping_cost_payer IS NULL OR shipping_cost_payer IN ('buyer','company'));
 ALTER TABLE dukkan_sales_drafts ADD COLUMN IF NOT EXISTS shipping_cost_amount NUMERIC(18,2)
   CHECK ((shipping_cost_payer IS NOT DISTINCT FROM 'company' AND shipping_cost_amount IS NOT NULL AND shipping_cost_amount >= 0 AND shipping_cost_amount <= 999999999.99)
     OR (shipping_cost_payer IS DISTINCT FROM 'company' AND shipping_cost_amount IS NULL));
`;
