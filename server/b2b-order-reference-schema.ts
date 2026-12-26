// Production has opaque TEXT order IDs; older installations have BIGINT IDs.
// Derive the foreign-key column type from the existing primary key, without
// changing orders or deleting any existing accounting records.
export function isValidB2BOrderId(value: string): boolean {
  return /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/.test(value);
}

function orderReferenceSchema(table: string, ddl: string): string {
  // Both arguments are internal constants, never HTTP request data.
  return `
    DO $order_schema$
    DECLARE
      order_id_type text;
    BEGIN
      PERFORM pg_advisory_xact_lock(hashtext('${table}:order-reference-schema'));
      SELECT pg_catalog.format_type(a.atttypid, a.atttypmod)
        INTO order_id_type
      FROM pg_catalog.pg_attribute a
      WHERE a.attrelid = to_regclass('b2b_orders')
        AND a.attname = 'id' AND a.attnum > 0 AND NOT a.attisdropped;
      IF order_id_type IS NULL OR order_id_type NOT IN ('text','bigint','integer','uuid') THEN
        RAISE EXCEPTION 'Unsupported b2b_orders.id type: %', order_id_type;
      END IF;
      EXECUTE format($order_ddl$${ddl}$order_ddl$, order_id_type);
    END;
    $order_schema$;
  `;
}

export const BANK_APPROVAL_SCHEMA_SQL = orderReferenceSchema("b2b_bank_payment_approvals", `
      CREATE TABLE IF NOT EXISTS b2b_bank_payment_approvals (
        order_id %s PRIMARY KEY REFERENCES b2b_orders(id) ON DELETE RESTRICT,
        order_number TEXT NOT NULL,
        transfer_code TEXT NOT NULL,
        amount NUMERIC(14,2) NOT NULL,
        approved_by INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
        approved_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

export const SUPPLIER_SALES_SCHEMA_SQL = orderReferenceSchema("b2b_supplier_sales_ledger", `
    CREATE TABLE IF NOT EXISTS b2b_supplier_sales_ledger (
      order_id %s NOT NULL REFERENCES b2b_orders(id) ON DELETE RESTRICT,
      supplier_id BIGINT NOT NULL REFERENCES mp_suppliers(id) ON DELETE RESTRICT,
      order_number TEXT NOT NULL,
      gross_amount NUMERIC(14,2) NOT NULL CHECK (gross_amount > 0),
      currency TEXT NOT NULL DEFAULT 'TRY',
      payment_method TEXT NOT NULL CHECK (payment_method IN ('card', 'bank_transfer')),
      settlement_status TEXT NOT NULL DEFAULT 'awaiting_reconciliation'
        CHECK (settlement_status IN ('awaiting_reconciliation', 'reconciled', 'disputed')),
      recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY(order_id, supplier_id)
    )
    `);

export const INVOICE_DOCUMENT_SCHEMA_SQL = orderReferenceSchema("b2b_invoice_documents", `
    CREATE TABLE IF NOT EXISTS b2b_invoice_documents (
      invoice_id BIGINT PRIMARY KEY REFERENCES b2b_invoices(id) ON DELETE CASCADE,
      order_id %s NOT NULL UNIQUE REFERENCES b2b_orders(id) ON DELETE CASCADE,
      document BYTEA NOT NULL,
      sha256 TEXT NOT NULL,
      file_name TEXT NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

// Invoices mirrored from Dükkan sales invoices and EDM official documents.
// source='manual' rows are admin uploads; only those count as "invoiced" for EDM.
export const B2B_INVOICE_AUTO_SCHEMA_SQL=`
    ALTER TABLE b2b_invoices ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'manual';
    ALTER TABLE b2b_invoices ADD COLUMN IF NOT EXISTS source_ref TEXT;
    ALTER TABLE b2b_invoices ADD COLUMN IF NOT EXISTS source_revision TEXT;
    CREATE UNIQUE INDEX IF NOT EXISTS b2b_invoices_source_ref_unique
      ON b2b_invoices(source,source_ref) WHERE source_ref IS NOT NULL;
    CREATE TABLE IF NOT EXISTS b2b_invoice_files (
      invoice_id BIGINT PRIMARY KEY REFERENCES b2b_invoices(id) ON DELETE CASCADE,
      document BYTEA NOT NULL,
      sha256 TEXT NOT NULL,
      file_name TEXT NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
`;

// Kept apart from the schema above: each statement runs on its own, so it never
// holds a lock on b2b_invoices while waiting for the mail queue.
export const B2B_INVOICE_MAIL_SCHEMA_SQL=`
    CREATE TABLE IF NOT EXISTS b2b_invoice_mails (
      id BIGSERIAL PRIMARY KEY,
      invoice_id BIGINT NOT NULL,
      user_id INTEGER NOT NULL,
      invoice_number TEXT NOT NULL,
      sha256 TEXT NOT NULL,
      recipient TEXT,
      state TEXT NOT NULL DEFAULT 'pending',
      attempts INTEGER NOT NULL DEFAULT 0,
      error TEXT,
      retry_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      lease_until TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      sent_at TIMESTAMPTZ,
      UNIQUE(user_id,invoice_number,sha256)
    );
    CREATE INDEX IF NOT EXISTS b2b_invoice_mails_invoice_idx ON b2b_invoice_mails(invoice_id,id DESC);
    CREATE TABLE IF NOT EXISTS b2b_invoice_mail_state (
      id INTEGER PRIMARY KEY CHECK(id=1),
      baseline_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
`.split(";").map(sql=>sql.trim()).filter(Boolean);
