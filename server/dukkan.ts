import {normalizeShippingCost,normalizeShippingCarrier} from "../shared/dukkan-shipping-cost";
import {SHIPPING_COST_SCHEMA_SQL} from "./dukkan-shipping-cost-schema";
import {invoicePrintBalances} from "./dukkan-invoice-print-balances";
import {B2B_ORDER_STOCK_SCHEMA,deductApprovedOrderStock} from "./b2b-order-stock";
import {previewB2BInvoice,postB2BInvoice,listB2BSalesOrders,listB2BReturnReceipts,previewB2BReturn,receiveB2BReturn,unpostedB2BProductSales} from "./dukkan-b2b-orders";
import {b2bOrderShippingLabel} from "./b2b-order-shipping-label";
import {ensureB2BFulfillmentSchema} from "./b2b-order-fulfillment";
import {BANK_APPROVAL_SCHEMA_SQL} from "./b2b-order-reference-schema";
import {B2B_PARTY_SCHEMA,syncB2BCustomers,syncB2BCustomersIfDue} from "./dukkan-b2b-customers";
import {SALES_DRAFT_SCHEMA_SQL,draftSchema,draftIdSchema,listSalesDrafts,saveSalesDraft,discardSalesDraft,lockDraftForPosting,markDraftPosted,seedRequestedSalesDraft,seedRequestedPurchaseDraft} from "./dukkan-sales-drafts";
import {registerDukkanMailRoutes,dukkanEmailField,type DukkanMailService} from "./dukkan-mail";
import {assertNewProductImageSize} from "./dukkan-image-meta";
import {dukkanStockDocumentGapsSql,reconcileMissingInvoiceStock} from "./dukkan-stock-reconciliation";
import {dukkanPartyProductHistorySql,dukkanPartyProductMovementsSql} from "./dukkan-party-product-history";
import type { Express, Request, RequestHandler, Response, NextFunction } from "express";
import { pool } from "./db";
import { homepageConfig } from "./admin-platform";
import { getMobileHomeLayout } from "./homepage-media";
import {ensurePrivateProductSchema} from "./b2b-private-products";
import { storage } from "./storage";
import { z, ZodError } from "zod";
import type { PoolClient } from "pg";
import { backfillExistingDukkanProducts, ensureDukkanB2BBridge, importAllB2BToDukkan, syncDukkanToB2B, unpublishDukkanProduct, validateDukkanImages } from "./dukkan-b2b-sync";
import { notifyMetaCatalogChange } from "./meta-catalog-sync";
import { dukkanStockTotalsSql, dukkanStockHistorySql } from "./dukkan-stock-ledger";
import {CARI_MOVEMENT_EDIT_SCHEMA_SQL,CARI_MOVEMENT_FIELDS,CARI_MOVEMENT_JOINS,movementPreview,movementEditSchema,movementDeleteSchema,deleteCariMovement,editCariMovement} from "./dukkan-cari-movement-edit";
import {PTT_CARGO_SCHEMA_SQL,registerDukkanPttCargo} from "./dukkan-ptt-cargo";
import {BALANCE_SYNC_SCHEMA_SQL,registerBalanceSync} from "./dukkan-balance-sync";
import {LOGISTICS_SCHEMA_SQL,freightIdSchema,isFreight,resolveFreightSelection,registerDukkanLogistics} from "./dukkan-logistics";
import {resolveShippingParty,hasShippingStreet,resolveFreightContact,resolveShippingRegion} from "./dukkan-shipping-address";
import {dukkanDailyCariSql,isDailyReportDate} from "./dukkan-daily-reports";
import {dukkanTodaySql,dukkanTodayInvoicesSql,dukkanTodayLinesSql,dukkanTodayPaymentsSql} from "./dukkan-today-activity";
import {createManualStockMovement,createBulkManualStockMovements,changeManualStockMovement,MAX_BULK_STOCK_ITEMS} from "./dukkan-stock-adjustments";
import {seedRequestedLorenzoKurutmalik} from "./dukkan-lorenzo-import";
import {seedRequestedLorenzo23} from "./dukkan-lorenzo-23-import";
import {seedRequestedMusulluCatalog} from "./dukkan-musullu-seed";
import {scanMusulluRecovery,prepareMusulluOfficialSample,registerDukkanImageRecovery} from "./dukkan-image-recovery";
import {importMusulluDukkanCatalog} from "./dukkan-musullu-import";
import {prependDukkanProductCover} from "./dukkan-thumbnail-images";
import {softDeleteDukkanProducts} from "./dukkan-product-soft-delete";
import { buildCariExcel } from "./dukkan-cari-excel";
import {ensureDukkanCariIdentifiers} from "./dukkan-cari-identifiers";
import { parseXlsxRows, isXlsx } from "./dukkan-xlsx-reader";
import { ensureCariExcelSchema, previewCariExcel, importCariExcel } from "./dukkan-cari-excel-bulk";
import {reviseDukkanSalesInvoice} from "./dukkan-sales-invoice-revisions";
import {correctArchivedSalesInvoice} from "./dukkan-archive-sales-corrections";
import {resolveArchiveStockCodes} from "./dukkan-archive-stock-codes";
import {dukkanPhotoAt} from "./dukkan-product-images";
import {extractPositionedPdfWords,parsePositionedCariStatement,importedStatementSchema} from "./dukkan-cari-statement-parser";
import {documentSha256,postImportedStatement,summarizeImportedStatement,selectedStatementIdentity} from "./dukkan-cari-import";
import {defaultInvoiceForm,invoiceFormSchema,resolveInvoiceForm,resolveInvoiceFormForStore,type InvoiceFormKind} from "../shared/dukkan-invoice-forms";

// Store records stay owner-scoped. B2B integration is an explicit mapped catalog bridge.
// Monetary values stay NUMERIC in PostgreSQL, never FLOAT. All postings use transactions.
const SCHEMA = [
  "CREATE TABLE IF NOT EXISTS dukkan_stores (id BIGSERIAL PRIMARY KEY, name TEXT NOT NULL, owner_user_id INTEGER NOT NULL REFERENCES users(id), created_at TIMESTAMPTZ NOT NULL DEFAULT NOW())",
  "CREATE TABLE IF NOT EXISTS dukkan_members (store_id BIGINT NOT NULL REFERENCES dukkan_stores(id), user_id INTEGER NOT NULL REFERENCES users(id), role TEXT NOT NULL CHECK(role IN ('owner','manager','accountant','cashier','viewer')), PRIMARY KEY(store_id,user_id))",
  "CREATE TABLE IF NOT EXISTS dukkan_invoice_form_templates (store_id BIGINT NOT NULL REFERENCES dukkan_stores(id) ON DELETE CASCADE,kind TEXT NOT NULL CHECK(kind IN ('sale','purchase')),settings JSONB NOT NULL DEFAULT '{}'::jsonb,updated_by INTEGER REFERENCES users(id),updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),PRIMARY KEY(store_id,kind))",
  "CREATE TABLE IF NOT EXISTS dukkan_parties (id BIGSERIAL PRIMARY KEY, store_id BIGINT NOT NULL REFERENCES dukkan_stores(id), type TEXT NOT NULL CHECK(type IN ('customer','supplier','both')), name TEXT NOT NULL, tax_number TEXT, phone TEXT, email TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), UNIQUE(store_id,id))",
  "ALTER TABLE dukkan_parties ADD COLUMN IF NOT EXISTS source_cari_no TEXT",
  "ALTER TABLE dukkan_parties ADD COLUMN IF NOT EXISTS account_code TEXT",
  "ALTER TABLE dukkan_parties ADD COLUMN IF NOT EXISTS city TEXT",
  "ALTER TABLE dukkan_parties ADD COLUMN IF NOT EXISTS special_code TEXT",
  "ALTER TABLE dukkan_parties ADD COLUMN IF NOT EXISTS account_kind TEXT",
  "ALTER TABLE dukkan_parties ADD COLUMN IF NOT EXISTS contact_primary TEXT",
  "ALTER TABLE dukkan_parties ADD COLUMN IF NOT EXISTS contact_secondary TEXT",
  "ALTER TABLE dukkan_parties ADD COLUMN IF NOT EXISTS phone_secondary TEXT",
  "ALTER TABLE dukkan_parties ADD COLUMN IF NOT EXISTS fax_number TEXT",
  "ALTER TABLE dukkan_parties ADD COLUMN IF NOT EXISTS mobile_number TEXT",
  "ALTER TABLE dukkan_parties ADD COLUMN IF NOT EXISTS address TEXT",
  "ALTER TABLE dukkan_parties ADD COLUMN IF NOT EXISTS district TEXT",
  "ALTER TABLE dukkan_parties ADD COLUMN IF NOT EXISTS shipping_city TEXT, ADD COLUMN IF NOT EXISTS shipping_district TEXT, ADD COLUMN IF NOT EXISTS shipping_address TEXT",
  "ALTER TABLE dukkan_parties ADD COLUMN IF NOT EXISTS tax_office TEXT",
  "ALTER TABLE dukkan_parties ADD COLUMN IF NOT EXISTS special_code_2 TEXT",
  "ALTER TABLE dukkan_parties ADD COLUMN IF NOT EXISTS special_code_3 TEXT",
  "ALTER TABLE dukkan_parties ADD COLUMN IF NOT EXISTS notes TEXT",
  B2B_PARTY_SCHEMA,
  "CREATE UNIQUE INDEX IF NOT EXISTS dukkan_parties_source_cari_unique ON dukkan_parties(store_id,source_cari_no) WHERE source_cari_no IS NOT NULL",
  "CREATE TABLE IF NOT EXISTS dukkan_products (id BIGSERIAL PRIMARY KEY, store_id BIGINT NOT NULL REFERENCES dukkan_stores(id), sku TEXT NOT NULL, barcode TEXT, name TEXT NOT NULL, unit TEXT NOT NULL DEFAULT 'adet', stock NUMERIC(16,3) NOT NULL DEFAULT 0, purchase_price NUMERIC(18,2) NOT NULL DEFAULT 0, sale_price NUMERIC(18,2) NOT NULL DEFAULT 0, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), UNIQUE(store_id,sku), UNIQUE(store_id,id))",
  "ALTER TABLE dukkan_products DROP CONSTRAINT IF EXISTS dukkan_products_stock_check",
  "ALTER TABLE dukkan_products ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ",
  "ALTER TABLE dukkan_products ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ",
  "CREATE INDEX IF NOT EXISTS dukkan_products_store_visibility_idx ON dukkan_products(store_id,archived_at,deleted_at)",
  "CREATE SEQUENCE IF NOT EXISTS dukkan_invoice_number_seq AS BIGINT START WITH 10000000000000 MINVALUE 10000000000000 MAXVALUE 99999999999999 NO CYCLE",
  "CREATE UNIQUE INDEX IF NOT EXISTS dukkan_products_barcode_unique ON dukkan_products(store_id,barcode) WHERE barcode IS NOT NULL",
  "CREATE TABLE IF NOT EXISTS dukkan_invoices (id BIGSERIAL PRIMARY KEY, store_id BIGINT NOT NULL REFERENCES dukkan_stores(id), party_id BIGINT NOT NULL, kind TEXT NOT NULL CHECK(kind IN ('sale','purchase','sale_return','purchase_return')), invoice_no TEXT NOT NULL, issued_at DATE NOT NULL DEFAULT CURRENT_DATE, subtotal NUMERIC(18,2) NOT NULL, tax_total NUMERIC(18,2) NOT NULL, grand_total NUMERIC(18,2) NOT NULL, status TEXT NOT NULL DEFAULT 'posted', request_key UUID NOT NULL, created_by INTEGER NOT NULL REFERENCES users(id), created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), FOREIGN KEY(store_id,party_id) REFERENCES dukkan_parties(store_id,id), UNIQUE(store_id,kind,invoice_no), UNIQUE(store_id,request_key))",
  SALES_DRAFT_SCHEMA_SQL,
  LOGISTICS_SCHEMA_SQL,
  PTT_CARGO_SCHEMA_SQL,
  BALANCE_SYNC_SCHEMA_SQL,
  "ALTER TABLE dukkan_invoices ADD COLUMN IF NOT EXISTS source_document_no TEXT",
  "ALTER TABLE dukkan_invoices ADD COLUMN IF NOT EXISTS b2b_order_id TEXT",
  "CREATE UNIQUE INDEX IF NOT EXISTS dukkan_invoice_b2b_order_unique ON dukkan_invoices(b2b_order_id) WHERE b2b_order_id IS NOT NULL",
  "CREATE TABLE IF NOT EXISTS dukkan_b2b_return_receipts(return_id TEXT PRIMARY KEY,order_id TEXT NOT NULL,store_id BIGINT NOT NULL REFERENCES dukkan_stores(id),created_by INTEGER NOT NULL REFERENCES users(id),created_at TIMESTAMPTZ NOT NULL DEFAULT NOW())",
  "CREATE TABLE IF NOT EXISTS dukkan_b2b_return_receipt_lines(return_id TEXT NOT NULL REFERENCES dukkan_b2b_return_receipts(return_id),product_id BIGINT NOT NULL REFERENCES dukkan_products(id),quantity NUMERIC(16,3) NOT NULL CHECK(quantity>0),PRIMARY KEY(return_id,product_id))",
  "ALTER TABLE dukkan_invoices ADD COLUMN IF NOT EXISTS revision INTEGER NOT NULL DEFAULT 0",
  "ALTER TABLE dukkan_invoices ADD COLUMN IF NOT EXISTS shipping_type TEXT",
  "ALTER TABLE dukkan_invoices ADD COLUMN IF NOT EXISTS package_count INTEGER CHECK(package_count>0 AND package_count<=999999)",
  SHIPPING_COST_SCHEMA_SQL,
  "ALTER TABLE dukkan_invoices ADD COLUMN IF NOT EXISTS issued_time TIME WITHOUT TIME ZONE",
  "CREATE TABLE IF NOT EXISTS dukkan_invoice_audit (id BIGSERIAL PRIMARY KEY,store_id BIGINT NOT NULL REFERENCES dukkan_stores(id),invoice_id BIGINT NOT NULL REFERENCES dukkan_invoices(id),action TEXT NOT NULL CHECK(action IN (\'edit\',\'delete\')),previous_data JSONB NOT NULL,next_data JSONB NOT NULL,changed_by INTEGER NOT NULL REFERENCES users(id),changed_at TIMESTAMPTZ NOT NULL DEFAULT NOW())",
  "CREATE INDEX IF NOT EXISTS dukkan_invoice_audit_lookup ON dukkan_invoice_audit(store_id,invoice_id,changed_at DESC)",
  "CREATE TABLE IF NOT EXISTS dukkan_invoice_lines (id BIGSERIAL PRIMARY KEY, invoice_id BIGINT NOT NULL REFERENCES dukkan_invoices(id), product_id BIGINT NOT NULL REFERENCES dukkan_products(id), quantity NUMERIC(16,3) NOT NULL CHECK(quantity>0), unit_price NUMERIC(18,2) NOT NULL CHECK(unit_price>=0), tax_rate NUMERIC(5,2) NOT NULL CHECK(tax_rate>=0 AND tax_rate<=100), line_total NUMERIC(18,2) NOT NULL)",
  "ALTER TABLE dukkan_invoice_lines ADD COLUMN IF NOT EXISTS recorded_unit_cost NUMERIC(18,2) CHECK(recorded_unit_cost>=0)",
  "CREATE INDEX IF NOT EXISTS dukkan_recent_sale_arrivals_idx ON dukkan_invoices(created_at DESC) WHERE kind='sale' AND status='posted'",
  "CREATE INDEX IF NOT EXISTS dukkan_arrival_invoice_lines_idx ON dukkan_invoice_lines(invoice_id)",
  "CREATE TABLE IF NOT EXISTS dukkan_stock_movements (id BIGSERIAL PRIMARY KEY, store_id BIGINT NOT NULL REFERENCES dukkan_stores(id), product_id BIGINT NOT NULL, delta NUMERIC(16,3) NOT NULL CHECK(delta<>0), reason TEXT NOT NULL, invoice_id BIGINT REFERENCES dukkan_invoices(id), note TEXT, created_by INTEGER NOT NULL REFERENCES users(id), created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), FOREIGN KEY(store_id,product_id) REFERENCES dukkan_products(store_id,id))",
  "ALTER TABLE dukkan_stock_movements ADD COLUMN IF NOT EXISTS request_key UUID",
  "ALTER TABLE dukkan_stock_movements ADD COLUMN IF NOT EXISTS edited_at TIMESTAMPTZ",
  "ALTER TABLE dukkan_stock_movements ADD COLUMN IF NOT EXISTS edited_by INTEGER REFERENCES users(id)",
  "ALTER TABLE dukkan_stock_movements ADD COLUMN IF NOT EXISTS voided_at TIMESTAMPTZ",
  ...B2B_ORDER_STOCK_SCHEMA,
  "ALTER TABLE dukkan_stock_movements ADD COLUMN IF NOT EXISTS voided_by INTEGER REFERENCES users(id)",
  "CREATE UNIQUE INDEX IF NOT EXISTS dukkan_stock_request_key_unique ON dukkan_stock_movements(store_id,request_key) WHERE request_key IS NOT NULL",
  "CREATE TABLE IF NOT EXISTS dukkan_stock_movement_audit (id BIGSERIAL PRIMARY KEY,store_id BIGINT NOT NULL, movement_id BIGINT NOT NULL REFERENCES dukkan_stock_movements(id),action TEXT NOT NULL CHECK(action IN ('edit','delete')),previous_delta NUMERIC(16,3) NOT NULL,new_delta NUMERIC(16,3) NOT NULL,previous_note TEXT,new_note TEXT,stock_before NUMERIC(16,3) NOT NULL,stock_after NUMERIC(16,3) NOT NULL,changed_by INTEGER NOT NULL REFERENCES users(id),changed_at TIMESTAMPTZ NOT NULL DEFAULT NOW())",
  "CREATE INDEX IF NOT EXISTS dukkan_stock_audit_store_movement_idx ON dukkan_stock_movement_audit(store_id,movement_id,changed_at DESC)",
  "CREATE TABLE IF NOT EXISTS dukkan_orders (id BIGSERIAL PRIMARY KEY, store_id BIGINT NOT NULL REFERENCES dukkan_stores(id), party_id BIGINT NOT NULL, kind TEXT NOT NULL CHECK(kind IN ('sale','purchase')), order_no TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'open', created_by INTEGER NOT NULL REFERENCES users(id), created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), FOREIGN KEY(store_id,party_id) REFERENCES dukkan_parties(store_id,id), UNIQUE(store_id,kind,order_no))",
  "CREATE TABLE IF NOT EXISTS dukkan_order_lines (id BIGSERIAL PRIMARY KEY, order_id BIGINT NOT NULL REFERENCES dukkan_orders(id), product_id BIGINT NOT NULL REFERENCES dukkan_products(id), quantity NUMERIC(16,3) NOT NULL CHECK(quantity>0), unit_price NUMERIC(18,2) NOT NULL CHECK(unit_price>=0))",
  "CREATE TABLE IF NOT EXISTS dukkan_banks (id BIGSERIAL PRIMARY KEY, store_id BIGINT NOT NULL REFERENCES dukkan_stores(id), name TEXT NOT NULL, iban TEXT, currency TEXT NOT NULL DEFAULT 'TRY', created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), UNIQUE(store_id,id))",
  "CREATE TABLE IF NOT EXISTS dukkan_bank_movements (id BIGSERIAL PRIMARY KEY, store_id BIGINT NOT NULL REFERENCES dukkan_stores(id), bank_id BIGINT NOT NULL, amount NUMERIC(18,2) NOT NULL CHECK(amount<>0), type TEXT NOT NULL, note TEXT, payment_id BIGINT, created_by INTEGER NOT NULL REFERENCES users(id), created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), FOREIGN KEY(store_id,bank_id) REFERENCES dukkan_banks(store_id,id))",
  "CREATE TABLE IF NOT EXISTS dukkan_cari_entries (id BIGSERIAL PRIMARY KEY, store_id BIGINT NOT NULL REFERENCES dukkan_stores(id), party_id BIGINT NOT NULL, debit NUMERIC(18,2) NOT NULL DEFAULT 0, credit NUMERIC(18,2) NOT NULL DEFAULT 0, description TEXT NOT NULL, invoice_id BIGINT REFERENCES dukkan_invoices(id), payment_id BIGINT, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), FOREIGN KEY(store_id,party_id) REFERENCES dukkan_parties(store_id,id))",
  CARI_MOVEMENT_EDIT_SCHEMA_SQL,
  "CREATE TABLE IF NOT EXISTS dukkan_cari_import_batches (id BIGSERIAL PRIMARY KEY,store_id BIGINT NOT NULL REFERENCES dukkan_stores(id),party_id BIGINT NOT NULL,source_sha256 TEXT NOT NULL,source_filename TEXT NOT NULL,source_company TEXT,source_currency TEXT,report_date TEXT,source_page_count INTEGER,entry_count INTEGER,reported_balance NUMERIC(18,2),imported_by INTEGER NOT NULL REFERENCES users(id),imported_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),UNIQUE(store_id,party_id,source_sha256),FOREIGN KEY(store_id,party_id) REFERENCES dukkan_parties(store_id,id))",
  "CREATE TABLE IF NOT EXISTS dukkan_cari_import_entries (id BIGSERIAL PRIMARY KEY,store_id BIGINT NOT NULL,party_id BIGINT NOT NULL,batch_id BIGINT NOT NULL REFERENCES dukkan_cari_import_batches(id),entry_id BIGINT NOT NULL UNIQUE REFERENCES dukkan_cari_entries(id),document_date DATE NOT NULL,due_date DATE,kind TEXT NOT NULL,document_no TEXT NOT NULL,source_description TEXT,source_balance NUMERIC(18,2),source_page INTEGER NOT NULL,source_position INTEGER NOT NULL,FOREIGN KEY(store_id,party_id) REFERENCES dukkan_parties(store_id,id),UNIQUE(store_id,party_id,kind,document_date,document_no))",
  "ALTER TABLE dukkan_cari_import_entries ADD COLUMN IF NOT EXISTS voided_at TIMESTAMPTZ",
  "ALTER TABLE dukkan_cari_import_entries ADD COLUMN IF NOT EXISTS revision INTEGER NOT NULL DEFAULT 0",
  "ALTER TABLE dukkan_cari_import_entries ADD COLUMN IF NOT EXISTS edited_at TIMESTAMPTZ",
  "ALTER TABLE dukkan_cari_import_entries ADD COLUMN IF NOT EXISTS edited_by INTEGER REFERENCES users(id)",
  "CREATE TABLE IF NOT EXISTS dukkan_archive_invoice_audit (id BIGSERIAL PRIMARY KEY,store_id BIGINT NOT NULL REFERENCES dukkan_stores(id),import_entry_id BIGINT NOT NULL REFERENCES dukkan_cari_import_entries(id),action TEXT NOT NULL CHECK(action IN ('edit','delete')),previous_data JSONB NOT NULL,next_data JSONB NOT NULL,changed_by INTEGER NOT NULL REFERENCES users(id),changed_at TIMESTAMPTZ NOT NULL DEFAULT NOW())",
  "CREATE INDEX IF NOT EXISTS dukkan_archive_invoice_audit_lookup ON dukkan_archive_invoice_audit(store_id,import_entry_id,changed_at DESC)",
  "CREATE TABLE IF NOT EXISTS dukkan_cari_import_lines (id BIGSERIAL PRIMARY KEY,import_entry_id BIGINT NOT NULL REFERENCES dukkan_cari_import_entries(id),line_position INTEGER NOT NULL,product_name TEXT NOT NULL,quantity NUMERIC(16,3) NOT NULL,unit TEXT NOT NULL,unit_price NUMERIC(18,2) NOT NULL,discounted_unit_price NUMERIC(18,2),line_total NUMERIC(18,2) NOT NULL,UNIQUE(import_entry_id,line_position))",
  "ALTER TABLE dukkan_cari_import_lines ADD COLUMN IF NOT EXISTS product_id BIGINT REFERENCES dukkan_products(id)",
  "CREATE INDEX IF NOT EXISTS dukkan_cari_import_entries_store_lookup_idx ON dukkan_cari_import_entries(store_id,party_id,document_date,entry_id)",
  "CREATE INDEX IF NOT EXISTS dukkan_cari_import_lines_entry_idx ON dukkan_cari_import_lines(import_entry_id,line_position)",
  "CREATE TABLE IF NOT EXISTS dukkan_payments (id BIGSERIAL PRIMARY KEY, store_id BIGINT NOT NULL REFERENCES dukkan_stores(id), party_id BIGINT NOT NULL, direction TEXT NOT NULL CHECK(direction IN ('collection','payment')), method TEXT NOT NULL CHECK(method IN ('cash','bank')), bank_id BIGINT, amount NUMERIC(18,2) NOT NULL CHECK(amount>0), note TEXT, created_by INTEGER NOT NULL REFERENCES users(id), created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), FOREIGN KEY(store_id,party_id) REFERENCES dukkan_parties(store_id,id), FOREIGN KEY(store_id,bank_id) REFERENCES dukkan_banks(store_id,id))",
  "ALTER TABLE dukkan_payments DROP CONSTRAINT IF EXISTS dukkan_payments_method_check",
  "ALTER TABLE dukkan_payments ADD CONSTRAINT dukkan_payments_method_check CHECK(method IN ('cash','bank','card','other'))",
  "ALTER TABLE dukkan_payments ADD COLUMN IF NOT EXISTS paid_on DATE",
  "ALTER TABLE dukkan_payments ADD COLUMN IF NOT EXISTS document_no TEXT",
  "ALTER TABLE dukkan_payments ADD COLUMN IF NOT EXISTS request_key UUID",
  "CREATE UNIQUE INDEX IF NOT EXISTS dukkan_payments_request_key_unique ON dukkan_payments(store_id,request_key) WHERE request_key IS NOT NULL",
  "CREATE TABLE IF NOT EXISTS dukkan_cari_openings (store_id BIGINT NOT NULL, party_id BIGINT NOT NULL, entry_id BIGINT NOT NULL REFERENCES dukkan_cari_entries(id), opened_on DATE NOT NULL, created_by INTEGER NOT NULL REFERENCES users(id), created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), PRIMARY KEY(store_id,party_id), FOREIGN KEY(store_id,party_id) REFERENCES dukkan_parties(store_id,id))",
  "CREATE TABLE IF NOT EXISTS dukkan_instruments (id BIGSERIAL PRIMARY KEY, store_id BIGINT NOT NULL REFERENCES dukkan_stores(id), party_id BIGINT NOT NULL, kind TEXT NOT NULL CHECK(kind IN ('cheque','promissory')), direction TEXT NOT NULL CHECK(direction IN ('received','issued')), document_no TEXT NOT NULL, amount NUMERIC(18,2) NOT NULL CHECK(amount>0), due_date DATE NOT NULL, status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','settled','bounced','cancelled')), note TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), FOREIGN KEY(store_id,party_id) REFERENCES dukkan_parties(store_id,id), UNIQUE(store_id,kind,direction,document_no))",
  "ALTER TABLE dukkan_instruments ADD COLUMN IF NOT EXISTS issued_on DATE",
  "CREATE INDEX IF NOT EXISTS dukkan_invoice_store_idx ON dukkan_invoices(store_id,issued_at DESC)",
  "CREATE INDEX IF NOT EXISTS dukkan_stock_store_idx ON dukkan_stock_movements(store_id,created_at DESC)",
  "CREATE INDEX IF NOT EXISTS dukkan_stock_product_history_idx ON dukkan_stock_movements(store_id,product_id,created_at DESC,id DESC)",
  "CREATE INDEX IF NOT EXISTS dukkan_invoice_lines_product_history_idx ON dukkan_invoice_lines(product_id,invoice_id,id)",
  "CREATE INDEX IF NOT EXISTS dukkan_cari_store_idx ON dukkan_cari_entries(store_id,party_id,created_at DESC)"
].join(";\n") + ";";

// Reset one or more accounts' *ledger history*. Never remove party cards,
// invoices, payments, bank movements or stock movements in this operation.
// All FK-linked import records are deleted before their parent ledger rows.
// Caller must own a transaction and lock the selected party rows first.
async function clearCariMovementRows(c:PoolClient,sid:number,partyIds:number[]){
  await c.query("SELECT pg_advisory_xact_lock($1,$2)",[31031,sid]);
  if(!partyIds.length)return {partyCount:0,deletedMovements:0,oldBalance:"0",remainingMovements:0,
    deletedExcelRows:0,deletedImportedRows:0};
  const params:[number,number[]]=[sid,partyIds];
  const initial=await c.query(
    "SELECT COUNT(*)::int AS movement_count,COALESCE(SUM(debit-credit),0)::text AS balance "+
    "FROM dukkan_cari_entries WHERE store_id=$1 AND party_id=ANY($2::bigint[])",params
  );
  // Excel-import rows also reference dukkan_cari_entries(id); deleting only the
  // imported statements and openings leaves a foreign-key violation.
  const excel=await c.query(
    "DELETE FROM dukkan_cari_excel_rows WHERE store_id=$1 AND "+
    "(party_id=ANY($2::bigint[]) OR entry_id IN "+
    "(SELECT id FROM dukkan_cari_entries WHERE store_id=$1 AND party_id=ANY($2::bigint[])))",
    params
  );
  const imported=await c.query(
    "SELECT id FROM dukkan_cari_import_entries WHERE store_id=$1 AND "+
    "(party_id=ANY($2::bigint[]) OR entry_id IN "+
    "(SELECT id FROM dukkan_cari_entries WHERE store_id=$1 AND party_id=ANY($2::bigint[])))",
    params
  );
  const importedIds=imported.rows.map(row=>row.id);
  if(importedIds.length){
    await c.query("DELETE FROM dukkan_archive_invoice_audit WHERE store_id=$1 AND import_entry_id=ANY($2::bigint[])",[sid,importedIds]);
    await c.query("DELETE FROM dukkan_cari_import_lines WHERE import_entry_id=ANY($1::bigint[])",[importedIds]);
    await c.query("DELETE FROM dukkan_cari_import_entries WHERE store_id=$1 AND id=ANY($2::bigint[])",[sid,importedIds]);
  }
  await c.query("DELETE FROM dukkan_cari_openings WHERE store_id=$1 AND party_id=ANY($2::bigint[])",params);
  const entries=await c.query(
    "DELETE FROM dukkan_cari_entries WHERE store_id=$1 AND party_id=ANY($2::bigint[])",params
  );
  await c.query(
    "DELETE FROM dukkan_cari_import_batches b WHERE b.store_id=$1 AND b.party_id=ANY($2::bigint[]) "+
    "AND NOT EXISTS(SELECT 1 FROM dukkan_cari_import_entries e WHERE e.batch_id=b.id)",params
  );
  await c.query(
    "DELETE FROM dukkan_cari_excel_batches b WHERE b.store_id=$1 AND "+
    "NOT EXISTS(SELECT 1 FROM dukkan_cari_excel_rows e WHERE e.batch_id=b.id)",[sid]
  );
  const checked=await c.query(
    "SELECT COUNT(*)::int AS remaining,COALESCE(SUM(debit-credit),0)::text AS balance "+
    "FROM dukkan_cari_entries WHERE store_id=$1 AND party_id=ANY($2::bigint[])",params
  );
  if(Number(checked.rows[0].remaining)!==0||Number(checked.rows[0].balance)!==0)
    throw Object.assign(new Error("Cari hareketleri veya bakiyesi sıfırlanamadı; işlem geri alındı."),{status:409});
  return {partyCount:partyIds.length,deletedMovements:entries.rowCount||0,
    oldBalance:initial.rows[0].balance,remainingMovements:0,
    deletedExcelRows:excel.rowCount||0,deletedImportedRows:importedIds.length};
}

// One-time execution of the owner's explicitly approved 20 Nov 2026 request.
// Strictly limited to the existing ÇALIŞKAN GROUP store in this production project;
// an audit marker is committed in the very same transaction to prevent replay.
async function clearApprovedCaliskanGroupOnce(db:NonNullable<typeof pool>){
  if(process.env.RAILWAY_PROJECT_ID!=="169cc9d7-b4b5-43b1-8b7e-3a18b4ecef7f"||
     process.env.RAILWAY_SERVICE_ID!=="9ccfcca5-4c8c-49cc-985e-465ead945376"||
     process.env.RAILWAY_ENVIRONMENT_NAME!=="production")return;
  await ensureCariExcelSchema(db);
  const c=await db.connect();
  try{
    await c.query("BEGIN");
    await c.query("SELECT pg_advisory_xact_lock($1,$2)",[31031,1]);
    const shop=await c.query("SELECT id,name FROM dukkan_stores WHERE id=$1 FOR UPDATE",[1]);
    if(shop.rows.length!==1||String(shop.rows[0].name).trim().toLocaleUpperCase("tr-TR")!=="ÇALIŞKAN GROUP"){
      await c.query("ROLLBACK");
      console.error("Dukkan cari one-time clear skipped: store 1 is not ÇALIŞKAN GROUP");
      return;
    }
    await c.query(
      "CREATE TABLE IF NOT EXISTS dukkan_cari_clear_audit ("+
      "id BIGSERIAL PRIMARY KEY,store_id BIGINT NOT NULL REFERENCES dukkan_stores(id),"+
      "request_key TEXT NOT NULL UNIQUE,party_count INTEGER NOT NULL,"+
      "deleted_movements INTEGER NOT NULL,deleted_excel_rows INTEGER NOT NULL,"+
      "deleted_imported_rows INTEGER NOT NULL,old_total_balance NUMERIC(18,2) NOT NULL,"+
      "completed_at TIMESTAMPTZ NOT NULL DEFAULT NOW())"
    );
    const key="2026-11-20-caliskan-group-all-ledger-movements-clear-1";
    const done=await c.query("SELECT id FROM dukkan_cari_clear_audit WHERE request_key=$1",[key]);
    if(done.rowCount){
      await c.query("COMMIT");
      console.info("Dukkan one-time cari clear already completed",{storeId:1,requestKey:key});
      return;
    }
    const parties=await c.query("SELECT id FROM dukkan_parties WHERE store_id=$1 ORDER BY id FOR UPDATE",[1]);
    const ids=parties.rows.map(row=>Number(row.id));
    const outcome=await clearCariMovementRows(c,1,ids);
    const total=await c.query(
      "SELECT COUNT(*)::int AS remaining,COALESCE(SUM(debit-credit),0)::text AS total_balance "+
      "FROM dukkan_cari_entries WHERE store_id=$1",[1]
    );
    if(Number(total.rows[0].remaining)!==0||Number(total.rows[0].total_balance)!==0)
      throw Error("One-time cari reset verification failed; rolling back");
    await c.query(
      "INSERT INTO dukkan_cari_clear_audit (store_id,request_key,party_count,deleted_movements,"+
      "deleted_excel_rows,deleted_imported_rows,old_total_balance) "+
      "VALUES($1,$2,$3,$4,$5,$6,$7)",
      [1,key,outcome.partyCount,outcome.deletedMovements,outcome.deletedExcelRows,
       outcome.deletedImportedRows,outcome.oldBalance]
    );
    await c.query("COMMIT");
    console.info("Dukkan one-time cari clear COMPLETED",{
      storeId:1,...outcome,verifiedRemaining:total.rows[0].remaining,
      verifiedBalance:total.rows[0].total_balance
    });
  }catch(error){
    await c.query("ROLLBACK").catch(()=>{});
    console.error("Dukkan one-time cari clear FAILED; rolled back",error);
    throw error;
  }finally{c.release();}
}

// Owner-requested direct one-time GINT import, not an interactive endpoint.
async function seedRequestedGintThermos(db: NonNullable<typeof pool>) {
  const batchKey="gint-thermos-21-20261207-v1";
  const shops=await db.query("SELECT id FROM dukkan_stores WHERE LOWER(TRIM(name))=LOWER('ÇALIŞKAN GROUP') ORDER BY id LIMIT 2");
  if(shops.rows.length!==1)return {status:shops.rows.length?"ambiguous_store":"no_matching_store"};
  const sid=Number(shops.rows[0].id);
  if(!Number.isSafeInteger(sid)||sid<=0)throw new Error("Mağaza kimliği doğrulanamadı.");
    const rows: ReadonlyArray<readonly [string,number]> = [
      [
        "1200 ML Ayıcık Desenli Pipetli Çelik Termos – Pembe",
        750
      ],
      [
        "1200 ML Miracle Desenli Pipetli Çelik Termos – Siyah",
        750
      ],
      [
        "1200 ML Catcat Desenli Pipetli Çelik Termos – Mavi",
        750
      ],
      [
        "1200 ML Kiraz Desenli Pipetli Çelik Termos – Kırmızı",
        750
      ],
      [
        "Degrade Renkli Kulplu Pipetli Çelik Termos – Pembe Yeşil",
        650
      ],
      [
        "Kulplu Çelik Termos – Turkuaz",
        650
      ],
      [
        "Hayalet Desenli Taşıma Kulplu Çelik Termos – Açık Pembe",
        650
      ],
      [
        "Gül Desenli Taşıma Kulplu Çelik Termos – Pembe",
        650
      ],
      [
        "Penguin Fashion Çelik Termos – Gümüş",
        450
      ],
      [
        "Penguin Fashion Çelik Termos – Gold",
        450
      ],
      [
        "Penguin Fashion Çelik Termos – Siyah",
        350
      ],
      [
        "Sevimli Karakter Desenli Taşıma Kulplu Çelik Termos – Mavi",
        650
      ],
      [
        "Halloween Desenli Taşıma Kulplu Çelik Termos – Pembe",
        650
      ],
      [
        "Bal Kabağı ve Hayalet Desenli Çelik Termos – Yeşil",
        650
      ],
      [
        "Puantiyeli Taşıma Kulplu Çelik Termos – Beyaz",
        650
      ],
      [
        "Ayıcık ve Kalp Desenli Taşıma Kulplu Çelik Termos – Beyaz",
        650
      ],
      [
        "Hayalet Desenli Taşıma Kulplu Çelik Termos – Fuşya",
        650
      ],
      [
        "Halloween Kedi Desenli Taşıma Kulplu Çelik Termos – Yeşil",
        650
      ],
      [
        "Grinch Desenli Taşıma Kulplu Çelik Termos – Beyaz",
        650
      ],
      [
        "Lorenzo Black 2,5 Litre Çelik Termos",
        550
      ],
      [
        "Lorenzo Black 1,5 Litre Çelik Termos",
        450
      ]
    ];
    const prepared=rows.map(([name,purchasePrice],index)=>({
      name,purchasePrice,salePrice:Math.round(purchasePrice*110)/100,
      sku:"G-"+String(index+1).padStart(3,"0"),
    }));

  const c=await db.connect();
  try {
    await c.query("BEGIN");
    await c.query("SELECT pg_advisory_xact_lock(hashtext($1))",["gint_catalog_20261207_"+sid]);
    await c.query("CREATE TABLE IF NOT EXISTS dukkan_requested_product_batches(store_id BIGINT NOT NULL REFERENCES dukkan_stores(id),batch_key TEXT NOT NULL,inserted_count INT NOT NULL,updated_count INT NOT NULL,created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),PRIMARY KEY(store_id,batch_key))");
    const prior=await c.query("SELECT inserted_count FROM dukkan_requested_product_batches WHERE store_id=$1 AND batch_key=$2",[sid,batchKey]);
    if(prior.rows.length){
      await c.query("COMMIT");
      return {status:"already_completed",storeId:sid,inserted:Number(prior.rows[0].inserted_count)};
    }
    // Preserve all existing codes, including deleted/archived product history.
    const existing=await c.query(
      "SELECT id,sku,b2b_source_sku,name,brand,category,unit,purchase_price,sale_price,units_per_box,min_order_qty,deleted_at,archived_at FROM dukkan_products WHERE store_id=$1 AND (UPPER(TRIM(sku)) LIKE 'G-%' OR UPPER(TRIM(b2b_source_sku)) LIKE 'G-%' OR (brand='GINT' AND category='TERMOS')) FOR UPDATE",
      [sid]);
    const norm=(value:unknown)=>String(value||"").trim().toUpperCase();
    const occupied=new Set<string>();
    for(const e of existing.rows){for(const value of [e.sku,e.b2b_source_sku])if(value)occupied.add(norm(value));}
    const reserved=new Set(prepared.map(p=>p.sku));
    const mapped:Array<{requested:string;sku:string;id:string;name:string}>=[];
    const remapped:Array<{requested:string;sku:string;name:string}>=[];
    let next=22;
    let inserted=0;
    for(const p of prepared){
      const same=existing.rows.filter(e=>!e.deleted_at&&!e.archived_at&&e.name===p.name&&e.brand==="GINT"&&
        e.category==="TERMOS"&&norm(e.unit)==="ADET"&&Number(e.purchase_price)===p.purchasePrice&&
        Number(e.sale_price)===p.salePrice&&Number(e.units_per_box)===6&&Number(e.min_order_qty)===1);
      const old=same.find(e=>norm(e.b2b_source_sku||e.sku)===p.sku)||same[0];
      if(old){
        const code=String(old.b2b_source_sku||old.sku);
        mapped.push({requested:p.sku,sku:code,id:String(old.id),name:p.name});
        if(norm(code)!==p.sku)remapped.push({requested:p.sku,sku:code,name:p.name});
        continue;
      }
      let sku=p.sku;
      if(occupied.has(sku)){
        do{sku="G-"+String(next++).padStart(3,"0");}while(occupied.has(sku)||reserved.has(sku));
        remapped.push({requested:p.sku,sku,name:p.name});
      }
      occupied.add(sku);
      const saved=await c.query(
        "INSERT INTO dukkan_products(store_id,name,sku,unit,purchase_price,sale_price,brand,category,units_per_box,min_order_qty,publish_b2b,images) "+
        "VALUES($1,$2,$3,'ADET',$4,$5,'GINT','TERMOS',6,1,FALSE,'[]'::jsonb) RETURNING *",
        [sid,p.name,sku,money(p.purchasePrice),money(p.salePrice)]);
      const linked=await syncDukkanToB2B(c,saved.rows[0]);
      mapped.push({requested:p.sku,sku,id:String(linked.id),name:p.name});
      inserted++;
    }
    const verified=await c.query("SELECT id,sku,b2b_source_sku,name,brand,category,unit,purchase_price,sale_price,units_per_box,min_order_qty FROM dukkan_products WHERE store_id=$1 AND deleted_at IS NULL AND archived_at IS NULL AND id=ANY($2::bigint[])",[sid,mapped.map(p=>p.id)]);
    if(verified.rows.length!==prepared.length||!mapped.every((m,i)=>{
      const v=verified.rows.find(e=>String(e.id)===m.id),p=prepared[i];
      return v&&v.name===p.name&&norm(v.b2b_source_sku||v.sku)===norm(m.sku)&&v.brand==="GINT"&&v.category==="TERMOS"&&norm(v.unit)==="ADET"&&Number(v.purchase_price)===p.purchasePrice&&Number(v.sale_price)===p.salePrice&&Number(v.units_per_box)===6&&Number(v.min_order_qty)===1;
    }))throw new Error("GINT ürünleri doğrulanamadı, işlem geri alındı.");
    await c.query("INSERT INTO dukkan_requested_product_batches(store_id,batch_key,inserted_count,updated_count) VALUES($1,$2,$3,0)",[sid,batchKey,inserted]);
    await c.query("COMMIT");
    return {status:"completed",storeId:sid,inserted,existing:prepared.length-inserted,verified:verified.rows.length,remapped,skus:mapped.map(m=>m.sku)};
  }catch(error){
    await c.query("ROLLBACK").catch(()=>undefined);
    throw error;
  }finally{c.release();}
}

let schemaPromise: Promise<void> | undefined;
// Invoice-time balances, not today's balance minus the invoice. The document
// date controls chronology; a posted invoice retains its original timestamp
// even when a revision recreates its accounting entry. Payment entries retain
// their own timestamps. All rows are restricted to the same store and party.

// The daily list reads B2B approval times, which are otherwise created on first use.
let todaySchema:Promise<unknown>|null=null;
function ensureTodaySchema(db:NonNullable<typeof pool>){
  if(!todaySchema)todaySchema=db.query("ALTER TABLE b2b_orders ADD COLUMN IF NOT EXISTS fulfillment_status TEXT")
    .then(()=>db.query(BANK_APPROVAL_SCHEMA_SQL)).catch(error=>{todaySchema=null;throw error;});
  return todaySchema;
}
export async function ready() {
  if (!pool) throw Object.assign(new Error("PostgreSQL bağlantısı gerekli"), { status: 503 });
  if (!schemaPromise) schemaPromise = pool.query(SCHEMA)
    .then(async () => {
      const identifiers=await ensureDukkanCariIdentifiers(pool!);
      console.info("Dukkan cari identifiers:",JSON.stringify(identifiers));
    })
    .then(() => ensurePrivateProductSchema())
    .then(() => ensureDukkanB2BBridge(pool!))
    .then(() => backfillExistingDukkanProducts(pool!))
    .then(async()=>{
      // Seed the requested ÇALIŞKAN GROUP catalog on service initialization,
      // without waiting for the browser to open its Products page.
      try{
        const primary=await pool!.query(
          "SELECT id FROM dukkan_stores WHERE LOWER(TRIM(name))=LOWER('ÇALIŞKAN GROUP') ORDER BY id LIMIT 1",
        );
        if(primary.rows[0]){
          const result=await importAllB2BToDukkan(pool!,Number(primary.rows[0].id));
          console.info("Dukkan B2B initial catalog sync:",result);
        }
      }catch(error){
        console.error("Dukkan B2B initial sync failed; existing store data remains available:",error);
      }
      // User-approved, atomic, one-time Lorenzo catalog import.
      // An unrelated SKU collision must never prevent Dükkan from starting.
      try{
        const outcome=await seedRequestedLorenzoKurutmalik(pool!);
        console.info("Dukkan Lorenzo catalog import:",outcome);
      }catch(error){
        console.error("Dukkan Lorenzo catalog import blocked; no partial changes:",error);
      }
      // One-time, repeat-safe 23-item Lorenzo iron board/ladder import.
      try{
        const result=await seedRequestedLorenzo23(pool!);
        console.info("Dukkan Lorenzo 23 catalog import:",result);
      }catch(error){
        console.error("Dukkan Lorenzo 23 catalog import blocked; no partial changes:",error);
      }
      try{
        const result=await seedRequestedGintThermos(pool!);
        console.info("Dukkan GINT 21 direct catalog import:",result);
      }catch(error){
        console.error("Dukkan GINT 21 import blocked; transaction rolled back:",error);
      }
      // Owner-requested Musullu PDF direct transfer: 116 products, 142 PDF images.
      // Always hidden on B2B with zero on-hand stock; one-time transaction.
      try{
        const result=await seedRequestedMusulluCatalog(pool!);
        console.info("Dukkan Musullu 116 direct catalog import:",result);
      }catch(error){
        console.error("Dukkan Musullu 116 import blocked; transaction rolled back:",error);
      }
      try{
        const group=await pool!.query("SELECT id FROM dukkan_stores WHERE LOWER(TRIM(name))=LOWER('ÇALIŞKAN GROUP') ORDER BY id LIMIT 2");
        if(group.rows.length===1){
          const sid=Number(group.rows[0].id);
          console.info("Dukkan Musullu image quality scan:",await scanMusulluRecovery(pool!,sid));
          void prepareMusulluOfficialSample(pool!,sid)
            .then(result=>console.info("Dukkan Musullu verified official photo recovery:",result))
            .catch(error=>console.error("Dukkan official photo recovery failed:",error));
        }
      }catch(error){console.error("Dukkan image recovery audit deferred:",error);}
    })
    .then(async()=>{try{console.info("Dukkan requested sales draft:",await seedRequestedSalesDraft(pool!));}catch(error){console.error("Dukkan requested sales draft not saved:",error instanceof Error?error.message:"unknown");}try{console.info("Dukkan requested purchase draft:",await seedRequestedPurchaseDraft(pool!));}catch(error){console.error("Dukkan requested purchase draft not saved:",error instanceof Error?error.message:"unknown");}})
    .then(async()=>{try{await clearApprovedCaliskanGroupOnce(pool!);}catch(error){console.error("Dukkan approved cari clear needs attention:",error);}})
    .then(async()=>{try{console.info("Dukkan B2B customer sync:",await syncB2BCustomers(pool!));}catch(error){console.error("Dukkan B2B customer sync failed:",error instanceof Error?error.message:"unknown");}})
    .catch((error) => { schemaPromise = undefined; throw error; });
  await schemaPromise;
  return pool;
}
// Full B2B reconciliation must not block the product-list HTTP response.
const catalogImportRunning=new Map<number,Promise<void>>();
const catalogImportCheckedAt=new Map<number,number>();
function syncMissingB2BWithoutBlocking(db:Parameters<typeof importAllB2BToDukkan>[0],sid:number){
  if(catalogImportRunning.has(sid)||Date.now()-(catalogImportCheckedAt.get(sid)||0)<15000)return;
  catalogImportCheckedAt.set(sid,Date.now());
  const task=importAllB2BToDukkan(db,sid).then(r=>{
    if(r.imported||r.skipped)console.info("Dukkan catalog sync:",{sid,...r});
  }).catch(err=>console.error("Dukkan catalog sync failed:",err))
    .finally(()=>{catalogImportRunning.delete(sid);});
  catalogImportRunning.set(sid,task);
}
const id = z.coerce.number().int().positive();
const twoDecimals=(n:number)=>Math.abs(n*100-Math.round(n*100))<0.00001;
const threeDecimals=(n:number)=>Math.abs(n*1000-Math.round(n*1000))<0.00001;
const amount = z.coerce.number().finite().min(0.01).max(999999999999).refine(twoDecimals,"Tutar en fazla iki ondalık basamak içerebilir");
const qty = z.coerce.number().finite().positive().max(999999999).refine(threeDecimals,"Miktar en fazla üç ondalık basamak içerebilir");
const string = z.string().trim().min(1).max(200);
const money = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const lineSchema = z.object({ productId: id, quantity: qty, unitPrice: z.coerce.number().finite().min(0).max(999999999).refine(twoDecimals), taxRate: z.coerce.number().min(0).max(100).default(20) });
const docSchema = z.object({ sourceDocumentSha256:z.string().regex(/^[a-f0-9]{64}$/).optional(), sourceDocumentNumber:z.string().trim().min(1).max(80).optional(), expectedTotal:z.number().finite().positive().max(999999999).refine(twoDecimals).optional(), partyId: id, kind: z.enum(["sale", "purchase", "sale_return", "purchase_return"]), number: z.string().optional(), date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), time: z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/).optional(), requestKey: z.string().uuid(), shippingType: z.string().trim().max(80).optional(), packageCount:z.number().int().positive().max(999999).nullable().optional(), freightCompanyId:freightIdSchema, shippingCostPayer:z.unknown().optional(), shippingCostAmount:z.unknown().optional(),shippingCarrierName:z.unknown().optional(), lines: z.array(lineSchema).min(1).max(200) });
const salesEditSchema = docSchema.omit({requestKey:true}).extend({expectedRevision:z.coerce.number().int().nonnegative()});
const deleteInvoiceSchema = z.object({expectedRevision:z.coerce.number().int().nonnegative()});
const archivedSalesLineSchema=z.object({
  productName:z.string().trim().min(1).max(500),
  quantity:qty,
  unit:z.string().trim().min(1).max(50),
  unitPrice:z.coerce.number().finite().min(0).max(999999999).refine(twoDecimals),
  lineTotal:z.coerce.number().finite().min(0).max(999999999999).refine(twoDecimals),
  productId:id.nullable().optional()
});
const archivedSalesEditSchema=z.object({
  expectedRevision:z.coerce.number().int().nonnegative(),
  date:z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  amount:z.coerce.number().finite().min(0).max(999999999999).refine(twoDecimals),
  description:z.string().trim().max(800).default(""),
  lines:z.array(archivedSalesLineSchema).max(200)
});
const orderSchema = z.object({ partyId: id, kind: z.enum(["sale", "purchase"]), number: string, lines: z.array(lineSchema).min(1).max(200) });

type SafeHandler = (req: Request, res: Response) => Promise<unknown>;
function safe(fn: SafeHandler): RequestHandler {
  return (req,res) => { void Promise.resolve().then(() => fn(req,res)).catch((error: any) => {
    if (res.headersSent) return;
    const status = error instanceof ZodError ? 400 : error.code === "23505" ? 409 : error.code === "23503" ? 400 : error.status || 500;
    const message = error instanceof ZodError ? "Geçersiz alanlar: " + error.issues.map(i => i.path.join(".")).join(", ") : status === 500 ? "İşlem tamamlanamadı" : error.message;
    if (status === 500) console.error("Dukkan API:", error);
    res.status(status).json({ error: message });
  }); };
}
function deny(message: string): never { throw Object.assign(new Error(message), { status: 403 }); }
function accountant(res: Response) { if (!["owner","manager","accountant"].includes(res.locals.dukkanRole)) deny("Muhasebe yetkisi gerekiyor"); }
function manager(res: Response) { if (!["owner","manager"].includes(res.locals.dukkanRole)) deny("Mağaza yönetim yetkisi gerekiyor"); }
// Inventory reconciliation is allowed for store managers, accountants and platform admins.
// Cashiers/viewers still cannot edit or void stock history.
function stockEditor(res: Response) {
  if (!res.locals.dukkanAdmin && !["owner","manager","accountant"].includes(String(res.locals.dukkanRole)))
    deny("Stok hareketlerini düzenlemek için mağaza yönetim veya muhasebe yetkisi gerekiyor");
}
function store(req: Request) { return id.parse(req.params.storeId); }
function user(res: Response) { return Number(res.locals.dukkanUserId); }
async function transaction<T>(cb: (c: PoolClient) => Promise<T>): Promise<T> {
  const db = await ready(); const c = await db.connect();
  try { await c.query("BEGIN"); const result = await cb(c); await c.query("COMMIT"); return result; }
  catch (error) { await c.query("ROLLBACK"); throw error; } finally { c.release(); }
}
async function exists(c: PoolClient, table: "dukkan_parties" | "dukkan_products" | "dukkan_banks", sid: number, recordId: number) {
  const r = await c.query("SELECT id FROM " + table + " WHERE store_id=$1 AND id=$2" +
    (table === "dukkan_products" ? " AND deleted_at IS NULL AND archived_at IS NULL" : ""), [sid,recordId]);
  if (!r.rowCount) throw Object.assign(new Error("Kayıt bu mağazada bulunamadı"),{status:404});
}


export function registerDukkanRoutes(app: Express, sessionUserId: (req: Request) => number | undefined,mail?:DukkanMailService) {
  app.use("/api/dukkan", (req: Request, res: Response, next: NextFunction) => {
    void Promise.resolve().then(async () => {
      const uid = sessionUserId(req);
      if (!uid) return res.status(401).json({ error: "Giriş yapmanız gerekiyor" });
      const person = await storage.getUser(uid);
      if (!person || person.isActive !== 1 || person.mustChangePassword === 1)
        return res.status(403).json({ error: "Hesap etkin değil veya ilk şifre değişimi gerekiyor" });
      res.locals.dukkanUserId = uid;
      res.locals.dukkanAdmin = ["super_admin", "admin"].includes(person.role);
      next();
    }).catch(next);
  });

  app.get("/api/dukkan/stores", safe(async (_req,res) => {
    const db=await ready();
    const result=await db.query(
      "SELECT s.*,m.role FROM dukkan_stores s JOIN dukkan_members m ON m.store_id=s.id WHERE m.user_id=$1 ORDER BY s.id",
      [user(res)]
    );
    res.json(result.rows);
  }));
  app.post("/api/dukkan/stores", safe(async (req,res) => {
    if (!res.locals.dukkanAdmin) deny("Mağaza açmak için Çalışkan Admin yetkisi gerekir");
    const payload=z.object({name:string}).parse(req.body);
    const output=await transaction(async c => {
      const r=await c.query("INSERT INTO dukkan_stores(name,owner_user_id) VALUES($1,$2) RETURNING *",[payload.name,user(res)]);
      await c.query("INSERT INTO dukkan_members(store_id,user_id,role) VALUES($1,$2,'owner')",[r.rows[0].id,user(res)]);
      return r.rows[0];
    });
    res.status(201).json(output);
  }));

  app.use("/api/dukkan/stores/:storeId", (req: Request,res: Response,next: NextFunction) => {
    void Promise.resolve().then(async () => {
      const sid=store(req);
      const db=await ready();
      const r=await db.query("SELECT role FROM dukkan_members WHERE store_id=$1 AND user_id=$2",[sid,user(res)]);
      if (!r.rowCount) return res.status(403).json({error:"Bu mağazaya erişiminiz yok"});
      res.locals.dukkanStoreId=sid;
      res.locals.dukkanRole=r.rows[0].role as string;
      if (req.method!=="GET" && res.locals.dukkanRole==="viewer")
        return res.status(403).json({error:"Salt okunur kullanıcı işlem yapamaz"});
      next();
    }).catch(next);
  });

  registerDukkanLogistics(app,{ready,safe,store,manager});
  registerDukkanPttCargo(app,{ready,safe,store,manager,user,transaction});
  registerBalanceSync(app,{ready,safe,store,user,accountant,transaction});
  if(mail)registerDukkanMailRoutes(app,{ready,safe,store,user,accountant,manager,mail,balances:invoicePrintBalances});
  if(pool) registerDukkanImageRecovery(app,pool);

  app.post("/api/dukkan/stores/:storeId/members",safe(async(req,res)=>{
    if (!["owner","manager"].includes(res.locals.dukkanRole)) deny("Üye ekleme yetkiniz yok");
    const p=z.object({userId:id.optional(),username:z.string().trim().min(1).max(254).optional(),role:z.enum(["manager","accountant","cashier","viewer"])}).refine(v=>Boolean(v.userId||v.username),"Kullanıcı seçiniz").parse(req.body);
    const db=await ready();
    const existsUser=p.userId?await storage.getUser(p.userId):await storage.getUserByUsername(p.username||"");
    if(!existsUser || existsUser.isActive!==1) return res.status(404).json({error:"Aktif kullanıcı bulunamadı"});
    await db.query("INSERT INTO dukkan_members(store_id,user_id,role) VALUES($1,$2,$3) ON CONFLICT(store_id,user_id) DO UPDATE SET role=EXCLUDED.role WHERE dukkan_members.role<>'owner'",[store(req),existsUser.id,p.role]);
    res.status(201).json({ok:true});
  }));
  app.get("/api/dukkan/stores/:storeId/members",safe(async(req,res)=>{
    if (!["owner","manager"].includes(res.locals.dukkanRole)) deny("Üye listesi için yetkiniz yok");
    const db=await ready();const r=await db.query("SELECT m.user_id,u.username,m.role FROM dukkan_members m JOIN users u ON u.id=m.user_id WHERE m.store_id=$1 ORDER BY m.user_id",[store(req)]);res.json(r.rows);
  }));

  const listQueries: Record<string,string> = {
    parties:"SELECT p.*,EXISTS(SELECT 1 FROM dukkan_b2b_party_links l WHERE l.store_id=p.store_id AND l.party_id=p.id) AS is_b2b_customer,COALESCE(SUM(e.debit-e.credit),0) AS balance,MAX(e.created_at) AS last_transaction_at FROM dukkan_parties p LEFT JOIN dukkan_cari_entries e ON e.store_id=p.store_id AND e.party_id=p.id WHERE p.store_id=$1 GROUP BY p.id ORDER BY p.id DESC LIMIT 5000",
    products:"SELECT p.id,p.store_id,COALESCE(p.b2b_source_sku,p.sku) AS sku,COALESCE(p.b2b_source_barcode,p.barcode) AS barcode,"+
      "p.name,p.unit,p.stock,p.purchase_price,p.sale_price,p.campaign_price,p.brand,p.category,p.description,p.publish_b2b,"+
      "p.b2b_product_id,p.units_per_box,p.min_order_qty,p.allow_backorder,p.created_at,p.archived_at,p.deleted_at,"+
      "CASE WHEN cover.photo ~* '^https://' THEN cover.photo "+
      "WHEN cover.photo IS NOT NULL THEN '/api/dukkan/stores/'||p.store_id||'/products/'||p.id||'/image' "+
      "ELSE NULL END AS image_url,"+
      "NULL::text AS image_external_url,CASE WHEN cover.photo IS NULL THEN 0 ELSE 1 END AS image_count "+
      "FROM dukkan_products p LEFT JOIN b2b_products b ON b.id::text=p.b2b_product_id "+
      "LEFT JOIN LATERAL (SELECT COALESCE("+
      "(SELECT v FROM jsonb_array_elements_text(CASE WHEN jsonb_typeof(p.images)='array' THEN p.images ELSE '[]'::jsonb END) WITH ORDINALITY AS gallery(v,n) WHERE v ~* '^(data:image/(png|jpeg|webp);base64,[a-z0-9+/=]+$|https://[^[:space:]]+$|/uploads/[a-z0-9._-]+$)' ORDER BY n LIMIT 1),"+
      "CASE WHEN p.image_data ~* '^(data:image/(png|jpeg|webp);base64,|https://|/uploads/[a-z0-9._-]+$)' THEN p.image_data END,"+
      "(SELECT v FROM jsonb_array_elements_text(CASE WHEN jsonb_typeof(b.images)='array' THEN b.images ELSE '[]'::jsonb END) WITH ORDINALITY AS gallery(v,n) WHERE v ~* '^(data:image/(png|jpeg|webp);base64,[a-z0-9+/=]+$|https://[^[:space:]]+$|/uploads/[a-z0-9._-]+$)' ORDER BY n LIMIT 1),"+
      "CASE WHEN b.image_data ~* '^(data:image/(png|jpeg|webp);base64,|https://|/uploads/[a-z0-9._-]+$)' THEN b.image_data END"+
      ") AS photo) cover ON TRUE "+
      "WHERE p.store_id=$1 AND p.deleted_at IS NULL AND ($2::boolean OR p.archived_at IS NULL) ORDER BY p.id DESC LIMIT 5000",
    invoices:"SELECT i.*,p.name AS party_name FROM dukkan_invoices i JOIN dukkan_parties p ON p.id=i.party_id AND p.store_id=i.store_id WHERE i.store_id=$1 AND i.status='posted' ORDER BY i.id DESC LIMIT 500",
    orders:"SELECT o.*,p.name AS party_name FROM dukkan_orders o JOIN dukkan_parties p ON p.id=o.party_id AND p.store_id=o.store_id WHERE o.store_id=$1 ORDER BY o.id DESC LIMIT 500",
    "stock-movements":"SELECT m.*,p.name AS product_name FROM dukkan_stock_movements m JOIN dukkan_products p ON p.id=m.product_id AND p.store_id=m.store_id WHERE m.store_id=$1 ORDER BY m.id DESC LIMIT 500",
    banks:"SELECT b.*, COALESCE(SUM(m.amount),0) AS balance FROM dukkan_banks b LEFT JOIN dukkan_bank_movements m ON m.store_id=b.store_id AND m.bank_id=b.id WHERE b.store_id=$1 GROUP BY b.id ORDER BY b.id DESC",
    "bank-movements":"SELECT m.*,b.name AS bank_name FROM dukkan_bank_movements m JOIN dukkan_banks b ON b.id=m.bank_id AND b.store_id=m.store_id WHERE m.store_id=$1 ORDER BY m.id DESC LIMIT 500",
    instruments:"SELECT n.*,p.name AS party_name FROM dukkan_instruments n JOIN dukkan_parties p ON p.id=n.party_id AND p.store_id=n.store_id WHERE n.store_id=$1 ORDER BY n.due_date ASC LIMIT 500",
    payments:"SELECT t.*,p.name AS party_name FROM dukkan_payments t JOIN dukkan_parties p ON p.id=t.party_id AND p.store_id=t.store_id WHERE t.store_id=$1 ORDER BY t.id DESC LIMIT 500",
    "cari-movements":"SELECT e.*,p.name AS party_name FROM dukkan_cari_entries e JOIN dukkan_parties p ON p.id=e.party_id AND p.store_id=e.store_id WHERE e.store_id=$1 ORDER BY e.id DESC LIMIT 500"
  };
  app.get("/api/dukkan/stores/:storeId/data/:resource",safe(async(req,res)=>{
    const resource=req.params.resource;
    const query=listQueries[resource];
    if (!query) return res.status(404).json({error:"Bölüm bulunamadı"});
    const cashier=res.locals.dukkanRole==="cashier";
    if(cashier && ["banks","bank-movements","instruments","payments","cari-movements"].includes(resource))deny("Bu bölüm için muhasebe yetkisi gerekiyor");
    const db=await ready();
    if(resource==="invoices"){
      // Imported cari statements already posted their ledger movements. Expose
      // their invoice evidence as READ-ONLY archive documents; do not insert
      // into dukkan_invoices or repost stock, KDV or cari balances.
      const sid=store(req);
      const search=z.string().trim().max(160).optional().parse(req.query.search)||"";
      const invoiceType=z.enum(["sales","purchases"]).optional().parse(req.query.invoiceType);
      if(cashier&&invoiceType==="purchases")deny("Alış faturaları için muhasebe yetkisi gerekiyor");
      const normalize=(value:string)=>value.toLocaleLowerCase("tr-TR").normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/ı/g,"i");
      const tokens=normalize(search).split(/\s+/).filter(Boolean);
      // Fold Turkish characters before lower() (including both dotted and dotless I).
      const match=(fields:string)=>"AND NOT EXISTS (SELECT 1 FROM unnest($2::text[]) AS token(term) WHERE strpos(lower(translate("+fields+",'ÇĞİIÖŞÜçğıöşü','CGIIOSUcgiosu')),token.term)=0) ";
      const kindFilter=cashier||invoiceType==="sales"?"AND i.kind IN ('sale','sale_return') ":invoiceType==="purchases"?"AND i.kind IN ('purchase','purchase_return') ":"";
      const standardSql=query.replace("ORDER BY i.id DESC",kindFilter+(tokens.length?match("concat_ws(' ',i.invoice_no,i.source_document_no,p.name,CASE WHEN i.b2b_order_id IS NOT NULL THEN 'B2B' ELSE '' END)"):"")+"ORDER BY i.id DESC");
      const invoiceArgs=tokens.length?[sid,tokens]:[sid];
      const [standard,archived]=await Promise.all([
        db.query(standardSql,invoiceArgs),
        db.query(
          "SELECT ('archive-'||ie.id::text) AS id,ie.store_id,ie.party_id,"+
          "ie.document_no AS invoice_no,ie.kind,ie.document_date AS issued_at,ie.revision,"+
          "NULL::numeric AS subtotal,NULL::numeric AS tax_total,"+
          "(e.debit+e.credit) AS grand_total,'archived_import' AS status,"+
          "TRUE AS imported_archive,b.imported_at AS created_at,"+
          "b.source_filename AS source_filename,ie.source_page AS source_page,"+
          "p.name AS party_name "+
          "FROM dukkan_cari_import_entries ie "+
          "JOIN dukkan_cari_entries e ON e.id=ie.entry_id AND e.store_id=ie.store_id AND e.party_id=ie.party_id "+
          "JOIN dukkan_parties p ON p.id=ie.party_id AND p.store_id=ie.store_id "+
          "JOIN dukkan_cari_import_batches b ON b.id=ie.batch_id AND b.store_id=ie.store_id "+
          "WHERE ie.store_id=$1 AND ie.voided_at IS NULL AND ie.kind IN ('sale','purchase') "+
          (cashier||invoiceType==="sales"?"AND ie.kind='sale' ":invoiceType==="purchases"?"AND ie.kind='purchase' ":"")+
          (tokens.length?match("concat_ws(' ',ie.document_no,p.name,'Arşiv')"):"")+
          "AND NOT EXISTS(SELECT 1 FROM dukkan_invoices i "+
          "WHERE i.store_id=ie.store_id AND i.status=\'posted\' AND i.party_id=ie.party_id "+
          "AND i.kind=ie.kind AND i.invoice_no=ie.document_no) "+
          "ORDER BY ie.document_date DESC,ie.id DESC LIMIT 5000",
          invoiceArgs
        ),
      ]);
      const asDay=(value:unknown)=>value instanceof Date
        ?value.toISOString().slice(0,10):String(value||"").slice(0,10);
      const records=[...standard.rows,...archived.rows].sort((a,b)=>{
        const aDate=asDay(a.issued_at);
        const bDate=asDay(b.issued_at);
        return bDate.localeCompare(aDate)||String(b.id).localeCompare(String(a.id));
      }).slice(0,5000);
      res.setHeader("Cache-Control","private,no-store");
      return res.json(records);
    }
    if(resource==="products")syncMissingB2BWithoutBlocking(db,store(req));
    if(resource==="parties"&&res.locals.dukkanAdmin&&res.locals.dukkanRole!=="viewer")await syncB2BCustomersIfDue(db,store(req)).catch(error=>console.error("B2B customer refresh failed",error instanceof Error?error.message:"unknown"));
    res.setHeader("Cache-Control","private, no-store");
    const sql=cashier&&resource==="invoices"?query.replace("ORDER BY i.id DESC","AND i.kind IN (\'sale\',\'sale_return\') ORDER BY i.id DESC"):query;
    const values=resource==="products"?[store(req),!cashier&&req.query.includeArchived==="1"]:[store(req)];
    const r=await db.query(sql,values);
    const rows=cashier&&resource==="products"?r.rows.map(({purchase_price,...rest})=>rest):cashier&&resource==="parties"?r.rows.map(({balance,...rest})=>rest):r.rows;
    res.json(rows);
  }));
  // Small, read-only stock picker payload; avoids loading invoices, customer
  // balances, reports and B2B bulk-import locks during stock-page navigation.
  app.get("/api/dukkan/stores/:storeId/stock-products",safe(async(req,res)=>{
    const sid=store(req),db=await ready();
    const result=await db.query(
      "SELECT id,COALESCE(b2b_source_sku,sku) AS sku,"+
      "COALESCE(b2b_source_barcode,barcode) AS barcode,name,brand,unit,stock,created_at,"+
      "CASE WHEN image_data LIKE 'data:image/%' THEN "+
      "'/api/dukkan/stores/'||store_id||'/products/'||id||'/image' "+
      "ELSE image_data END AS image_url "+
      "FROM dukkan_products WHERE store_id=$1 AND archived_at IS NULL AND deleted_at IS NULL ORDER BY name,id LIMIT 10000",
      [sid],
    );
    res.setHeader("Cache-Control","private, no-store");
    res.json(result.rows);
  }));
  app.get("/api/dukkan/stores/:storeId/report/today",safe(async(req,res)=>{
    accountant(res);
    const sid=store(req),page=z.coerce.number().int().min(1).max(10000).default(1).parse(req.query.page);
    const db=await ready();
    await ensureTodaySchema(db);
    const result=await db.query(dukkanTodaySql,[sid,100,(page-1)*100]);
    res.setHeader("Cache-Control","private, no-store");
    res.json({entries:result.rows.map(({total_count,...row})=>row),total:Number(result.rows[0]?.total_count||0),page});
  }));
  app.get("/api/dukkan/stores/:storeId/report/today-pdf-data",safe(async(req,res)=>{
    accountant(res);
    const sid=store(req),db=await ready();
    await ensureTodaySchema(db);
    const rows=(await db.query(dukkanTodaySql,[sid,5000,0])).rows as Array<{id:string;kind:string;at:string;title:string;detail:string;amount:string|null;total_count:string}>;
    if(Number(rows[0]?.total_count||0)>rows.length)return res.status(413).json({error:"Bugünkü işlem sayısı tek PDF için çok fazla."});
    const ids=(prefix:string)=>rows.filter(r=>r.id.startsWith(prefix)).map(r=>r.id.slice(prefix.length));
    const invoiceIds=ids("invoice:"),paymentIds=ids("payment:");
    const [lines,invoices,payments,settings]=await Promise.all([
      db.query(dukkanTodayLinesSql,[sid,invoiceIds]),db.query(dukkanTodayInvoicesSql,[sid,invoiceIds]),db.query(dukkanTodayPaymentsSql,[sid,paymentIds]),
      db.query("SELECT s.name,t.settings FROM dukkan_stores s LEFT JOIN dukkan_invoice_form_templates t ON t.store_id=s.id AND t.kind='sale' WHERE s.id=$1",[sid])
    ]);
    const storeName=settings.rows[0]?.name||"Çalışkan Dükkan";
    const form=resolveInvoiceFormForStore("sale",settings.rows[0]?.settings,storeName);
    res.setHeader("Cache-Control","private, no-store");
    return res.json({storeName,generatedAt:new Date().toISOString(),
      company:{name:form.companyName||storeName,address:form.companyAddress||"",phone:form.companyPhone||"",email:form.companyEmail||""},
      entries:rows.map(({total_count,...r})=>({...r,
        invoice:r.id.startsWith("invoice:")?{...invoices.rows.find(i=>i.id===r.id.slice(8)),lines:lines.rows.filter(l=>l.invoice_id===r.id.slice(8))}:undefined,
        payment:r.id.startsWith("payment:")?payments.rows.find(p=>p.id===r.id.slice(8)):undefined}))});
  }));
  // Daily ledger report: local accounting day, full-day totals, paginated detail.
  app.get("/api/dukkan/stores/:storeId/report/daily-cari",safe(async(req,res)=>{
    if(res.locals.dukkanRole==="cashier")deny("Rapor yetkisi gerekiyor");
    const date=z.string().refine(isDailyReportDate,"Geçerli rapor tarihi seçin.").optional().parse(req.query.date);
    const page=z.coerce.number().int().min(1).max(100000).default(1).parse(req.query.page);
    const db=await ready();
    const result=await db.query(dukkanDailyCariSql,[store(req),date||null,100,(page-1)*100]);
    const row=result.rows[0];
    res.setHeader("Cache-Control","private, no-store");
    res.json({...row,total:Number(row.total),page,pageSize:100});
  }));
  // Period report: uncapped posted documents and non-duplicated archive evidence.
  app.get("/api/dukkan/stores/:storeId/report/period",safe(async(req,res)=>{
    if(res.locals.dukkanRole==="cashier")deny("Rapor yetkisi gerekiyor");
    const period=z.enum(["daily","weekly","monthly"]).parse(req.query.period||"monthly");
    const offset=z.coerce.number().int().min(0).max(1200).parse(req.query.offset||0);
    const sid=store(req),db=await ready();
    const unit=period==="daily"?"day":period==="weekly"?"week":"month";
    const result=await db.query(`
      WITH bounds AS (
        SELECT (date_trunc($2::text,timezone('Europe/Istanbul',now()))-$3::int*('1 '||$2)::interval)::date AS start_date
      ), span AS (
        SELECT start_date,(start_date+('1 '||$2)::interval)::date AS end_date FROM bounds
      ), docs AS (
        SELECT i.issued_at AS day,i.kind,i.grand_total AS amount,false AS archived
        FROM dukkan_invoices i,span s WHERE i.store_id=$1 AND i.status='posted'
          AND i.issued_at>=s.start_date AND i.issued_at<s.end_date
        UNION ALL
        SELECT ie.document_date,ie.kind,e.debit+e.credit,true
        FROM dukkan_cari_import_entries ie
        JOIN dukkan_cari_entries e ON e.id=ie.entry_id AND e.store_id=ie.store_id AND e.party_id=ie.party_id
        CROSS JOIN span s
        WHERE ie.store_id=$1 AND ie.voided_at IS NULL AND ie.kind IN ('sale','purchase')
          AND ie.document_date>=s.start_date AND ie.document_date<s.end_date
          AND NOT EXISTS(SELECT 1 FROM dukkan_invoices i WHERE i.store_id=ie.store_id AND i.status='posted'
            AND i.party_id=ie.party_id AND i.kind=ie.kind AND i.invoice_no=ie.document_no)
      ), days AS (
        SELECT generate_series(start_date,end_date-1,interval '1 day')::date AS day FROM span
      )
      SELECT to_char(days.day,'YYYY-MM-DD') AS day,
        COALESCE(SUM(amount) FILTER(WHERE kind='sale'),0) AS sales,
        COALESCE(SUM(amount) FILTER(WHERE kind='purchase'),0) AS purchases,
        COALESCE(SUM(amount) FILTER(WHERE kind='sale_return'),0) AS sale_returns,
        COALESCE(SUM(amount) FILTER(WHERE kind='purchase_return'),0) AS purchase_returns,
        COUNT(docs.kind)::int AS documents,COUNT(*) FILTER(WHERE archived)::int AS archived
      FROM days LEFT JOIN docs ON docs.day=days.day GROUP BY days.day ORDER BY days.day
    `,[sid,unit,offset]);
    res.setHeader("Cache-Control","private, no-store");
    res.json({period,offset,days:result.rows});
  }));
  app.get("/api/dukkan/stores/:storeId/report",safe(async(req,res)=>{
    if(res.locals.dukkanRole==="cashier")deny("Rapor yetkisi gerekiyor");
    const db=await ready();const sid=store(req);
    const [sales,purchases,stock,receivables,banks,overdue]=await Promise.all([
      db.query("SELECT COALESCE(SUM(CASE WHEN kind='sale' THEN grand_total WHEN kind='sale_return' THEN -grand_total ELSE 0 END),0) AS total FROM dukkan_invoices WHERE store_id=$1 AND status='posted'",[sid]),
      db.query("SELECT COALESCE(SUM(CASE WHEN kind='purchase' THEN grand_total WHEN kind='purchase_return' THEN -grand_total ELSE 0 END),0) AS total FROM dukkan_invoices WHERE store_id=$1 AND status='posted'",[sid]),
      db.query("SELECT COUNT(*)::int AS product_count,COALESCE(SUM(stock*purchase_price),0) AS stock_cost FROM dukkan_products WHERE store_id=$1 AND deleted_at IS NULL",[sid]),
      db.query("SELECT COALESCE(SUM(debit-credit),0) AS net_balance FROM dukkan_cari_entries WHERE store_id=$1",[sid]),
      db.query("SELECT COALESCE(SUM(amount),0) AS bank_balance FROM dukkan_bank_movements WHERE store_id=$1",[sid]),
      db.query("SELECT COUNT(*)::int AS count,COALESCE(SUM(amount),0) AS amount FROM dukkan_instruments WHERE store_id=$1 AND status='pending' AND due_date<CURRENT_DATE",[sid])
    ]);
    res.json({sales:sales.rows[0].total,purchases:purchases.rows[0].total,stock:stock.rows[0],netBalance:receivables.rows[0].net_balance,bankBalance:banks.rows[0].bank_balance,overdue:overdue.rows[0]});
  }));


  // Export the CURRENT signed ledger balances, not the historical Excel opening snapshot.
  // Like /report this stays scoped to a logged-in store member, never to the public B2B API.
  app.get("/api/dukkan/stores/:storeId/report/cari-excel",safe(async(req,res)=>{
    if(res.locals.dukkanRole==="cashier")deny("Cari Excel raporunu indirme yetkiniz yok");
    const kind=req.query.type;
    if(kind!=="debt"&&kind!=="credit")return res.status(400).json({error:"Rapor türü borçlu veya alacaklı olmalıdır"});
    const sid=store(req);
    const db=await ready();
    const result=await db.query(`
      SELECT p.source_cari_no,p.account_code,p.name,p.city,p.phone,p.type,p.tax_number,
             p.email,p.special_code,COALESCE(SUM(e.debit-e.credit),0) AS balance
        FROM dukkan_parties p
        LEFT JOIN dukkan_cari_entries e ON e.store_id=p.store_id AND e.party_id=p.id
       WHERE p.store_id=$1
       GROUP BY p.id
      HAVING COALESCE(SUM(e.debit-e.credit),0) ${kind==="debt"?">":"<"} 0
       ORDER BY ABS(COALESCE(SUM(e.debit-e.credit),0)) DESC,p.name ASC
    `,[sid]);
    const title=await db.query("SELECT name FROM dukkan_stores WHERE id=$1",[sid]);
    const bytes=buildCariExcel(kind,title.rows[0]?.name||"Çalışkan Dükkan",result.rows);
    const filename="caliskan-dukkan-"+(kind==="debt"?"borclu":"alacakli")+"-cariler-"+new Date().toISOString().slice(0,10)+".xlsx";
    res.setHeader("Content-Type","application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition",'attachment; filename="'+filename+'"');
    res.setHeader("Cache-Control","private, no-store");
    res.setHeader("X-Content-Type-Options","nosniff");
    return res.status(200).send(bytes);
  }));

  // Multi-page customer statement preview. PDF text coordinates are preserved:
  // no PDF screenshot/OCR guessing, no ledger writes during extraction.
  app.post("/api/dukkan/stores/:storeId/ai-documents/preview-cari-statement",safe(async(req,res)=>{
    accountant(res);
    const payload=z.object({
      filename:z.string().trim().min(1).max(180),
      mimeType:z.literal("application/pdf"),
      partyId:id.optional(),
      base64:z.string().min(20).max(11_000_000).regex(/^[a-zA-Z0-9+/]+={0,2}$/),
    }).parse(req.body);
    const sid=store(req);
    const db=await ready();
    const selected=payload.partyId?await db.query("SELECT id,name,source_cari_no,account_code FROM dukkan_parties WHERE store_id=$1 AND id=$2",[sid,payload.partyId]):null;
    if(payload.partyId&&!selected?.rows[0])return res.status(404).json({error:"Seçilen cari hesap bu mağazada bulunamadı."});
    const bytes=Buffer.from(payload.base64,"base64");
    if(bytes.length<64||bytes.length>8_000_000||bytes.subarray(0,5).toString()!=="%PDF-")
      return res.status(400).json({error:"Geçerli, en fazla 8 MB büyüklüğünde PDF yükleyin."});
    const pages=await extractPositionedPdfWords(bytes);
    const statement=parsePositionedCariStatement(pages);
    const summary=summarizeImportedStatement(statement);
    const matched=await db.query(
      "SELECT id,name,source_cari_no FROM dukkan_parties "+
      "WHERE store_id=$1 AND source_cari_no=$2",
      [sid,statement.party.sourceCariNo],
    );
    const existing=selected||matched;
    const identity=selected?selectedStatementIdentity(statement,selected.rows[0],matched.rows):null;
    const alreadyImported=existing.rows[0]?await db.query(
      "SELECT id,imported_at FROM dukkan_cari_import_batches "+
      "WHERE store_id=$1 AND source_sha256=$3 AND ($4::boolean OR party_id=$2)",
      [sid,existing.rows[0].id,documentSha256(bytes),Boolean(selected)],
    ): {rows:[]};
    const ledger=existing.rows[0]?await db.query(
      "SELECT COUNT(*)::integer AS count,COALESCE(SUM(debit-credit),0) AS balance, "+
      "MAX(CASE WHEN invoice_id IS NULL AND payment_id IS NULL AND "+
      "(description ILIKE 'Excel açılış bakiyesi%' OR description ILIKE 'Açılış bakiyesi%') "+
      "THEN 1 ELSE 0 END) AS opening "+
      "FROM dukkan_cari_entries WHERE store_id=$1 AND party_id=$2",
      [sid,existing.rows[0].id],
    ):null;
    const ledgerInfo=ledger?.rows[0];
    res.setHeader("Cache-Control","private,no-store");
    res.json({
      statement,summary,sha256:documentSha256(bytes),filename:payload.filename,
      existingParty:existing.rows[0]||null,
      identityMismatch:identity?.mismatch||false,
      identityConflict:identity?.conflicting||false,
      existingLedger:{
        count:Number(ledgerInfo?.count||0),
        balance:Number(ledgerInfo?.balance||0),
        canReplaceOpening:Number(ledgerInfo?.count||0)===1&&
          Number(ledgerInfo?.opening||0)===1,
      },
      duplicate:alreadyImported.rows.length>0,
    });
  }));
  app.post("/api/dukkan/stores/:storeId/ai-documents/import-cari-statement",safe(async(req,res)=>{
    accountant(res);
    const input=z.object({
      sha256:z.string().regex(/^[a-f0-9]{64}$/),
      filename:z.string().trim().min(1).max(180),
      partyId:z.number().int().positive().optional(),
      selectedParty:z.boolean().optional(),
      confirmIdentityMismatch:z.boolean().optional(),
      confirmExisting:z.boolean().optional(),
      replaceOpening:z.boolean().optional(),
      statement:importedStatementSchema,
      confirmed:z.literal(true),
    }).strict().parse(req.body);
    const sid=store(req);
    const saved=await transaction(async c=>postImportedStatement(c,{
      storeId:sid,actor:user(res),sha256:input.sha256,filename:input.filename,
      partyId:input.partyId,statement:input.statement,
      selectedParty:input.selectedParty,confirmIdentityMismatch:input.confirmIdentityMismatch,
      confirmExisting:input.confirmExisting,replaceOpening:input.replaceOpening,
    }));
    res.setHeader("Cache-Control","no-store");
    res.status(201).json(saved);
  }));

  const excelDocumentPayload=z.object({
    resolutions:z.record(z.string().regex(/^(skip|party:[1-9][0-9]{0,17})$/)).optional().default({}),
    filename:z.string().trim().min(1).max(180).regex(/\.xlsx$/i),
    mimeType:z.string().trim().max(160).optional(),
    base64:z.string().min(20).max(11_000_000).regex(/^[a-zA-Z0-9+/]+={0,2}$/),
  });
  function excelDocumentBytes(base64:string){
    const bytes=Buffer.from(base64,"base64");
    if(bytes.length<64||bytes.length>8_000_000||!isXlsx(bytes))
      throw Object.assign(new Error("En fazla 8 MB boyutunda geçerli bir .xlsx dosyası yükleyin."),{status:400});
    return bytes;
  }
  // Never modify financial records during preview.
  app.post("/api/dukkan/stores/:storeId/ai-documents/preview-cari-excel",safe(async(req,res)=>{
    accountant(res);
    const input=excelDocumentPayload.parse(req.body);
    const db=await ready();
    await ensureCariExcelSchema(db);
    const result=await previewCariExcel(db,store(req),excelDocumentBytes(input.base64),input.resolutions);
    res.setHeader("Cache-Control","private,no-store");
    res.json(result);
  }));
  app.post("/api/dukkan/stores/:storeId/ai-documents/import-cari-excel",safe(async(req,res)=>{
    accountant(res);
    const input=excelDocumentPayload.extend({
      sha256:z.string().regex(/^[a-f0-9]{64}$/),
      stateFingerprint:z.string().regex(/^[a-f0-9]{64}$/),
      confirmed:z.literal(true),
    }).parse(req.body);
    const db=await ready();
    await ensureCariExcelSchema(db);
    const saved=await importCariExcel(db,store(req),user(res),input.filename,
      excelDocumentBytes(input.base64),input.sha256,input.resolutions,input.stateFingerprint);
    res.setHeader("Cache-Control","private,no-store");
    res.status(201).json(saved);
  }));
  // Combined report uses the same signed ledger as the separate Excel exports.
  app.get("/api/dukkan/stores/:storeId/report/cari-pdf-data",safe(async(req,res)=>{
    accountant(res);
    const db=await ready(),sid=store(req);
    const result=await db.query(`
      SELECT p.source_cari_no,p.account_code,p.name,p.city,p.phone,p.type,p.tax_number,
             p.email,p.special_code,COALESCE(SUM(e.debit-e.credit),0)::text AS balance
        FROM dukkan_parties p
        LEFT JOIN dukkan_cari_entries e ON e.store_id=p.store_id AND e.party_id=p.id
       WHERE p.store_id=$1
       GROUP BY p.id
      HAVING COALESCE(SUM(e.debit-e.credit),0) <> 0
       ORDER BY ABS(COALESCE(SUM(e.debit-e.credit),0)) DESC,p.name ASC
    `,[sid]);
    const settings=await db.query("SELECT s.name,t.settings FROM dukkan_stores s LEFT JOIN dukkan_invoice_form_templates t ON t.store_id=s.id AND t.kind='sale' WHERE s.id=$1",[sid]);
    const storeName=settings.rows[0]?.name||"Çalışkan Dükkan";
    const form=resolveInvoiceFormForStore("sale",settings.rows[0]?.settings,storeName);
    res.setHeader("Cache-Control","private, no-store");
    res.json({storeName,generatedAt:new Date().toISOString(),company:{companyName:form.companyName,companyAddress:form.companyAddress,companyPhone:form.companyPhone,companyEmail:form.companyEmail},rows:result.rows});
  }));
  // Financial documents are interpreted by AI only after an authenticated member uploads them.
  // This route NEVER posts a ledger entry. All extracted fields require explicit review.
  app.post("/api/dukkan/stores/:storeId/ai-documents/extract", safe(async(req,res)=>{
    const payload=z.object({
      section:z.enum(["products","stock","instruments","parties","sales","purchases"]),
      filename:z.string().trim().min(1).max(180),
      mimeType:z.enum(["application/pdf","image/png","image/jpeg","image/webp","application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"]),
      base64:z.string().min(20).max(11_000_000).regex(/^[a-zA-Z0-9+/]+={0,2}$/)
    }).parse(req.body);
    const role=String(res.locals.dukkanRole||"");
    if (["products","stock"].includes(payload.section)) manager(res);
    else if (["instruments","purchases"].includes(payload.section)) accountant(res);
    if (role==="viewer") deny("Belge içe aktarma yetkiniz yok");
    const bytes=Buffer.from(payload.base64,"base64");
    if (bytes.byteLength>8_000_000 || bytes.byteLength<64)throw Object.assign(new Error("Belge 8 MB sınırını aşıyor veya boş"),{status:413});
    const magic=bytes.subarray(0,12);
    const isPdf=magic.subarray(0,5).toString()==="%PDF-";
    const isPng=magic.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]));
    const isJpeg=magic[0]===255&&magic[1]===216&&magic[2]===255;
    const isWebp=magic.subarray(0,4).toString()==="RIFF"&&magic.subarray(8,12).toString()==="WEBP";
    const isExcel=isXlsx(bytes)&&/\.xlsx$/i.test(payload.filename);
    if (!({ "application/pdf":isPdf,"image/png":isPng,"image/jpeg":isJpeg,"image/webp":isWebp,"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet":isExcel } as Record<string,boolean>)[payload.mimeType])
      throw Object.assign(new Error("Dosyanın gerçek biçimi ile uzantısı uyuşmuyor"),{status:400});
    if (!process.env.OPENAI_API_KEY)throw Object.assign(new Error("AI belge analizi sunucuda henüz yapılandırılmamış"),{status:503});
    const sid=store(req),db=await ready();
    const [parties,products]=await Promise.all([
      db.query("SELECT id,name,tax_number FROM dukkan_parties WHERE store_id=$1 LIMIT 500",[sid]),
      db.query("SELECT id,name,COALESCE(b2b_source_sku,sku) AS sku,COALESCE(b2b_source_barcode,barcode) AS barcode FROM dukkan_products WHERE store_id=$1 AND deleted_at IS NULL AND archived_at IS NULL",[sid])
    ]);
    const prompt=[
      "Sen bir Türkçe ticari belge veri ayıklama sistemisin. Kullanıcının yüklediği belgeyi incele.",
      "Belge türü: "+payload.section+". Kesinlikle olmayan bir bilgiyi uydurma. Okunamayanları boş bırak.",
      "Yalnız geçerli JSON döndür; markdown veya açıklama ekleme.",
      'Şema: {"fields":{"name":"","sku":"","barcode":"","unit":"","purchasePrice":"","salePrice":"","partyName":"","partyTaxNumber":"","sourceCariNo":"","accountCode":"","city":"","district":"","address":"","taxNumber":"","taxOffice":"","phone":"","phoneSecondary":"","mobileNumber":"","faxNumber":"","email":"","contactPrimary":"","contactSecondary":"","specialCode":"","specialCode2":"","specialCode3":"","accountKind":"","notes":"","date":"","kind":"","delta":"","direction":"","number":"","amount":"","dueDate":"","note":""},"lines":[{"productName":"","sku":"","barcode":"","quantity":"","unitPrice":"","taxRate":""}],"products":[{"name":"","sku":"","barcode":"","unit":"","purchasePrice":"","salePrice":""}],"warnings":["..."]}.',
      "Cari belgelerinde cari adı, cari kodu, hesap kodu, adres, il, ilçe, vergi, iletişim, ilgili kişi ve özel kod gibi bulunan bütün alanları fields içine çıkar. Cari no ile vergi no birbirine karıştırılmamalı; belge yoksa boş bırak.",
      "Tarihler YYYY-MM-DD, sayılar noktalı ondalık formatta yazılmalı. Yüzde KDV yalnız oran olarak verilmeli.",
      "Çek veya senet için kind cheque veya promissory, direction received veya issued.",
      "Satış ve alışta kind sale veya purchase. Fatura satırlarını lines içine yaz. fields.number belge/fiş numarası, fields.date belge tarihi, fields.amount KDV dahil nihai belge toplamı olmalı. Satış belgesinde vergi oranı okunamıyorsa boş bırak, 20 veya 0 varsayma. Birim fiyat KDV hariç olmalı; KDV dahil fiyat varsa yalnız açıkça belirtilen oranla dönüştür. Belgedeki her ürün satırını çıkar.",
      "Ürün listesi ürünleri products içine, ürün kartı tekse fields içine ekle.",
      "Stok hareketi delta pozitif giriş, negatif çıkış; tahmini miktar üretme.",
      "Ürün ve cari kayıtlarını numara/isim benzerliğine göre tahmin ederek kimlik atama; yalnızca belgedeki bilgileri çıkar."
    ].join("\n");
    const isExcelDocument=payload.mimeType==="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
    const spreadsheetRows=isExcelDocument?parseXlsxRows(bytes):null;
    const spreadsheetContent=spreadsheetRows
      ? "Excel dosyası ilk "+Math.min(80,spreadsheetRows.length)+" satır:\n"+
        spreadsheetRows.slice(0,80).map((cells,i)=>String(i+1)+": "+cells.map(value=>String(value||"").slice(0,120)).join(" | ")).join("\n")
      : "";
    const media=payload.mimeType==="application/pdf"
      ?{type:"input_file",filename:payload.filename,file_data:"data:application/pdf;base64,"+payload.base64}
      :{type:"input_image",image_url:"data:"+payload.mimeType+";base64,"+payload.base64,detail:"high"};
    const controller=new AbortController();
    const timeout=setTimeout(()=>controller.abort(),60000);
    let result:any;
    try{
      const response=await fetch("https://api.openai.com/v1/responses",{
        method:"POST",signal:controller.signal,
        headers:{"Authorization":"Bearer "+process.env.OPENAI_API_KEY,"Content-Type":"application/json"},
        body:JSON.stringify({model:process.env.DUKKAN_DOC_AI_MODEL||"gpt-4.1-mini",max_output_tokens:payload.section==="sales"?12000:2500,
          input:[{role:"user",content:isExcelDocument?[{type:"input_text",text:prompt+"\\n"+spreadsheetContent}]:[{type:"input_text",text:prompt},media]}]})
      });
      if(!response.ok)throw Object.assign(new Error("Belge analiz hizmetine erişilemiyor"),{status:502});
      result=await response.json();
    }catch(error){if((error as Error).name==="AbortError")throw Object.assign(new Error("Belge analizi zaman aşımına uğradı"),{status:504});throw error;}
    finally{clearTimeout(timeout);}
    if(result.status==="incomplete")throw Object.assign(new Error("Belge analizi tamamlanamadı. Eksik satırlar kaydedilmedi."),{status:422});
    const output=(result.output||[]).flatMap((o:any)=>o.content||[]).filter((c:any)=>c.type==="output_text").map((c:any)=>c.text).join("\n");
    const match=output.match(/\{[\s\S]*\}/);
    if(!match)throw Object.assign(new Error("Belge okunamadı. Daha net bir belge yükleyin."),{status:422});
    let extracted:any;
    try{extracted=JSON.parse(match[0]);}catch{throw Object.assign(new Error("Belge alanları doğrulanamadı"),{status:422});}
    const clean=(v:any)=>String(v??"").trim().slice(0,220);
    const fields:Record<string,string>={};
    for(const key of ["name","sku","barcode","unit","purchasePrice","salePrice","partyName","partyTaxNumber","sourceCariNo","accountCode","city","district","address","taxNumber","taxOffice","phone","phoneSecondary","mobileNumber","faxNumber","email","contactPrimary","contactSecondary","specialCode","specialCode2","specialCode3","accountKind","notes","date","kind","delta","direction","number","amount","dueDate","note"]){
      fields[key]=key==="notes"?String(extracted.fields?.[key]||"").trim().slice(0,6000):key==="address"?String(extracted.fields?.[key]||"").trim().slice(0,1000):clean(extracted.fields?.[key]);
    }
    const warnings:string[]=Array.isArray(extracted.warnings)?extracted.warnings.slice(0,10).map(clean):[];
    const norm=(v:any)=>String(v||"").trim().toLocaleLowerCase("tr-TR");
    const party=parties.rows.filter((p:any)=>fields.partyTaxNumber?norm(p.tax_number)===norm(fields.partyTaxNumber):fields.partyName&&norm(p.name)===norm(fields.partyName));
    if(party.length===1)fields.partyId=String(party[0].id);
    else if(["sales","purchases","instruments"].includes(payload.section))warnings.push("Cari hesap eşleşmedi veya birden fazla eşleşme var; kullanıcı seçmeli.");
    const resolveProduct=(item:any)=>{
      const match=products.rows.filter((p:any)=>(item.barcode&&norm(p.barcode)===norm(item.barcode))||
        (item.sku&&norm(p.sku)===norm(item.sku))||(!item.barcode&&!item.sku&&item.productName&&norm(p.name)===norm(item.productName)));
      if(match.length!==1)warnings.push("Ürün eşleşmesi kontrol edilmeli: "+clean(item.productName||item.sku));
      return match.length===1?String(match[0].id):"";
    };
    if(payload.section==="stock")fields.productId=resolveProduct({productName:fields.name,sku:fields.sku,barcode:fields.barcode});
    const lines=(Array.isArray(extracted.lines)?extracted.lines:[]).slice(0,200).map((v:any)=>({
      productId:resolveProduct(v),productName:clean(v.productName),sku:clean(v.sku),
      quantity:clean(v.quantity),unitPrice:clean(v.unitPrice),taxRate:payload.section==="sales"?clean(v.taxRate):clean(v.taxRate||"20")
    }));
    const productRows=(Array.isArray(extracted.products)?extracted.products:[]).slice(0,100).map((v:any)=>({
      name:clean(v.name),sku:clean(v.sku),barcode:clean(v.barcode),unit:clean(v.unit||"adet"),
      purchasePrice:clean(v.purchasePrice||"0"),salePrice:clean(v.salePrice||"0")
    }));
    res.setHeader("Cache-Control","no-store");
    res.json({section:payload.section,fields,lines,products:productRows,warnings,...(payload.section==="sales"?{sourceDocumentSha256:documentSha256(bytes)}:{})});
  }));

  // Bulk product approval is atomic: a duplicate SKU/barcode rolls back every row.
  app.post("/api/dukkan/stores/:storeId/ai-documents/import-products",safe(async(req,res)=>{
    manager(res);
    const row=z.object({name:string,sku:string,barcode:z.string().trim().max(64).optional(),
      unit:z.string().trim().min(1).max(20).default("adet"),
      purchasePrice:z.coerce.number().finite().min(0).refine(twoDecimals),
      salePrice:z.coerce.number().finite().min(0).refine(twoDecimals)});
    const payload=z.object({products:z.array(row).min(1).max(100)}).parse(req.body);
    const sid=store(req);
    const imported=await transaction(async c=>{
      const records=[];
      for(const p of payload.products){
        const result=await c.query("INSERT INTO dukkan_products(store_id,name,sku,barcode,unit,purchase_price,sale_price) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING *",[
          sid,p.name,p.sku,p.barcode||null,p.unit,money(p.purchasePrice),money(p.salePrice)
        ]);
        const linked=await syncDukkanToB2B(c,result.rows[0]);
        records.push({id:linked.id,sku:linked.sku,b2b_product_id:linked.b2b_product_id});
      }
      return records;
    });
    notifyMetaCatalogChange();
    res.status(201).json({created:imported.length,records:imported});
  }));

  const cariProfileSchema=z.object({
    name:string,
    type:z.enum(["customer","supplier","both"]),
    sourceCariNo:z.string().trim().max(80).optional(),
    taxNumber:z.string().trim().max(30).optional(),
    phone:z.string().trim().max(40).optional(),
    email:dukkanEmailField,
    accountCode:z.string().trim().max(80).optional(),
    city:z.string().trim().max(120).optional(),
    specialCode:z.string().trim().max(200).optional(),
    accountKind:z.enum(["buyer","seller","both",""]).optional(),
    contactPrimary:z.string().trim().max(180).optional(),
    contactSecondary:z.string().trim().max(180).optional(),
    phoneSecondary:z.string().trim().max(50).optional(),
    faxNumber:z.string().trim().max(50).optional(),
    mobileNumber:z.string().trim().max(50).optional(),
    address:z.string().trim().max(1000).optional(),
    district:z.string().trim().max(120).optional(),
    shippingCity:z.string().trim().max(120).optional(),
    shippingDistrict:z.string().trim().max(120).optional(),
    shippingAddress:z.string().trim().max(1000).optional(),
    taxOffice:z.string().trim().max(160).optional(),
    specialCode2:z.string().trim().max(200).optional(),
    specialCode3:z.string().trim().max(200).optional(),
    notes:z.string().trim().max(8000).optional()
  });
  const cariValues=(p:z.infer<typeof cariProfileSchema>)=>[
    p.name,p.type,p.sourceCariNo||null,p.accountCode||null,p.city||null,
    p.taxNumber||null,p.phone||null,p.email||null,p.specialCode||null,
    p.accountKind||null,p.contactPrimary||null,p.contactSecondary||null,
    p.phoneSecondary||null,p.faxNumber||null,p.mobileNumber||null,
    p.address||null,p.district||null,p.taxOffice||null,
    p.specialCode2||null,p.specialCode3||null,p.notes||null,
    p.shippingCity??null,p.shippingDistrict??null,p.shippingAddress??null
  ];
  app.post("/api/dukkan/stores/:storeId/parties",safe(async(req,res)=>{
    accountant(res);
    const p=cariProfileSchema.parse(req.body);
    const db=await ready();
    try{
      const r=await db.query(
        "INSERT INTO dukkan_parties(store_id,name,type,source_cari_no,account_code,city,tax_number,phone,email,special_code,account_kind,contact_primary,contact_secondary,phone_secondary,fax_number,mobile_number,address,district,tax_office,special_code_2,special_code_3,notes,shipping_city,shipping_district,shipping_address) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25) RETURNING *",
        [store(req),...cariValues(p)]
      );
      res.status(201).json(r.rows[0]);
    }catch(error){
      if((error as {code?:string}).code==="23505")return res.status(409).json({error:"Bu cari numarası veya otomatik hesap kodu zaten mevcut."});
      throw error;
    }
  }));
  // Deep-linkable cari detail; the store scope prevents cross-store access.
  app.get("/api/dukkan/stores/:storeId/parties/:partyId",safe(async(req,res)=>{
    accountant(res);
    const sid=store(req),partyId=id.parse(req.params.partyId),db=await ready();
    if(res.locals.dukkanAdmin&&res.locals.dukkanRole!=="viewer")await syncB2BCustomersIfDue(db,sid).catch(error=>console.error("B2B customer refresh failed",error instanceof Error?error.message:"unknown"));
    const party=await db.query(
      "SELECT p.*,EXISTS(SELECT 1 FROM dukkan_b2b_party_links l WHERE l.store_id=p.store_id AND l.party_id=p.id) AS is_b2b_customer,COALESCE(SUM(e.debit-e.credit),0) AS balance,MAX(e.created_at) AS last_transaction_at "+
      "FROM dukkan_parties p LEFT JOIN dukkan_cari_entries e ON e.store_id=p.store_id AND e.party_id=p.id "+
      "WHERE p.store_id=$1 AND p.id=$2 GROUP BY p.id",
      [sid,partyId]
    );
    if(!party.rowCount)return res.status(404).json({error:"Cari hesap bulunamadı veya bu mağazaya ait değil."});
    const movements=await db.query(
      "SELECT "+CARI_MOVEMENT_FIELDS+","+
      "CASE WHEN i.id IS NOT NULL THEN i.id::text WHEN a.kind IN ('sale','purchase') AND a.voided_at IS NULL THEN 'archive-'||a.id::text END AS invoice_ref,"+
      "COALESCE(i.kind,a.kind) AS invoice_kind,COALESCE(i.invoice_no,a.document_no) AS invoice_no,i.issued_at::text AS invoice_date "+
      "FROM dukkan_cari_entries e "+CARI_MOVEMENT_JOINS+
      "LEFT JOIN dukkan_invoices i ON i.id=e.invoice_id AND i.store_id=e.store_id AND i.party_id=e.party_id AND i.status='posted' "+
      "WHERE e.store_id=$1 AND e.party_id=$2 ORDER BY COALESCE(a.document_date,i.issued_at,p.paid_on,o.opened_on,e.corrected_document_date,e.created_at::date) DESC,e.id DESC LIMIT 20",
      [sid,partyId]
    );
    res.setHeader("Cache-Control","private, no-store");
    res.json({...party.rows[0],recent_movements:movements.rows.map(row=>({...movementPreview(row),document_date:row.invoice_date||row.document_date,invoice_ref:row.invoice_ref,invoice_kind:row.invoice_kind,invoice_no:row.invoice_no}))});
  }));
  app.patch("/api/dukkan/stores/:storeId/parties/:partyId/movements/:entryId",safe(async(req,res)=>{
    accountant(res);
    const sid=store(req),partyId=id.parse(req.params.partyId),entryId=id.parse(req.params.entryId),change=movementEditSchema.parse(req.body);
    const result=await transaction(c=>editCariMovement(c,sid,partyId,entryId,user(res),change));
    res.setHeader("Cache-Control","private,no-store");res.json(result);
  }));
  app.delete("/api/dukkan/stores/:storeId/parties/:partyId/movements/:entryId",safe(async(req,res)=>{
    accountant(res);
    const sid=store(req),partyId=id.parse(req.params.partyId),entryId=id.parse(req.params.entryId),input=movementDeleteSchema.parse(req.body);
    const result=await transaction(c=>deleteCariMovement(c,sid,partyId,entryId,user(res),input));
    res.setHeader("Cache-Control","private,no-store");res.json(result);
  }));
  app.patch("/api/dukkan/stores/:storeId/parties/:partyId",safe(async(req,res)=>{
    accountant(res);
    const sid=store(req),partyId=id.parse(req.params.partyId),p=cariProfileSchema.parse(req.body);
    try{
      const db=await ready();
      const r=await db.query(
        "UPDATE dukkan_parties SET name=$3,type=$4,source_cari_no=$5,account_code=$6,city=$7,tax_number=$8,phone=$9,email=$10,special_code=$11,account_kind=$12,contact_primary=$13,contact_secondary=$14,phone_secondary=$15,fax_number=$16,mobile_number=$17,address=$18,district=$19,tax_office=$20,special_code_2=$21,special_code_3=$22,notes=$23,shipping_city=CASE WHEN $24::text IS NULL THEN shipping_city ELSE NULLIF($24,'') END,shipping_district=CASE WHEN $25::text IS NULL THEN shipping_district ELSE NULLIF($25,'') END,shipping_address=CASE WHEN $26::text IS NULL THEN shipping_address ELSE NULLIF($26,'') END WHERE store_id=$1 AND id=$2 RETURNING *",
        [sid,partyId,...cariValues(p)]
      );
      if(!r.rowCount)return res.status(404).json({error:"Cari hesap bu mağazada bulunamadı."});
      res.setHeader("Cache-Control","private, no-store");
      res.json(r.rows[0]);
    }catch(error){
      if((error as {code?:string}).code==="23505")return res.status(409).json({error:"Bu cari numarası veya otomatik hesap kodu zaten mevcut."});
      throw error;
    }
  }));

  // A complete, paginated chronological ledger. Both formats contain every financial
  // entry; the detailed variant adds original invoice lines and product quantities.
  app.get("/api/dukkan/stores/:storeId/parties/:partyId/statement",safe(async(req,res)=>{
    accountant(res);
    const sid=store(req),partyId=id.parse(req.params.partyId);
    const mode=z.enum(["standard","detailed"]).parse(req.query.mode||"standard");
    // Mobile may request newest-first history; preserve chronological web/PDF default.
    const sort=z.enum(["chronological","latest"]).parse(req.query.sort||"chronological");
    const direction=sort==="latest"?"DESC":"ASC";
    const offset=z.coerce.number().int().min(0).max(10000000).parse(req.query.offset||0);
    const batchSize=250;
    const db=await ready();
    const found=await db.query(
      "SELECT id,name,source_cari_no,account_code,type,phone,city,address,tax_number "+
      "FROM dukkan_parties WHERE store_id=$1 AND id=$2",[sid,partyId]
    );
    if(!found.rows.length)return res.status(404).json({error:"Bu mağazada cari hesap bulunamadı."});
    const shop=await db.query("SELECT name FROM dukkan_stores WHERE id=$1",[sid]);
    const result=await db.query(
      "SELECT x.*,SUM(x.debit-x.credit) OVER (ORDER BY x.document_date,x.created_at,x.id "+
      "ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW) AS running_balance "+
      "FROM ("+
      "SELECT e.id,e.created_at,e.description,e.debit,e.credit,e.invoice_id,e.payment_id,"+
      "COALESCE(legacy.document_date,i.issued_at,p.paid_on,o.opened_on,e.corrected_document_date,e.created_at::date) AS document_date,"+
      "i.invoice_no,COALESCE(i.kind,CASE WHEN legacy.kind IN ('sale','purchase') THEN legacy.kind END) AS invoice_kind,"+
      "COALESCE(p.direction,CASE WHEN legacy.kind='collection' THEN 'collection' "+
      "WHEN legacy.kind='payment' THEN 'payment' END) AS payment_direction,"+
      "p.method AS payment_method,COALESCE(p.document_no,legacy.document_no) AS document_no,"+
      "legacy.kind AS archived_kind,legacy.due_date,legacy.source_balance,legacy.id AS import_entry_id "+
      "FROM dukkan_cari_entries e "+
      "LEFT JOIN dukkan_invoices i ON i.id=e.invoice_id AND i.store_id=e.store_id AND i.party_id=e.party_id "+
      "LEFT JOIN dukkan_payments p ON p.id=e.payment_id AND p.store_id=e.store_id AND p.party_id=e.party_id "+
      "LEFT JOIN dukkan_cari_openings o ON o.store_id=e.store_id AND o.party_id=e.party_id AND o.entry_id=e.id "+
      "LEFT JOIN dukkan_cari_import_entries legacy ON legacy.entry_id=e.id AND legacy.store_id=e.store_id AND legacy.party_id=e.party_id "+
      "WHERE e.store_id=$1 AND e.party_id=$2"+
      ") x ORDER BY x.document_date "+direction+",x.created_at "+direction+",x.id "+direction+
      " LIMIT $3 OFFSET $4",[sid,partyId,batchSize,offset]
    );
    const records=result.rows;
    const invoiceIds=mode==="detailed"?[...new Set(records.map(row=>row.invoice_id).filter(Boolean))]:[];
    let lines:Record<string,unknown[]>={};
    if(invoiceIds.length){
      const details=await db.query(
        "SELECT l.invoice_id,l.quantity,l.unit_price,l.tax_rate,l.line_total,"+
        "prod.name AS product_name,prod.sku,prod.unit "+
        "FROM dukkan_invoice_lines l "+
        "JOIN dukkan_invoices inv ON inv.id=l.invoice_id AND inv.store_id=$1 AND inv.party_id=$2 "+
        "JOIN dukkan_products prod ON prod.id=l.product_id AND prod.store_id=$1 "+
        "WHERE l.invoice_id=ANY($3::bigint[]) ORDER BY l.invoice_id,l.id",
        [sid,partyId,invoiceIds]
      );
      for(const row of details.rows)(lines[String(row.invoice_id)]??=[]).push(row);
    }
    const importedIds=mode==="detailed"?records.filter(row=>row.import_entry_id)
      .map(row=>row.import_entry_id):[];
    const importedLines:Record<string,unknown[]>={};
    if(importedIds.length){
      const imported=await db.query(
        "SELECT ie.entry_id,line.product_name,line.quantity,line.unit,line.unit_price,"+
        "line.discounted_unit_price,line.line_total,NULL::text AS sku,NULL::numeric AS tax_rate "+
        "FROM dukkan_cari_import_lines line "+
        "JOIN dukkan_cari_import_entries ie ON ie.id=line.import_entry_id "+
        "WHERE ie.store_id=$1 AND ie.party_id=$2 AND ie.entry_id=ANY($3::bigint[]) "+
        "ORDER BY ie.entry_id,line.line_position",
        [sid,partyId,importedIds],
      );
      for(const row of imported.rows)(importedLines[String(row.entry_id)]??=[]).push(row);
    }
    const letterhead=await db.query("SELECT settings FROM dukkan_invoice_form_templates WHERE store_id=$1 AND kind='sale'",[sid]);
    const company=resolveInvoiceFormForStore("sale",letterhead.rows[0]?.settings,shop.rows[0]?.name||"Çalışkan Dükkan");
    res.setHeader("Cache-Control","private,no-store");
    res.json({
      letterhead:{companyName:company.companyName,companyAddress:company.companyAddress,companyPhone:company.companyPhone,companyEmail:company.companyEmail,showCompanyDetails:company.showCompanyDetails},
      party:found.rows[0],storeName:shop.rows[0]?.name||"Çalışkan Dükkan",mode,sort,offset,
      nextOffset:records.length===batchSize?offset+batchSize:null,
      entries:records.map(row=>({
        ...row,invoice_lines:mode==="detailed"?
          (row.import_entry_id?importedLines[String(row.id)]||[]:lines[String(row.invoice_id)]||[]):undefined
      }))
    });
  }));

  // Incoming collection decreases the party debit balance; an outgoing payment
  // increases it. Cash or real bank movement is posted in the same transaction.
  app.post("/api/dukkan/stores/:storeId/parties/:partyId/payments",safe(async(req,res)=>{
    accountant(res);
    const sid=store(req),partyId=id.parse(req.params.partyId);
    const data=z.object({
      direction:z.enum(["collection","payment"]),amount,
      method:z.enum(["cash","bank","card","other"]),bankId:id.optional(),
      date:z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      documentNo:z.string().trim().max(80).optional(),
      note:z.string().trim().max(500).optional(),
      requestKey:z.string().uuid(),
    }).parse(req.body);
    if(data.method==="bank"&&!data.bankId)
      return res.status(400).json({error:"Havale / EFT için banka seçmelisiniz."});
    const output=await transaction(async c=>{
      const locked=await c.query("SELECT id FROM dukkan_parties WHERE store_id=$1 AND id=$2 FOR UPDATE",[sid,partyId]);
      if(!locked.rowCount)throw Object.assign(new Error("Cari hesap bulunamadı."),{status:404});
      if(data.method==="bank")await exists(c,"dukkan_banks",sid,data.bankId!);
      const previous=await c.query("SELECT id FROM dukkan_payments WHERE store_id=$1 AND request_key=$2",[sid,data.requestKey]);
      if(previous.rowCount)return {id:previous.rows[0].id,replayed:true};
      const pay=await c.query(
        "INSERT INTO dukkan_payments(store_id,party_id,direction,method,bank_id,amount,note,created_by,paid_on,document_no,request_key) "+
        "VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) "+
        "ON CONFLICT (store_id,request_key) WHERE request_key IS NOT NULL DO NOTHING RETURNING id",
        [sid,partyId,data.direction,data.method,data.method==="bank"?data.bankId:null,
          money(data.amount),data.note||null,user(res),data.date,data.documentNo||null,data.requestKey]
      );
      if(!pay.rowCount){
        const replay=await c.query("SELECT id FROM dukkan_payments WHERE store_id=$1 AND request_key=$2",[sid,data.requestKey]);
        if(replay.rowCount)return {id:replay.rows[0].id,replayed:true};
        throw Object.assign(new Error("Aynı ödeme işlemi işleniyor, tekrar deneyin."),{status:409});
      }
      const paymentId=pay.rows[0].id;
      await c.query(
        "INSERT INTO dukkan_cari_entries(store_id,party_id,debit,credit,description,payment_id) "+
        "VALUES($1,$2,$3,$4,$5,$6)",
        [sid,partyId,data.direction==="payment"?money(data.amount):0,
          data.direction==="collection"?money(data.amount):0,
          (data.direction==="collection"?"Tahsilat":"Ödeme")+
          (data.documentNo?" · "+data.documentNo:"")+(data.note?" · "+data.note:""),paymentId]
      );
      if(data.method==="bank")await c.query(
        "INSERT INTO dukkan_bank_movements(store_id,bank_id,amount,type,note,payment_id,created_by) "+
        "VALUES($1,$2,$3,$4,$5,$6,$7)",
        [sid,data.bankId,data.direction==="collection"?money(data.amount):-money(data.amount),
          data.direction,data.note||null,paymentId,user(res)]
      );
      return {id:paymentId,replayed:false};
    });
    res.setHeader("Cache-Control","private,no-store");
    res.status(output.replayed?200:201).json(output);
  }));

  // One opening balance per party, including legacy imported opening entries.
  app.post("/api/dukkan/stores/:storeId/parties/:partyId/opening",safe(async(req,res)=>{
    accountant(res);
    const sid=store(req),partyId=id.parse(req.params.partyId);
    const data=z.object({
      type:z.enum(["debit","credit"]),amount,
      date:z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      note:z.string().trim().max(500).optional()
    }).parse(req.body);
    const saved=await transaction(async c=>{
      const locked=await c.query("SELECT id FROM dukkan_parties WHERE store_id=$1 AND id=$2 FOR UPDATE",[sid,partyId]);
      if(!locked.rowCount)throw Object.assign(new Error("Cari hesap bulunamadı."),{status:404});
      const existing=await c.query(
        "SELECT e.id FROM dukkan_cari_entries e WHERE e.store_id=$1 AND e.party_id=$2 "+
        "AND (e.description ILIKE 'Excel açılış bakiyesi%' OR e.description ILIKE 'Açılış bakiyesi%') LIMIT 1",
        [sid,partyId]
      );
      const reserved=await c.query("SELECT entry_id FROM dukkan_cari_openings WHERE store_id=$1 AND party_id=$2",[sid,partyId]);
      if(existing.rowCount||reserved.rowCount)
        throw Object.assign(new Error("Bu cari için açılış bakiyesi mevcut. İkinci kez açılamaz."),{status:409});
      const row=await c.query(
        "INSERT INTO dukkan_cari_entries(store_id,party_id,debit,credit,description) VALUES($1,$2,$3,$4,$5) RETURNING id",
        [sid,partyId,data.type==="debit"?money(data.amount):0,
          data.type==="credit"?money(data.amount):0,
          "Açılış bakiyesi"+(data.note?" · "+data.note:"")]
      );
      await c.query(
        "INSERT INTO dukkan_cari_openings(store_id,party_id,entry_id,opened_on,created_by) VALUES($1,$2,$3,$4,$5)",
        [sid,partyId,row.rows[0].id,data.date,user(res)]
      );
      return {entryId:row.rows[0].id};
    });
    res.status(201).json(saved);
  }));

  // Explicit administrator action: remove selected parties' ledger history without
  // removing party cards, invoices, payments, stock or bank records.
  // Dependent imported-statement rows must be removed before their ledger parents.
  app.post("/api/dukkan/stores/:storeId/parties/bulk-clear-movements",safe(async(req,res)=>{
    manager(res);
    const sid=store(req);
    const payload=z.object({
      partyIds:z.array(id).min(1).max(500).refine(ids=>new Set(ids).size===ids.length,"Aynı cari iki defa seçilemez."),
      confirmation:z.literal("TEMİZLE"),
    }).parse(req.body);
    const result=await transaction(async c=>{
      const parties=await c.query(
        "SELECT id,name FROM dukkan_parties WHERE store_id=$1 AND id=ANY($2::bigint[]) ORDER BY id FOR UPDATE",
        [sid,payload.partyIds]
      );
      if(parties.rows.length!==payload.partyIds.length)
        throw Object.assign(new Error("Seçilen carilerden biri bu mağazada bulunamadı. Listeyi yenileyin."),{status:409});
      const result=await clearCariMovementRows(c,sid,payload.partyIds);
      return {...result,message:"Seçilen cari hareketleri temizlendi. Cari kartları, faturalar ve ödeme kayıtları korundu."};
    });
    res.setHeader("Cache-Control","private,no-store");
    res.json(result);
  }));

  // Never delete a financial document or movement when deleting an empty card.
  // Lock all selected cards first, then validate every card before deleting any.
  const deleteEmptyCariCards=async(c:PoolClient,sid:number,partyIds:number[],confirmName?:string)=>{
    const parties=await c.query("SELECT id,name FROM dukkan_parties WHERE store_id=$1 AND id=ANY($2::bigint[]) ORDER BY id FOR UPDATE",[sid,partyIds]);
    if(parties.rows.length!==partyIds.length)
      throw Object.assign(new Error("Seçilen cari hesap bulunamadı. Listeyi yenileyin."),{status:404});
    if(confirmName!==undefined&&confirmName!==parties.rows[0].name)
      throw Object.assign(new Error("Son onay için firma adını doğru girin."),{status:400});
    const checks=[
      "dukkan_cari_entries","dukkan_invoices","dukkan_orders","dukkan_payments",
      "dukkan_instruments","dukkan_cari_openings","dukkan_cari_import_batches","dukkan_cari_import_entries"
    ] as const;
    for(const table of checks){
      const linked=await c.query("SELECT DISTINCT party_id FROM "+table+" WHERE store_id=$1 AND party_id=ANY($2::bigint[])",[sid,partyIds]);
      if(linked.rowCount){
        const blocked=new Set(linked.rows.map(row=>String(row.party_id)));
        const names=parties.rows.filter(row=>blocked.has(String(row.id))).map(row=>row.name).join(", ");
        throw Object.assign(new Error("İşlem veya belge bulunan cari kartlar silinemez: "+names+". Hiçbir kart silinmedi."),{status:409});
      }
    }
    try{
      const deleted=await c.query("DELETE FROM dukkan_parties WHERE store_id=$1 AND id=ANY($2::bigint[]) RETURNING id",[sid,partyIds]);
      return {deleted:true,deletedIds:deleted.rows.map(row=>String(row.id)),partyCount:deleted.rowCount};
    }catch(error){
      if((error as {code?:string}).code==="23503")
        throw Object.assign(new Error("Seçili cari başka bir belgeye bağlı. Hiçbir kart silinmedi."),{status:409});
      throw error;
    }
  };
  app.delete("/api/dukkan/stores/:storeId/parties/:partyId",safe(async(req,res)=>{
    manager(res);
    const sid=store(req),partyId=id.parse(req.params.partyId);
    const confirm=z.object({confirmName:z.string().min(1)}).parse(req.body);
    const result=await transaction(c=>deleteEmptyCariCards(c,sid,[partyId],confirm.confirmName));
    res.setHeader("Cache-Control","private,no-store");res.json(result);
  }));
  app.post("/api/dukkan/stores/:storeId/parties/bulk-delete",safe(async(req,res)=>{
    manager(res);
    const sid=store(req);
    const payload=z.object({
      partyIds:z.array(id).min(1).max(500).refine(ids=>new Set(ids).size===ids.length,"Aynı cari iki defa seçilemez."),
      confirmation:z.literal("SİL"),
    }).parse(req.body);
    const result=await transaction(c=>deleteEmptyCariCards(c,sid,payload.partyIds));
    res.setHeader("Cache-Control","private,no-store");res.json(result);
  }));

  // The original sale price remains; a campaign price is optional and always lower.
  const campaignPriceField = z.number().finite().positive().max(999999999).refine(twoDecimals).nullable().optional();
  const validateCampaignPrice = (campaign: number | null | undefined, salePrice: number) => {
    if (campaign != null && campaign >= salePrice) {
      throw Object.assign(new Error("Kampanyalı fiyat satış fiyatından düşük olmalıdır."), {status:400});
    }
  };
  const productPayload = z.object({
    name:string,sku:string,
    barcode:z.string().trim().max(64).optional(),
    unit:z.string().trim().min(1).max(20).default("adet"),
    purchasePrice:z.coerce.number().finite().min(0).refine(twoDecimals).default(0),
    salePrice:z.coerce.number().finite().min(0).refine(twoDecimals).default(0),
    campaignPrice:campaignPriceField,
    // New product opening balance; subsequent edits are posted through stock movements.
    stock:z.coerce.number().finite().min(0).max(999999999)
      .refine(threeDecimals,"Stok adedi en fazla üç ondalık basamak içerebilir").default(0),
    brand:z.string().trim().max(100).default(""),
    category:z.string().trim().max(120).default(""),
    description:z.string().trim().max(4000).default(""),
    unitsPerBox:z.coerce.number().int().min(1).max(100000).default(1),
    minOrderQty:z.coerce.number().int().min(1).max(10000).default(1),
    publishB2B:z.boolean().default(false),
    allowBackorder:z.boolean().optional(),
    manualCategoryAssignments:z.array(z.object({category:z.string().trim().min(1).max(250),subcategoryId:z.string().trim().min(1).max(128).nullable()})).max(500).optional(),
    images:z.unknown().optional(),
  });
  // Dashboard product counts must come from canonical database records,
  // not from the number of linked/imported catalog rows.
  app.get("/api/dukkan/stores/:storeId/catalog/summary",safe(async(req,res)=>{
    const db=await ready();
    const counts=await db.query(
      "SELECT (SELECT COUNT(*)::integer FROM b2b_products WHERE is_active IS DISTINCT FROM FALSE AND assigned_customer_id IS NULL) AS published_b2b, "+
      "(SELECT COUNT(*)::integer FROM dukkan_products WHERE store_id=$1 AND deleted_at IS NULL) AS dukkan_total",
      [store(req)],
    );
    res.setHeader("Cache-Control","private, no-store");
    res.json({
      publishedB2B:Number(counts.rows[0]?.published_b2b||0),
      dukkanTotal:Number(counts.rows[0]?.dukkan_total||0),
    });
  }));
  // The B2B catalog is visible here without granting access to other stores' private costs.
  // Linked products are excluded: their current Dükkan row already appears in /data/products.
  app.get("/api/dukkan/stores/:storeId/catalog/b2b",safe(async(req,res)=>{
    if (res.locals.dukkanRole==="cashier") deny("Ürün kataloğu için yetki gerekiyor");
    const db=await ready();
    const r=await db.query(
      "SELECT p.id,p.sku,p.name,p.barcode,p.brand,p.category,p.price,p.stock,p.image_data," +
      "p.units_per_box,p.min_order_qty,p.is_active,p.updated_at," +
      "EXISTS(SELECT 1 FROM dukkan_products other WHERE other.b2b_product_id=p.id::text) AS linked_to_store " +
      "FROM b2b_products p WHERE p.assigned_customer_id IS NULL AND (p.is_active IS DISTINCT FROM FALSE OR $2::boolean) AND NOT EXISTS(" +
      "SELECT 1 FROM dukkan_products d WHERE d.store_id=$1 AND d.b2b_product_id=p.id::text) ORDER BY p.updated_at DESC LIMIT 500",
      [store(req),Boolean(res.locals.dukkanAdmin)],
    );
    // No sensitive internal purchase cost; clients use a lightweight public thumbnail endpoint.
    res.setHeader("Cache-Control","private, no-store");
    res.json(r.rows.map(row=>({...row,
      image_url:typeof row.image_data==="string"&&row.image_data.startsWith("data:image/")
        ? "/api/b2b/product-image/"+row.id : row.image_data,
      image_data:undefined,
    })));
  }));

  // B2B global catalogue editing requires both store-manager and platform-admin access.
  // Linked products must be edited from their owning store, where stock is authoritative.
  const editableGlobalB2B = async (c: PoolClient, productId: string) => {
    // Lock the catalog row before checking store ownership, matching the import
    // transaction's lock order so concurrent editing cannot take over a link.
    const product=await c.query("SELECT * FROM b2b_products WHERE id::text=$1 FOR UPDATE",[productId]);
    if(!product.rows[0])throw Object.assign(new Error("B2B ürünü bulunamadı"),{status:404});
    const linked=await c.query(
      "SELECT store_id,id FROM dukkan_products WHERE b2b_product_id=$1 LIMIT 1",[productId],
    );
    if(linked.rowCount)throw Object.assign(
      new Error("Ürün mağaza stoklarına bağlı. Bağlı mağazanın ürün kartından düzenleyin."),{status:409},
    );
    return product.rows[0];
  };
  const globalB2BAdmin = (res:Response) => {
    manager(res);
    if(!res.locals.dukkanAdmin)deny("B2B kataloğunu düzenlemek için Çalışkan Admin yetkisi gerekiyor");
  };
  const globalId = z.string().trim().min(1).max(128);
  app.get("/api/dukkan/stores/:storeId/catalog/b2b/:b2bId",safe(async(req,res)=>{
    globalB2BAdmin(res);
    const productId=globalId.parse(req.params.b2bId),db=await ready();
    const found=await db.query(
      "SELECT id,sku,name,brand,category,description,price,campaign_price,stock,min_order_qty,units_per_box,"+
      "image_data,images,barcode,is_active FROM b2b_products WHERE id::text=$1 LIMIT 1",[productId],
    );
    if(!found.rows[0])return res.status(404).json({error:"B2B ürünü bulunamadı"});
    res.setHeader("Cache-Control","private, no-store");
    res.json(found.rows[0]);
  }));
  app.patch("/api/dukkan/stores/:storeId/catalog/b2b/:b2bId",safe(async(req,res)=>{
    globalB2BAdmin(res);
    const productId=globalId.parse(req.params.b2bId);
    const p=z.object({
      name:string,sku:string,barcode:z.string().trim().max(64).optional(),
      brand:z.string().trim().max(100).default(""),
      category:z.string().trim().max(120).default(""),
      description:z.string().trim().max(4000).default(""),
      salePrice:z.coerce.number().finite().min(0).max(999999999).refine(twoDecimals),
      campaignPrice:campaignPriceField,
      stock:z.coerce.number().int().min(0).max(2147483647),
      unitsPerBox:z.coerce.number().int().min(1).max(100000),
      minOrderQty:z.coerce.number().int().min(1).max(10000),
      publishB2B:z.boolean(),
      images:z.unknown().optional(),
    }).parse(req.body);
    const updated=await transaction(async c=>{
      const before=await editableGlobalB2B(c,productId);
      const images=p.images===undefined
        ? (Array.isArray(before.images)&&before.images.length?before.images:before.image_data?[before.image_data]:[])
        : validateDukkanImages(p.images);
      if(p.images!==undefined)assertNewProductImageSize(images,before.images,before.image_data);
      const campaignPrice=p.campaignPrice===undefined
        ? before.campaign_price==null?null:Number(before.campaign_price)
        : p.campaignPrice;
      validateCampaignPrice(campaignPrice,p.salePrice);
      if(p.publishB2B&&!images.length)throw Object.assign(
        new Error("B2B'de yayınlamak için en az bir ürün görseli ekleyin"),{status:400});
      const output=await c.query(
        "UPDATE b2b_products SET name=$2,sku=$3,barcode=$4,brand=$5,category=$6,description=$7,"+
        "price=$8,stock=$9,units_per_box=$10,min_order_qty=$11,is_active=$12,image_data=$13,"+
        "images=$14::jsonb,campaign_price=$15,updated_at=NOW() WHERE id::text=$1 RETURNING id,is_active",
        [productId,p.name,p.sku,p.barcode||null,p.brand||null,p.category||null,
         p.description||null,money(p.salePrice),p.stock,p.unitsPerBox,p.minOrderQty,
         p.publishB2B,images[0]||null,JSON.stringify(images),campaignPrice],
      );
      return output.rows[0];
    });
    notifyMetaCatalogChange();
    res.json(updated);
  }));
  // Only a platform admin may change an unlinked global catalog cover.
  // Product prices, publication and stock remain untouched.
  app.patch("/api/dukkan/stores/:storeId/catalog/b2b/:b2bId/thumbnail",safe(async(req,res)=>{
    globalB2BAdmin(res);
    const productId=globalId.parse(req.params.b2bId);
    const {image}=z.object({image:z.string().min(50).max(3_000_000)}).parse(req.body);
    assertNewProductImageSize([image]);
    const updated=await transaction(async c=>{
      const previous=await editableGlobalB2B(c,productId);
      const images=prependDukkanProductCover(image,previous.images,previous.image_data);
      const saved=await c.query(
        "UPDATE b2b_products SET image_data=$2,images=$3::jsonb,updated_at=NOW() "+
        "WHERE id::text=$1 RETURNING id",
        [productId,images[0],JSON.stringify(images)],
      );
      return saved.rows[0];
    });
    notifyMetaCatalogChange();
    res.setHeader("Cache-Control","private,no-store");
    return res.json({id:updated.id,image_url:"/api/b2b/product-image/"+productId,updated:true});
  }));
  // Fast publication switches change no product content, prices or stock.
  app.patch("/api/dukkan/stores/:storeId/catalog/b2b/:b2bId/publication",safe(async(req,res)=>{
    globalB2BAdmin(res);
    const productId=globalId.parse(req.params.b2bId);
    const requested=z.object({published:z.boolean()}).parse(req.body);
    const updated=await transaction(async c=>{
      const before=await editableGlobalB2B(c,productId);
      if(requested.published&&!before.image_data&&(!Array.isArray(before.images)||!before.images.length))
        throw Object.assign(new Error("Yayınlamak için en az bir ürün görseli gerekli"),{status:400});
      const result=await c.query(
        "UPDATE b2b_products SET is_active=$2,updated_at=NOW() WHERE id::text=$1 RETURNING id,is_active",
        [productId,requested.published],
      );
      return result.rows[0];
    });
    notifyMetaCatalogChange();
    res.json(updated);
  }));
  // Atomic store-scoped operations: validate every selected product before writing.
  app.post("/api/dukkan/stores/:storeId/products/bulk",safe(async(req,res)=>{
    manager(res);
    const sid=store(req);
    const body=z.object({action:z.enum(["publish","unpublish","archive","restore","delete","backorder_on","backorder_off"]),
      ids:z.array(id).min(1).max(100)}).parse(req.body);
    const ids=[...new Set(body.ids)];
    if(ids.length!==body.ids.length)
      return res.status(400).json({error:"Aynı ürün birden fazla kez seçilemez."});
    const outcome=await transaction(async c=>{
      const selected=await c.query(
        "SELECT * FROM dukkan_products WHERE store_id=$1 AND id=ANY($2::bigint[]) "+
        "AND deleted_at IS NULL ORDER BY id FOR UPDATE",[sid,ids]);
      if(selected.rows.length!==ids.length)
        throw Object.assign(new Error("Bazı ürünler bulunamadı veya silinmiş. Listeyi yenileyin."),{status:409});
      for(const product of selected.rows){
        const label=String(product.name||product.sku||product.id);
        if(body.action==="publish"){
          if(product.archived_at)
            throw Object.assign(new Error("Arşivdeki ürün yayınlanamaz: "+label+". Önce arşivden çıkarın."),{status:409});
          if(!product.image_data&&(!Array.isArray(product.images)||!product.images.length))
            throw Object.assign(new Error("B2B yayını için ürün görseli eksik: "+label),{status:409});
        }
        // Deletion is a soft-delete. Historical invoices, stock moves and order
        // references must be preserved even when stock/history exists.
      }
      if(body.action==="delete"){
        // Atomic, store-scoped soft delete keeps historical foreign keys intact.
        const result=await softDeleteDukkanProducts(c,sid,ids);
        return {action:body.action,ids,...result};
      }
      for(const product of selected.rows){
        if(body.action==="publish"){
          const saved=await c.query("UPDATE dukkan_products SET publish_b2b=TRUE WHERE store_id=$1 AND id=$2 RETURNING *",[sid,product.id]);
          await syncDukkanToB2B(c,saved.rows[0]);
        }else if(body.action==="backorder_on"||body.action==="backorder_off"){
          const enabled=body.action==="backorder_on";
          await c.query("UPDATE dukkan_products SET allow_backorder=$3 WHERE store_id=$1 AND id=$2",[sid,product.id,enabled]);
          if(product.b2b_product_id)await c.query("UPDATE b2b_products SET allow_backorder=$2,updated_at=NOW() WHERE id::text=$1",[product.b2b_product_id,enabled]);
        }else if(body.action==="unpublish"){
          await unpublishDukkanProduct(c,product);
        }else if(body.action==="archive"){
          const saved=await c.query(
            "UPDATE dukkan_products SET archived_at=COALESCE(archived_at,NOW()),"+
            "publish_b2b=FALSE WHERE store_id=$1 AND id=$2 RETURNING *",
            [sid,product.id]);
          if(saved.rows[0].b2b_product_id)await syncDukkanToB2B(c,saved.rows[0]);
        }else{
          const saved=await c.query("UPDATE dukkan_products SET archived_at=NULL WHERE store_id=$1 AND id=$2 RETURNING *",[sid,product.id]);
          // Restore never changes publication from false to true.
          if(saved.rows[0].b2b_product_id)await syncDukkanToB2B(c,saved.rows[0]);
        }
      }
      return {action:body.action,affected:ids.length,ids};
    });
    notifyMetaCatalogChange();
    res.setHeader("Cache-Control","private,no-store");
    res.json(outcome);
  }));

  app.patch("/api/dukkan/stores/:storeId/products/:productId/publication",safe(async(req,res)=>{
    manager(res);
    const sid=store(req),productId=id.parse(req.params.productId);
    const {published}=z.object({published:z.boolean()}).parse(req.body);
    const updated=await transaction(async c=>{
      const found=await c.query("SELECT * FROM dukkan_products WHERE store_id=$1 AND id=$2 FOR UPDATE",[sid,productId]);
      if(!found.rows[0])throw Object.assign(new Error("Mağaza ürünü bulunamadı"),{status:404});
      if(found.rows[0].deleted_at||(published&&Boolean(found.rows[0].archived_at)))
        throw Object.assign(new Error("Silinmiş veya arşivlenmiş ürünün yayını değiştirilemez."),{status:409});
      if(!published)return unpublishDukkanProduct(c,found.rows[0]);
      if(published&&!found.rows[0].image_data&&(!Array.isArray(found.rows[0].images)||!found.rows[0].images.length))
        throw Object.assign(new Error("Yayınlamak için ürün görseli ekleyin"),{status:400});
      const result=await c.query(
        "UPDATE dukkan_products SET publish_b2b=$3 WHERE store_id=$1 AND id=$2 RETURNING *",
        [sid,productId,published],
      );
      return syncDukkanToB2B(c,result.rows[0]);
    });
    notifyMetaCatalogChange();
    res.json({id:updated.id,publish_b2b:updated.publish_b2b});
  }));

  // Importing makes a B2B product a local inventory item. Unique ownership prevents
  // two stores independently overwriting the same B2B stock.
  app.post("/api/dukkan/stores/:storeId/catalog/b2b/:b2bId/import",safe(async(req,res)=>{
    manager(res);
    // A local store manager may sell its own products, but taking over an
    // existing global B2B product requires verified platform-admin authority.
    if(!res.locals.dukkanAdmin)deny("B2B ürününü mağazaya bağlamak için Çalışkan Admin yetkisi gerekiyor");
    const sid=store(req),b2bId=z.string().trim().min(1).max(128).parse(req.params.b2bId);
    const item=await transaction(async c=>{
      const result=await c.query(
        "SELECT id,sku,name,barcode,brand,category,description,price,campaign_price,stock,image_data,images,units_per_box,min_order_qty " +
        "FROM b2b_products WHERE id::text=$1 AND is_active IS DISTINCT FROM FALSE AND assigned_customer_id IS NULL FOR UPDATE",
        [b2bId],
      );
      const row=result.rows[0];
      if(!row)throw Object.assign(new Error("B2B ürünü bulunamadı"),{status:404});
      const existing=await c.query("SELECT id,store_id FROM dukkan_products WHERE b2b_product_id=$1 LIMIT 1",[b2bId]);
      if(existing.rows[0]){
        if(String(existing.rows[0].store_id)===String(sid))
          throw Object.assign(new Error("Ürün bu mağazaya zaten aktarılmış"),{status:409});
        throw Object.assign(new Error("Bu B2B ürünü başka bir mağazanın stoklarına bağlı"),{status:409});
      }
      const imported=await c.query(
        "INSERT INTO dukkan_products(store_id,name,sku,barcode,unit,stock,purchase_price,sale_price,"+
        "brand,category,description,image_data,images,units_per_box,min_order_qty,publish_b2b,b2b_product_id,campaign_price) "+
        "VALUES($1,$2,$3,$4,'adet',$5,0,$6,$7,$8,$9,$10,$11::jsonb,$12,$13,TRUE,$14,$15) RETURNING *",
        [sid,row.name,row.sku,row.barcode||null,row.stock,row.price||0,row.brand||null,
         row.category||null,row.description||null,row.image_data||null,JSON.stringify(row.images||[]),
         row.units_per_box||1,row.min_order_qty||1,row.id,row.campaign_price??null],
      );
      return imported.rows[0];
    });
    res.status(201).json(item);
  }));
  // File upload itself is not public: only store members can read the original images.
  app.get("/api/dukkan/stores/:storeId/products/:productId/image",safe(async(req,res)=>{
    const productId=id.parse(req.params.productId),sid=store(req);
    const index=req.query.index===undefined?0:Number(req.query.index);
    if(!Number.isInteger(index)||index<0||index>5) return res.status(400).end();
    const db=await ready();
    const found=await db.query(
      "SELECT p.image_data,p.images,b.image_data AS b2b_image_data,b.images AS b2b_images "+
      "FROM dukkan_products p LEFT JOIN b2b_products b ON b.id::text=p.b2b_product_id "+
      "WHERE p.store_id=$1 AND p.id=$2 LIMIT 1",[sid,productId]);
    if(!found.rows[0]) return res.status(404).end();
    const image=dukkanPhotoAt(found.rows[0],index);
    if(typeof image!=="string")return res.status(404).end();
    const match=/^data:(image\/(?:png|jpeg|webp));base64,([a-z0-9+/=]+)$/i.exec(image);
    if(match){
      res.setHeader("Content-Type",match[1]);
      res.setHeader("Cache-Control","private,max-age=60");
      return res.send(Buffer.from(match[2],"base64"));
    }
    if(/^https:\/\//i.test(image)||/^\/uploads\/[a-z0-9._-]+$/i.test(image))
      return res.redirect(302,image);
    return res.status(404).end();
  }));
  app.get("/api/dukkan/stores/:storeId/products/:productId",safe(async(req,res)=>{
    manager(res);
    const db=await ready(),sid=store(req),productId=id.parse(req.params.productId);
    const r=await db.query("SELECT d.*,COALESCE(b.manual_category_assignments,'[]'::jsonb) AS manual_category_assignments FROM dukkan_products d LEFT JOIN b2b_products b ON b.id::text=d.b2b_product_id WHERE d.store_id=$1 AND d.id=$2 LIMIT 1",[sid,productId]);
    if(!r.rows[0])return res.status(404).json({error:"Ürün bulunamadı"});
    res.setHeader("Cache-Control","private,no-store");
    res.json({...r.rows[0],sku:r.rows[0].b2b_source_sku||r.rows[0].sku,
      barcode:r.rows[0].b2b_source_barcode||r.rows[0].barcode});
  }));
  // Lightweight image-only update for the thumbnail cell in the product
  // list. No full-form PATCH: do not alter inventory, prices or publication.
  app.patch("/api/dukkan/stores/:storeId/products/:productId/thumbnail",safe(async(req,res)=>{
    manager(res);
    const sid=store(req),productId=id.parse(req.params.productId);
    const {image}=z.object({image:z.string().min(50).max(3_000_000)}).parse(req.body);
    assertNewProductImageSize([image]);
    const updated=await transaction(async c=>{
      const previous=await c.query(
        "SELECT * FROM dukkan_products WHERE store_id=$1 AND id=$2 FOR UPDATE",
        [sid,productId],
      );
      if(!previous.rows[0]||previous.rows[0].archived_at||previous.rows[0].deleted_at)
        throw Object.assign(new Error("Görsel eklemek için etkin mağaza ürünü gerekli."),{status:409});
      const images=prependDukkanProductCover(image,previous.rows[0].images,previous.rows[0].image_data);
      const saved=await c.query(
        "UPDATE dukkan_products SET image_data=$3,images=$4::jsonb "+
        "WHERE store_id=$1 AND id=$2 RETURNING *",
        [sid,productId,images[0],JSON.stringify(images)],
      );
      await syncDukkanToB2B(c,saved.rows[0]);
      return saved.rows[0];
    });
    notifyMetaCatalogChange();
    res.setHeader("Cache-Control","private,no-store");
    res.json({id:updated.id,
      image_url:"/api/dukkan/stores/"+sid+"/products/"+productId+"/image",
      image_count:Array.isArray(updated.images)?updated.images.length:1,updated:true});
  }));
  // Authenticated, store-scoped, zero-stock Musullu PDF catalogue import.
  // Existing SKUs/barcodes are not overwritten; B2B publication stays off.
  app.post("/api/dukkan/stores/:storeId/products/import/musullu",safe(async(req,res)=>{
    manager(res);
    const sid=store(req);
    const outcome=await transaction(async c=>importMusulluDukkanCatalog(c,sid,req.body));
    notifyMetaCatalogChange();
    res.setHeader("Cache-Control","private,no-store");
    res.status(201).json(outcome);
  }));
  app.post("/api/dukkan/stores/:storeId/products",safe(async(req,res)=>{
    manager(res);
    const p=productPayload.parse(req.body),sid=store(req);
    validateCampaignPrice(p.campaignPrice,p.salePrice);
    const images=validateDukkanImages(p.images);
    assertNewProductImageSize(images);
    const created=await transaction(async c=>{
      const inserted=await c.query(
        "INSERT INTO dukkan_products(store_id,name,sku,barcode,unit,purchase_price,sale_price,brand,category,"+
        "description,images,image_data,units_per_box,min_order_qty,publish_b2b,campaign_price) "+
        "VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb,$12,$13,$14,$15,$16) RETURNING *",
        [sid,p.name,p.sku,p.barcode||null,p.unit,money(p.purchasePrice),money(p.salePrice),
         p.brand||null,p.category||null,p.description||null,JSON.stringify(images),images[0]||null,
         p.unitsPerBox,p.minOrderQty,p.publishB2B,p.campaignPrice??null],
      );
      // Opening stock and product registration commit atomically.
      if(p.stock>0){
        const movement=await createManualStockMovement(c,{
          storeId:sid,productId:Number(inserted.rows[0].id),delta:p.stock,
          note:"Yeni ürün açılış stoku",actor:user(res),
        });
        inserted.rows[0].stock=movement.stock;
      }
      return syncDukkanToB2B(c,inserted.rows[0]);
    });
    notifyMetaCatalogChange();
    res.status(201).json(created);
  }));
  app.patch("/api/dukkan/stores/:storeId/products/:productId",safe(async(req,res)=>{
    manager(res);
    const sid=store(req),productId=id.parse(req.params.productId);
    const p=productPayload.parse(req.body);
    // Validate explicit membership against the same category tree the storefront uses.
    let assignments: {category:string;subcategoryId:string|null}[]|undefined;
    if(p.manualCategoryAssignments!==undefined){
      const [config,layout]=await Promise.all([homepageConfig(),getMobileHomeLayout()]);
      const key=(value:string)=>value.trim().replace(/\s+/g," ").toLocaleLowerCase("tr-TR");
      const unique=new Map<string,{category:string;subcategoryId:string|null}>();
      for(const entry of p.manualCategoryAssignments){
        const category=config.categories.find(name=>key(name)===key(entry.category));
        const card=layout.categoryCards.find(item=>key(item.category)===key(entry.category));
        if(!category||(entry.subcategoryId!==null&&!card?.subcategories.some(child=>child.id===entry.subcategoryId)))
          throw Object.assign(new Error("Seçilen kategori veya alt kategori artık mevcut değil. Sayfayı yenileyin."),{status:400});
        const normalized={category,subcategoryId:entry.subcategoryId};
        unique.set(JSON.stringify([key(category),entry.subcategoryId]),normalized);
      }
      assignments=[...unique.values()];
    }
    const updated=await transaction(async c=>{
      const before=await c.query("SELECT * FROM dukkan_products WHERE store_id=$1 AND id=$2 FOR UPDATE",[sid,productId]);
      if(!before.rows[0]||before.rows[0].deleted_at)
        throw Object.assign(new Error("Bu mağazada etkin ürün bulunamadı"),{status:404});
      if(before.rows[0].archived_at&&p.publishB2B)
        throw Object.assign(new Error("Arşivlenen ürün önce arşivden çıkarılmalıdır."),{status:409});
      const images=p.images===undefined?before.rows[0].images:validateDukkanImages(p.images);
      const original=before.rows[0];
      if(p.images!==undefined)assertNewProductImageSize(images,original.images,original.image_data);
      const campaignPrice=p.campaignPrice===undefined
        ? original.campaign_price==null?null:Number(original.campaign_price)
        : p.campaignPrice;
      validateCampaignPrice(campaignPrice,p.salePrice);
      const importedFromB2B=Boolean(original.b2b_source_sku);
      // Imported catalog rows keep their original sales SKU / barcode visible,
      // but collisions must not break Dükkan's unique scanner/index constraints.
      const sameSku=await c.query(
        "SELECT id FROM dukkan_products WHERE store_id=$1 AND sku=$2 AND id<>$3 LIMIT 1",
        [sid,p.sku,productId],
      );
      const internalSku=importedFromB2B&&sameSku.rowCount
        ? "B2B-"+String(original.b2b_product_id) : p.sku;
      const sameBarcode=p.barcode?await c.query(
        "SELECT id FROM dukkan_products WHERE store_id=$1 AND barcode=$2 AND id<>$3 LIMIT 1",
        [sid,p.barcode,productId],
      ):null;
      const internalBarcode=importedFromB2B&&sameBarcode?.rowCount?null:p.barcode||null;
      const result=await c.query(
        "UPDATE dukkan_products SET name=$3,sku=$4,barcode=$5,unit=$6,purchase_price=$7,sale_price=$8,"+
        "brand=$9,category=$10,description=$11,images=$12::jsonb,image_data=$13,"+
        "units_per_box=$14,min_order_qty=$15,publish_b2b=$16,"+
        "b2b_source_sku=$17,b2b_source_barcode=$18,campaign_price=$19,allow_backorder=COALESCE($20,allow_backorder) "+
        "WHERE store_id=$1 AND id=$2 RETURNING *",
        [sid,productId,p.name,internalSku,internalBarcode,p.unit,money(p.purchasePrice),
         money(p.salePrice),p.brand||null,p.category||null,p.description||null,
         JSON.stringify(images),images[0]||null,p.unitsPerBox,p.minOrderQty,p.publishB2B,
         importedFromB2B?p.sku:null,importedFromB2B?p.barcode||null:null,campaignPrice,p.allowBackorder??null],
      );
      const linked=await syncDukkanToB2B(c,result.rows[0]);
      if(assignments!==undefined){
        if(!linked.b2b_product_id)throw Object.assign(new Error("B2B ürün bağlantısı bulunamadı."),{status:409});
        const saved=await c.query("UPDATE b2b_products SET manual_category_assignments=$2::jsonb,updated_at=NOW() WHERE id::text=$1 RETURNING id",[String(linked.b2b_product_id),JSON.stringify(assignments)]);
        if(!saved.rowCount)throw Object.assign(new Error("Kategori eşleştirmesi kaydedilemedi."),{status:409});
      }
      return {...linked,manual_category_assignments:assignments};
    });
    notifyMetaCatalogChange();
    res.json(updated);
  }));
  app.post("/api/dukkan/stores/:storeId/stock-movements",safe(async(req,res)=>{
    stockEditor(res);
    const p=z.object({
      productId:id,
      delta:z.coerce.number().finite().refine(v=>v!==0&&threeDecimals(v)),
      note:z.string().trim().min(3).max(500),
      requestKey:z.string().uuid().optional(),
    }).parse(req.body);
    const saved=await transaction(async c=>createManualStockMovement(c,{
      storeId:store(req),productId:p.productId,delta:p.delta,
      note:p.note,actor:user(res),requestKey:p.requestKey,
    }));
    res.setHeader("Cache-Control","no-store");
    res.status(saved.replayed?200:201).json(saved);
  }));
  app.post("/api/dukkan/stores/:storeId/stock-movements/bulk",safe(async(req,res)=>{
    stockEditor(res);
    const p=z.object({
      note:z.string().trim().min(3).max(500),
      items:z.array(z.union([
        z.object({productId:id,setZero:z.literal(true),requestKey:z.string().uuid()}),
        z.object({
          productId:id,
          delta:z.coerce.number().finite().refine(v=>v!==0&&threeDecimals(v)),
          requestKey:z.string().uuid(),
        }),
      ])).min(1).max(MAX_BULK_STOCK_ITEMS),
    }).parse(req.body);
    const saved=await transaction(async c=>createBulkManualStockMovements(c,{
      storeId:store(req),actor:user(res),note:p.note,items:p.items,
    }));
    res.setHeader("Cache-Control","no-store");
    res.status(saved.every(item=>item.replayed)?200:201).json({
      count:saved.length,
      items:saved.map(item=>({productId:item.product_id,stock:item.stock})),
    });
  }));
  app.patch("/api/dukkan/stores/:storeId/stock-movements/:movementId",safe(async(req,res)=>{
    stockEditor(res);
    const p=z.object({
      delta:z.coerce.number().finite().refine(v=>v!==0&&threeDecimals(v)),
      note:z.string().trim().min(3).max(500),
    }).parse(req.body);
    const changed=await transaction(async c=>changeManualStockMovement(c,{
      storeId:store(req),movementId:id.parse(req.params.movementId),
      actor:user(res),action:"edit",delta:p.delta,note:p.note,
    }));
    res.setHeader("Cache-Control","no-store");
    res.json(changed);
  }));
  app.delete("/api/dukkan/stores/:storeId/stock-movements/:movementId",safe(async(req,res)=>{
    stockEditor(res);
    const changed=await transaction(async c=>changeManualStockMovement(c,{
      storeId:store(req),movementId:id.parse(req.params.movementId),
      actor:user(res),action:"delete",
    }));
    res.setHeader("Cache-Control","no-store");
    res.json(changed);
  }));
  app.get("/api/dukkan/stores/:storeId/stock-movements/:movementId/audit",safe(async(req,res)=>{
    stockEditor(res);
    const sid=store(req),movementId=id.parse(req.params.movementId);
    const db=await ready();
    const exists=await db.query(
      "SELECT id FROM dukkan_stock_movements WHERE store_id=$1 AND id=$2 LIMIT 1",
      [sid,movementId],
    );
    if(!exists.rows[0])return res.status(404).json({error:"Stok hareketi bulunamadı"});
    const audit=await db.query(
      "SELECT a.id,a.action,a.previous_delta,a.new_delta,a.previous_note,a.new_note,"+
      "a.stock_before,a.stock_after,a.changed_at,u.username AS actor "+
      "FROM dukkan_stock_movement_audit a "+
      "LEFT JOIN users u ON u.id=a.changed_by "+
      "WHERE a.store_id=$1 AND a.movement_id=$2 ORDER BY a.id DESC LIMIT 100",
      [sid,movementId],
    );
    res.setHeader("Cache-Control","private, no-store");
    res.json(audit.rows);
  }));
  // Detailed product ledger is store-scoped and combines immutable invoice line prices
  // with their matching inventory entries. A manual adjustment has no sales/purchase
  // unit price, and imported opening stock is never represented as a fictitious invoice.
  // Same store membership rules as sales invoice reads; only sale prices.
  app.get("/api/dukkan/stores/:storeId/parties/:partyId/products/:productId/sales-history",safe(async(req,res)=>{
    const sid=store(req),partyId=id.parse(req.params.partyId),productId=id.parse(req.params.productId);
    const paging=z.object({page:z.coerce.number().int().min(1).max(100000).default(1)}).parse(req.query);
    const pageSize=40,db=await ready();
    const result=await db.query(dukkanPartyProductHistorySql,[sid,partyId,productId,pageSize,(paging.page-1)*pageSize]);
    const history=result.rows[0];
    res.setHeader("Cache-Control","private,no-store");
    if(!history?.party||!history?.product)return res.status(404).json({error:"Cari veya ürün bu mağazada bulunamadı."});
    return res.json({...history,page:paging.page,totalPages:Math.max(1,Math.ceil(Number(history.summary.line_count)/pageSize))});
  }));
  // Read only: all posted movements for the selected store, party and product.
  // Purchase history must never expose purchase prices to sales-only staff.
  app.get("/api/dukkan/stores/:storeId/parties/:partyId/products/:productId/movements-history",safe(async(req,res)=>{
    const sid=store(req),partyId=id.parse(req.params.partyId),productId=id.parse(req.params.productId);
    const paging=z.object({page:z.coerce.number().int().min(1).max(100000).default(1)}).parse(req.query);
    const canSeePurchases=["owner","manager","accountant"].includes(String(res.locals.dukkanRole));
    const kinds=canSeePurchases?["sale","sale_return","purchase","purchase_return"]:["sale","sale_return"];
    const pageSize=40,db=await ready();
    const result=await db.query(dukkanPartyProductMovementsSql,[sid,partyId,productId,pageSize,(paging.page-1)*pageSize,kinds]);
    const history=result.rows[0];
    res.setHeader("Cache-Control","private,no-store");
    if(!history?.party||!history?.product)return res.status(404).json({error:"Cari veya ürün bu mağazada bulunamadı."});
    return res.json({...history,canSeePurchases,page:paging.page,totalPages:Math.max(1,Math.ceil(Number(history.summary.line_count)/pageSize))});
  }));
  app.get("/api/dukkan/stores/:storeId/stock-products/:productId/document-gaps",safe(async(req,res)=>{
    accountant(res);const sid=store(req),productId=id.parse(req.params.productId),db=await ready();
    const found=await db.query("SELECT id FROM dukkan_products WHERE store_id=$1 AND id=$2",[sid,productId]);
    if(!found.rowCount)return res.status(404).json({error:"Ürün bulunamadı."});
    const result=await db.query(dukkanStockDocumentGapsSql,[sid,productId]);
    res.setHeader("Cache-Control","private, no-store");return res.json({documents:result.rows});
  }));
  app.post("/api/dukkan/stores/:storeId/stock-products/:productId/reconcile-invoice",safe(async(req,res)=>{
    accountant(res);
    const payload=z.object({invoiceId:id,expectedRevision:z.number().int().nonnegative(),applyStock:z.boolean()}).parse(req.body);
    const result=await transaction(c=>reconcileMissingInvoiceStock(c,{...payload,storeId:store(req),productId:id.parse(req.params.productId),actorId:user(res)}));
    return res.json(result);
  }));
  app.get("/api/dukkan/stores/:storeId/stock-products/:productId/history",safe(async(req,res)=>{
    const sid=store(req),productId=id.parse(req.params.productId);
    const paging=z.object({
      page:z.coerce.number().int().min(1).max(100000).default(1),
      pageSize:z.coerce.number().int().min(10).max(100).default(50),
      statement:z.enum(["1"]).optional(),
    }).parse(req.query);
    const db=await ready();
    const p=await db.query(
      "SELECT id,name,COALESCE(b2b_source_sku,sku) AS sku,COALESCE(b2b_source_barcode,barcode) AS barcode,"+
      "stock,unit,sale_price,purchase_price,b2b_product_id FROM dukkan_products WHERE store_id=$1 AND id=$2 LIMIT 1",
      [sid,productId],
    );
    if(!p.rows[0])return res.status(404).json({error:"Bu mağazada ürün bulunamadı"});
    const [totals,history,historyCount]=await Promise.all([
      db.query(dukkanStockTotalsSql,[sid,productId]),
      db.query(dukkanStockHistorySql,[sid,productId,paging.statement?10001:paging.pageSize,paging.statement?0:(paging.page-1)*paging.pageSize]),
      db.query("SELECT COUNT(*)::integer AS total FROM dukkan_stock_movements WHERE store_id=$1 AND product_id=$2",[sid,productId]),
    ]);
    if(paging.statement&&(history.rows.length>10000||Number(historyCount.rows[0]?.total||0)>10000))return res.status(413).json({error:"10.000 hareketi aşan ekstre için tarih aralığı desteği gerekiyor."});
    const stats=totals.rows[0];
    const canSeePurchasePrices=["owner","manager","accountant"].includes(String(res.locals.dukkanRole));
    const product=p.rows[0];
    const entries=history.rows.map(row=>{
      const isPurchaseSide=row.reason==="purchase"||row.reason==="purchase_return";
      return {
        ...row,
        unit_price:canSeePurchasePrices||!isPurchaseSide?row.unit_price:null,
        line_total:canSeePurchasePrices||!isPurchaseSide?row.line_total:null,
        tax_rate:canSeePurchasePrices||!isPurchaseSide?row.tax_rate:null,
      };
    });
    const openingDifference=Number(product.stock)-Number(stats.net_delta);
    const b2bSales=res.locals.dukkanAdmin&&canSeePurchasePrices&&product.b2b_product_id?await unpostedB2BProductSales(db,sid,productId).catch(error=>{console.error("B2B stock evidence",error);return []; }):[];
    res.setHeader("Cache-Control","private, no-store");
    res.json({
      product:{
        ...product,
        purchase_price:canSeePurchasePrices?product.purchase_price:null,
      },
      entries,
      b2bSales,
      stats:{
        ...stats,
        unrecorded_balance:openingDifference.toFixed(3),
      },
      page:paging.page,
      pageSize:paging.pageSize,
      historyTotal:Number(historyCount.rows[0]?.total||0),
      totalPages:Math.max(1,Math.ceil(Number(historyCount.rows[0]?.total||0)/paging.pageSize)),
    });
  }));
  // Only presentation settings can be edited. Financial values remain immutable.
  app.get("/api/dukkan/stores/:storeId/print-forms",safe(async(req,res)=>{
    const sid=store(req),db=await ready();
    const [saved,storeName]=await Promise.all([
      db.query("SELECT kind,settings FROM dukkan_invoice_form_templates WHERE store_id=$1",[sid]),
      db.query("SELECT name FROM dukkan_stores WHERE id=$1",[sid]),
    ]);
    const name=String(storeName.rows[0]?.name||"");
    const config:Record<InvoiceFormKind,ReturnType<typeof defaultInvoiceForm>>={
      sale:resolveInvoiceFormForStore("sale",null,name),
      purchase:resolveInvoiceFormForStore("purchase",null,name),
    };
    for(const item of saved.rows){
      const kind=String(item.kind);
      if(kind==="sale"||kind==="purchase")
        config[kind]=resolveInvoiceFormForStore(kind,item.settings,name);
    }
    res.setHeader("Cache-Control","private, no-store");
    res.json(config);
  }));
  app.put("/api/dukkan/stores/:storeId/print-forms/:kind",safe(async(req,res)=>{
    manager(res);
    const kind=z.enum(["sale","purchase"]).parse(req.params.kind);
    const config=invoiceFormSchema.parse(req.body);
    const sid=store(req),db=await ready();
    const saved=await db.query(
      "INSERT INTO dukkan_invoice_form_templates(store_id,kind,settings,updated_by) "+
      "VALUES($1,$2,$3::jsonb,$4) ON CONFLICT(store_id,kind) "+
      "DO UPDATE SET settings=EXCLUDED.settings,updated_by=EXCLUDED.updated_by,updated_at=NOW() "+
      "RETURNING settings,updated_at",
      [sid,kind,JSON.stringify(config),user(res)],
    );
    res.setHeader("Cache-Control","no-store");
    res.json({kind,template:resolveInvoiceForm(kind,saved.rows[0].settings),
      updatedAt:saved.rows[0].updated_at});
  }));
  // Read an immutable posted invoice amount from the user's authorized store.
  // The PDF renderer receives only the requested invoice and its product lines.
  // Cashiers may export sales documents only; purchases remain accountant-only.
  // Historical invoice snapshots from imported cari statements. These are
  // evidence of the source PDF, not newly posted invoices or GİB documents.
  app.get("/api/dukkan/stores/:storeId/invoices/archived/:importId/pdf-data",safe(async(req,res)=>{
    const sid=store(req),importId=id.parse(req.params.importId);
    const db=await ready();
    const row=await db.query(
      "SELECT ie.id,ie.store_id,ie.party_id,ie.document_no AS invoice_no,"+
      "ie.kind,ie.document_date AS issued_at,ie.source_description,ie.revision,"+
      "ie.source_page,b.source_filename,(e.debit+e.credit) AS grand_total,"+
      "NULL::numeric AS subtotal,NULL::numeric AS tax_total,"+
      "p.name AS party_name,p.tax_number AS party_tax_number,"+
      "p.phone AS party_phone,s.name AS store_name "+
      "FROM dukkan_cari_import_entries ie "+
      "JOIN dukkan_cari_entries e ON e.id=ie.entry_id AND e.store_id=ie.store_id AND e.party_id=ie.party_id "+
      "JOIN dukkan_cari_import_batches b ON b.id=ie.batch_id AND b.store_id=ie.store_id "+
      "JOIN dukkan_parties p ON p.id=ie.party_id AND p.store_id=ie.store_id "+
      "JOIN dukkan_stores s ON s.id=ie.store_id "+
      "WHERE ie.id=$1 AND ie.store_id=$2 AND ie.voided_at IS NULL AND ie.kind IN ('sale','purchase') LIMIT 1",
      [importId,sid]
    );
    if(!row.rowCount)return res.status(404).json({error:"Bu mağazaya ait arşiv fatura kaydı bulunamadı."});
    const document=row.rows[0];
    if(document.kind==="purchase")accountant(res);
    const details=await db.query(
      "SELECT l.id,l.product_id,l.product_name,l.quantity,l.unit,l.line_total,"+
      "COALESCE(l.discounted_unit_price,l.unit_price) AS unit_price,"+
      "NULL::numeric AS tax_rate,''::text AS sku "+
      "FROM dukkan_cari_import_lines l WHERE l.import_entry_id=$1 "+
      "ORDER BY l.line_position,l.id",[importId]
    );
    // Statement imports store only product names. A link chosen by the user
    // wins; otherwise resolve only a UNIQUE exact normalized catalog name.
    // Unmatched archive rows stay unresolved instead of displaying a false SKU.
    const catalog=await db.query(
      "SELECT id,name,sku,b2b_source_sku FROM dukkan_products WHERE store_id=$1 AND deleted_at IS NULL",
      [sid]
    );
    const archiveLines=resolveArchiveStockCodes(details.rows,catalog.rows);
    const type:InvoiceFormKind=document.kind==="purchase"?"purchase":"sale";
    const template=await db.query(
      "SELECT settings FROM dukkan_invoice_form_templates WHERE store_id=$1 AND kind=$2",
      [sid,type]
    );
    const canSeeBalance=["owner","manager","accountant"].includes(String(res.locals.dukkanRole));
    const balance=canSeeBalance?await db.query(
      "SELECT COALESCE(SUM(debit-credit),0) AS total FROM dukkan_cari_entries WHERE store_id=$1 AND party_id=$2",
      [sid,document.party_id]
    ):null;
    res.setHeader("Cache-Control","private,no-store");
    res.setHeader("X-Content-Type-Options","nosniff");
    const invoiceBalances=canSeeBalance?await invoicePrintBalances(db,sid,document.party_id,null,importId):{};
    res.json({
      invoice:{...document,party_balance:balance?.rows[0]?.total??null,...invoiceBalances},
      lines:archiveLines,
      template:resolveInvoiceFormForStore(type,template.rows[0]?.settings,document.store_name),
      importedArchive:true,officialInvoice:false,
      disclaimer:"Kaynak cari ekstresinden aktarılan arşiv belgesidir; resmî fatura, e-Fatura veya e-Arşiv değildir. KDV dağılımı kaynakta belirtilmiyorsa doğrulanamaz."
    });
  }));

  // SKU mapping is metadata on historical evidence. It MUST NOT change
  // inventory, VAT, cari balances or the imported source file.
  app.patch("/api/dukkan/stores/:storeId/invoices/archived/:importId/stock-codes",safe(async(req,res)=>{
    accountant(res);
    const payload=z.object({
      expectedRevision:z.coerce.number().int().nonnegative(),
      mappings:z.array(z.object({lineId:id,productId:id.nullable()})).max(200)
    }).parse(req.body);
    const sid=store(req),importId=id.parse(req.params.importId);
    const saved=await transaction(async c=>{
      const selected=await c.query(
        "SELECT * FROM dukkan_cari_import_entries WHERE store_id=$1 AND id=$2 FOR UPDATE",
        [sid,importId]
      );
      if(!selected.rowCount)
        throw Object.assign(new Error("Arşiv faturası bulunamadı"),{status:404});
      const invoice=selected.rows[0];
      if(invoice.voided_at||!["sale","purchase"].includes(invoice.kind))
        throw Object.assign(new Error("Sadece aktif alış veya satış arşivindeki stok kodları eşleştirilebilir"),{status:403});
      if(Number(invoice.revision)!==payload.expectedRevision)
        throw Object.assign(new Error("Arşiv faturası başka bir kullanıcı tarafından değiştirildi. Sayfayı yenileyin."),{status:409});
      const previous=await c.query(
        "SELECT id,product_id,product_name FROM dukkan_cari_import_lines WHERE import_entry_id=$1 ORDER BY id",
        [importId]
      );
      const available=new Set(previous.rows.map(row=>String(row.id)));
      if(new Set(payload.mappings.map(m=>m.lineId)).size!==payload.mappings.length ||
          payload.mappings.some(m=>!available.has(String(m.lineId))))
        throw Object.assign(new Error("Ürün kalemleri fatura ile uyuşmuyor"),{status:400});
      const productIds=[...new Set(payload.mappings.map(m=>m.productId).filter((n):n is number=>n!==null))];
      if(productIds.length){
        const found=await c.query(
          "SELECT id FROM dukkan_products WHERE store_id=$1 AND id=ANY($2::bigint[]) AND deleted_at IS NULL",
          [sid,productIds]
        );
        if(found.rowCount!==productIds.length)
          throw Object.assign(new Error("Seçilen stok kodlarından biri bu mağazaya ait değil"),{status:400});
      }
      for(const mapping of payload.mappings){
        await c.query(
          "UPDATE dukkan_cari_import_lines SET product_id=$3 WHERE import_entry_id=$1 AND id=$2",
          [importId,mapping.lineId,mapping.productId]
        );
      }
      const next=await c.query(
        "SELECT id,product_id,product_name FROM dukkan_cari_import_lines WHERE import_entry_id=$1 ORDER BY id",
        [importId]
      );
      const updated=await c.query(
        "UPDATE dukkan_cari_import_entries SET revision=revision+1,edited_at=NOW(),edited_by=$3 "+
        "WHERE store_id=$1 AND id=$2 RETURNING id,revision",
        [sid,importId,user(res)]
      );
      await c.query(
        "INSERT INTO dukkan_archive_invoice_audit(store_id,import_entry_id,action,previous_data,next_data,changed_by) "+
        "VALUES($1,$2,'edit',$3::jsonb,$4::jsonb,$5)",
        [sid,importId,JSON.stringify({skuMapping:previous.rows}),JSON.stringify({skuMapping:next.rows}),user(res)]
      );
      return updated.rows[0];
    });
    res.json(saved);
  }));
  // Archival sales are source-statement evidence, NOT posted inventory invoices.
  // A correction updates their existing cari entry; never post stock or KDV.
  app.patch("/api/dukkan/stores/:storeId/invoices/archived/:importId",safe(async(req,res)=>{
    accountant(res);
    const p=archivedSalesEditSchema.parse(req.body);
    const sid=store(req),importId=id.parse(req.params.importId);
    const saved=await transaction(c=>correctArchivedSalesInvoice(c,{
      storeId:sid,importId,actorId:user(res),expectedRevision:p.expectedRevision,
      action:"edit",changes:{date:p.date,amount:p.amount,description:p.description,lines:p.lines}
    }));
    res.json({id:saved.id,revision:saved.revision,invoice_no:saved.document_no});
  }));
  app.delete("/api/dukkan/stores/:storeId/invoices/archived/:importId",safe(async(req,res)=>{
    accountant(res);
    const p=deleteInvoiceSchema.parse(req.body);
    const sid=store(req),importId=id.parse(req.params.importId);
    const saved=await transaction(c=>correctArchivedSalesInvoice(c,{
      storeId:sid,importId,actorId:user(res),expectedRevision:p.expectedRevision,action:"delete"
    }));
    res.json({id:saved.id,invoice_no:saved.document_no,status:"voided"});
  }));
  
  app.get("/api/dukkan/stores/:storeId/invoices/:invoiceId/pdf-data",safe(async(req,res)=>{
    const sid=store(req),invoiceId=id.parse(req.params.invoiceId);
    const db=await ready();
    const invoice=await db.query(
      "SELECT i.id,i.store_id,i.party_id,i.invoice_no,i.kind,i.issued_at,i.issued_time,i.subtotal,i.tax_total,i.grand_total,i.status,i.revision,i.shipping_type,i.package_count,i.freight_company_id,i.freight_snapshot,i.shipping_cost_payer,i.shipping_cost_amount,COALESCE(NULLIF(i.shipping_carrier_name,''),NULLIF(to_jsonb(o)->'shipping_details'->>'carrier',''),NULLIF(to_jsonb(o)->'shipping_details'->>'companyName','')) AS shipping_carrier_name,i.b2b_order_id,i.source_document_no,p.name AS party_name,p.tax_number AS party_tax_number,p.phone AS party_phone,s.name AS store_name FROM dukkan_invoices i JOIN dukkan_parties p ON p.id=i.party_id AND p.store_id=i.store_id JOIN dukkan_stores s ON s.id=i.store_id LEFT JOIN b2b_orders o ON o.id::text=i.b2b_order_id WHERE i.id=$1 AND i.store_id=$2 AND i.status='posted'",
      [invoiceId,sid]
    );
    if(!invoice.rowCount)return res.status(404).json({error:"Bu mağazada fatura bulunamadı"});
    const doc=invoice.rows[0];
    const purchaseDocument=["purchase","purchase_return"].includes(doc.kind);
    if(!purchaseDocument&&!["sale","sale_return"].includes(doc.kind))
      return res.status(400).json({error:"Desteklenmeyen belge türü"});
    if(purchaseDocument)accountant(res);
    const lines=await db.query(
      "SELECT l.id,l.product_id,l.quantity,l.unit_price,l.tax_rate,l.line_total,COALESCE(NULLIF(p.b2b_source_sku,''),p.sku) AS sku,p.name AS product_name,p.unit FROM dukkan_invoice_lines l JOIN dukkan_products p ON p.id=l.product_id AND p.store_id=$2 WHERE l.invoice_id=$1 ORDER BY l.id",
      [invoiceId,sid]
    );
    res.setHeader("Cache-Control","private, no-store");
    res.setHeader("X-Content-Type-Options","nosniff");
    const templateKind:InvoiceFormKind=purchaseDocument?"purchase":"sale";
    const templateRows=await db.query(
      "SELECT settings FROM dukkan_invoice_form_templates WHERE store_id=$1 AND kind=$2",
      [sid,templateKind],
    );
    const canShowBalance=["owner","manager","accountant"].includes(String(res.locals.dukkanRole));
    const balance=canShowBalance?await db.query(
      "SELECT COALESCE(SUM(debit-credit),0) AS total FROM dukkan_cari_entries "+
      "WHERE store_id=$1 AND party_id=$2",
      [sid,doc.party_id],
    ):null;
    const invoiceBalances=canShowBalance?await invoicePrintBalances(db,sid,doc.party_id,invoiceId,null):{};
    res.json({invoice:{...doc,party_balance:balance?.rows[0]?.total??null,...invoiceBalances},lines:lines.rows,
      template:resolveInvoiceFormForStore(templateKind,templateRows.rows[0]?.settings,doc.store_name),
      officialInvoice:false,
      disclaimer:"Dahili ön muhasebe belgesidir; GİB e-Fatura veya e-Arşiv yerine geçmez."});
  }));

  // Shipment metadata is separate from accounting and never changes posted totals.
  app.get("/api/dukkan/stores/:storeId/shipping-types",safe(async(req,res)=>{
    const db=await ready();
    const result=await db.query("SELECT DISTINCT shipping_type FROM dukkan_invoices WHERE store_id=$1 AND shipping_type IS NOT NULL AND shipping_type<>'' AND status='posted' ORDER BY shipping_type",[store(req)]);
    res.json(result.rows.map(row=>row.shipping_type));
  }));
  app.get("/api/dukkan/stores/:storeId/invoices/:invoiceId/shipping-label",safe(async(req,res)=>{
    const sid=store(req),invoiceId=id.parse(req.params.invoiceId),db=await ready();
    const result=await db.query("SELECT i.invoice_no,i.kind,i.shipping_type,i.package_count,i.freight_snapshot,i.shipping_carrier_name,i.party_id,s.name AS store_name,p.name AS party_name,p.address,p.district,p.city,p.shipping_address AS cari_shipping_address,p.shipping_city AS cari_shipping_city,p.shipping_district AS cari_shipping_district,p.phone,p.mobile_number,p.phone_secondary,p.contact_primary,o.user_id AS order_user_id,o.shipping_method,o.shipping_address,o.shipping_details,o.billing_details FROM dukkan_invoices i JOIN dukkan_stores s ON s.id=i.store_id JOIN dukkan_parties p ON p.store_id=i.store_id AND p.id=i.party_id LEFT JOIN b2b_orders o ON o.id::text=i.b2b_order_id WHERE i.store_id=$1 AND i.id=$2 AND i.status='posted'",[sid,invoiceId]);
    if(!result.rowCount)return res.status(404).json({error:"Fatura bulunamadı."});
    const doc=result.rows[0];
    if(["purchase","purchase_return"].includes(doc.kind))accountant(res);
    // Manual sales may prepare a shipment printout without revising the posted invoice.
    if(!doc.shipping_type&&doc.kind!=="sale")return res.status(400).json({error:"Bu faturada gönderim tipi seçilmemiş."});
    const templates=await db.query("SELECT kind,settings FROM dukkan_invoice_form_templates WHERE store_id=$1",[sid]);
    const sale=resolveInvoiceFormForStore("sale",templates.rows.find(r=>r.kind==="sale")?.settings,doc.store_name);
    const purchase=resolveInvoiceFormForStore("purchase",templates.rows.find(r=>r.kind==="purchase")?.settings,doc.store_name);
    const isPurchase=doc.kind==="purchase"||doc.kind==="purchase_return";
    const config=isPurchase?purchase:sale;
    const company={name:config.companyName||sale.companyName||doc.store_name,address:config.companyAddress||sale.companyAddress,phone:config.companyPhone||sale.companyPhone,contact:config.warehouseContact||""};
    // The order's delivery snapshot is authoritative for a B2B shipment.
    // Older orders and ordinary linked caris may fall back to a unique saved address.
    let party=resolveShippingParty(doc);
    let region=resolveShippingRegion(doc);
    if(!hasShippingStreet(doc)&&doc.kind==="sale"&&!party.address){
      const available=await db.query("SELECT to_regclass('public.b2b_addresses') IS NOT NULL AS available");
      if(available.rows[0]?.available){
        const address=await db.query(`WITH candidates AS (
          SELECT $3::integer AS user_id WHERE $3::integer IS NOT NULL
          UNION
          SELECT l.user_id FROM dukkan_b2b_party_links l WHERE $3::integer IS NULL AND l.store_id=$1 AND l.party_id=$2
        ), chosen_user AS (SELECT MIN(user_id) AS user_id FROM candidates HAVING COUNT(*)=1),
        addresses AS (
          SELECT a.*,COUNT(*) OVER() AS address_count,COUNT(*) FILTER(WHERE is_default) OVER() AS default_count
          FROM b2b_addresses a JOIN chosen_user u ON u.user_id=a.user_id
          WHERE NULLIF(BTRIM(a.address_line),'') IS NOT NULL
        )
        SELECT recipient,phone,address_line,district,city,postal_code FROM addresses
        WHERE address_count=1 OR (is_default AND default_count=1) LIMIT 1`,[sid,doc.party_id,doc.order_user_id||null]);
        party=resolveShippingParty(doc,address.rows[0]);
        region=resolveShippingRegion(doc,address.rows[0]);
      }
    }
    const outbound=doc.kind==="sale"||doc.kind==="purchase_return";
    res.setHeader("Cache-Control","private, no-store");
    res.json({invoiceNo:String(doc.invoice_no),shippingType:doc.shipping_type||"",packageCount:doc.package_count==null?null:Number(doc.package_count),storeName:doc.store_name,companyEmail:config.companyEmail||sale.companyEmail||"",receiverRegion:outbound?region:{city:"",district:""},...resolveFreightContact(doc),...(doc.shipping_carrier_name&&!doc.freight_snapshot?.name?{freightName:doc.shipping_carrier_name}:{}),sender:outbound?company:party,receiver:outbound?party:company});
  }));
  app.get("/api/dukkan/stores/:storeId/report/shipping-expenses",safe(async(req,res)=>{
    accountant(res);
    const db=await ready();
    const rows=await db.query("SELECT i.id AS invoice_id,i.invoice_no,i.issued_at,i.shipping_type,i.shipping_cost_amount AS amount,'Nakliye' AS category,CASE WHEN d.id IS NULL THEN 'Belge gerekli' WHEN d.linked_amount<>i.shipping_cost_amount THEN 'Tutar değişti · belge kontrolü gerekli' ELSE 'Belge eklendi · muhasebeci kontrolü gerekli' END AS document_status,d.id AS document_id,d.document_no,d.document_date,d.supplier_name,CASE WHEN c.complete THEN ROUND(i.subtotal-c.product_cost,2) END AS gross_margin,CASE WHEN c.complete THEN ROUND(i.subtotal-c.product_cost-i.shipping_cost_amount,2) END AS margin_after_shipping FROM dukkan_invoices i LEFT JOIN LATERAL (SELECT COUNT(*)>0 AND COUNT(*)=COUNT(recorded_unit_cost) AS complete,SUM(quantity*recorded_unit_cost) AS product_cost FROM dukkan_invoice_lines WHERE invoice_id=i.id) c ON TRUE LEFT JOIN LATERAL (SELECT id,document_no,document_date,supplier_name,linked_amount FROM dukkan_shipping_expense_documents WHERE store_id=i.store_id AND invoice_id=i.id ORDER BY (linked_amount=i.shipping_cost_amount) DESC,id DESC LIMIT 1) d ON TRUE WHERE i.store_id=$1 AND i.kind='sale' AND i.status='posted' AND i.shipping_cost_payer='company' ORDER BY i.issued_at DESC,i.id DESC",[store(req)]);
    res.setHeader("Cache-Control","private, no-store");
    res.json(rows.rows);
  }));
  // Supporting document is immutable evidence, never an automatic formal tax posting.
  app.post("/api/dukkan/stores/:storeId/invoices/:invoiceId/shipping-expense-document",safe(async(req,res)=>{
    accountant(res);
    const sid=store(req),invoiceId=id.parse(req.params.invoiceId);
    const payload=z.object({documentNo:z.string().trim().min(1).max(100),documentDate:z.string().refine(isDailyReportDate,"Geçerli belge tarihi girin."),supplierName:z.string().trim().min(1).max(200),pdf:z.string().min(8).max(6990510).regex(/^[A-Za-z0-9+/]+={0,2}$/)}).parse(req.body);
    const bytes=Buffer.from(payload.pdf,"base64");
    if(bytes.length>5*1024*1024||bytes.subarray(0,5).toString("ascii")!=="%PDF-")throw Object.assign(Error("En fazla 5 MB boyutunda geçerli bir PDF belge yükleyin."),{status:422});
    const result=await transaction(async c=>{
      const sale=(await c.query("SELECT shipping_cost_amount FROM dukkan_invoices WHERE store_id=$1 AND id=$2 AND kind='sale' AND status='posted' AND shipping_cost_payer='company' FOR UPDATE",[sid,invoiceId])).rows[0];
      if(!sale)throw Object.assign(Error("Çalışkan tarafından karşılanan aktif nakliye gideri bulunamadı."),{status:404});
      const hash=documentSha256(bytes);
      const inserted=await c.query("INSERT INTO dukkan_shipping_expense_documents(store_id,invoice_id,document_no,document_date,supplier_name,linked_amount,sha256,pdf,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT(store_id,invoice_id,sha256,linked_amount) DO NOTHING RETURNING id",[sid,invoiceId,payload.documentNo,payload.documentDate,payload.supplierName,sale.shipping_cost_amount,hash,bytes,user(res)]);
      return inserted.rows[0]??(await c.query("SELECT id FROM dukkan_shipping_expense_documents WHERE store_id=$1 AND invoice_id=$2 AND sha256=$3 AND linked_amount=$4",[sid,invoiceId,hash,sale.shipping_cost_amount])).rows[0];
    });
    res.setHeader("Cache-Control","private, no-store");res.status(201).json(result);
  }));
  app.get("/api/dukkan/stores/:storeId/invoices/:invoiceId/shipping-expense-document/:documentId",safe(async(req,res)=>{
    accountant(res);
    const db=await ready(),row=(await db.query("SELECT pdf FROM dukkan_shipping_expense_documents WHERE store_id=$1 AND invoice_id=$2 AND id=$3",[store(req),id.parse(req.params.invoiceId),id.parse(req.params.documentId)])).rows[0];
    if(!row)return res.status(404).json({error:"Nakliye gider belgesi bulunamadı."});
    res.setHeader("Cache-Control","private, no-store");res.setHeader("X-Content-Type-Options","nosniff");res.setHeader("Content-Disposition","attachment; filename=nakliye-gider-belgesi.pdf");res.type("application/pdf").send(row.pdf);
  }));
  // Posted purchase and sales revisions require accountant privileges; archival corrections use separate routes.
  app.patch("/api/dukkan/stores/:storeId/invoices/:invoiceId",safe(async(req,res)=>{
    accountant(res);
    const p=salesEditSchema.parse(req.body);
    const sid=store(req),invoiceId=id.parse(req.params.invoiceId);
    const result=await transaction(c=>reviseDukkanSalesInvoice(c,{
      storeId:sid,invoiceId,actorId:user(res),action:"edit",expectedRevision:p.expectedRevision,
      payload:{partyId:p.partyId,date:p.date,time:p.time,kind:p.kind,lines:p.lines,shippingType:p.shippingType,packageCount:p.packageCount,freightCompanyId:p.freightCompanyId,shippingCostPayer:p.shippingCostPayer,shippingCostAmount:p.shippingCostAmount,shippingCarrierName:p.shippingCarrierName}
    }));
    res.json(result);
  }));
  app.delete("/api/dukkan/stores/:storeId/invoices/:invoiceId",safe(async(req,res)=>{
    accountant(res);
    const p=deleteInvoiceSchema.parse(req.body);
    const sid=store(req),invoiceId=id.parse(req.params.invoiceId);
    const result=await transaction(c=>reviseDukkanSalesInvoice(c,{
      storeId:sid,invoiceId,actorId:user(res),action:"delete",expectedRevision:p.expectedRevision
    }));
    res.json({id:result.id,invoice_no:result.invoice_no,status:result.status});
  }));

  const b2bAccounting=(res:Response)=>{if(!res.locals.dukkanAdmin)deny("B2B yönetici yetkisi gerekiyor");accountant(res);};
  app.get("/api/dukkan/stores/:storeId/b2b-orders",safe(async(req,res)=>{
    if(!res.locals.dukkanAdmin)deny("B2B yönetici yetkisi gerekiyor");
    res.setHeader("Cache-Control","private,no-store");
    const db=await ready();await ensureB2BFulfillmentSchema();
    res.json(await listB2BSalesOrders(db,store(req),String(req.query.q||"")));
  }));
  app.get("/api/dukkan/stores/:storeId/b2b-orders/:orderId/shipping-label",safe(async(req,res)=>{
    if(!res.locals.dukkanAdmin)deny("B2B yönetici yetkisi gerekiyor");
    res.setHeader("Cache-Control","private,no-store");
    const db=await ready();await ensureB2BFulfillmentSchema();
    res.json(await b2bOrderShippingLabel(db,store(req),String(req.params.orderId)));
  }));
  app.get("/api/dukkan/stores/:storeId/b2b-orders/:orderId/invoice",safe(async(req,res)=>{
    b2bAccounting(res);res.setHeader("Cache-Control","private,no-store");
    const db=await ready();await syncB2BCustomersIfDue(db,store(req)).catch(error=>console.error("B2B customer refresh failed",error instanceof Error?error.message:"unknown"));
    res.json(await previewB2BInvoice(db,store(req),String(req.params.orderId)));
  }));
  app.post("/api/dukkan/stores/:storeId/b2b-orders/:orderId/invoice",safe(async(req,res)=>{
    b2bAccounting(res);
    const p=z.object({partyId:id,taxRates:z.array(z.union([z.literal(0),z.literal(1),z.literal(10),z.literal(20)])).min(1).max(200),stockMode:z.enum(["already_applied","deduct"]),confirmed:z.literal(true),date:z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),shippingType:z.string().trim().max(80).optional(),packageCount:z.number().int().positive().max(999999).nullable().optional(),shippingCostPayer:z.unknown().optional(),shippingCostAmount:z.unknown().optional(),shippingCarrierName:z.unknown().optional()}).parse(req.body);
    const result=await transaction(c=>postB2BInvoice(c,store(req),String(req.params.orderId),user(res),p));
    res.status(201).json(result);
  }));
  app.post("/api/dukkan/stores/:storeId/b2b-orders/:orderId/deduct-stock",safe(async(req,res)=>{
    b2bAccounting(res);
    res.json(await transaction(c=>deductApprovedOrderStock(c,store(req),String(req.params.orderId),user(res))));
  }));
  app.get("/api/dukkan/stores/:storeId/b2b-returns",safe(async(req,res)=>{
    b2bAccounting(res);res.setHeader("Cache-Control","private,no-store");
    res.json(await listB2BReturnReceipts(await ready(),store(req)));
  }));
  app.get("/api/dukkan/stores/:storeId/b2b-returns/:returnId",safe(async(req,res)=>{
    b2bAccounting(res);res.setHeader("Cache-Control","private,no-store");
    res.json(await previewB2BReturn(await ready(),store(req),String(req.params.returnId)));
  }));
  app.post("/api/dukkan/stores/:storeId/b2b-returns/:returnId/receive",safe(async(req,res)=>{
    b2bAccounting(res);
    const p=z.object({confirmed:z.literal(true),lines:z.array(z.object({productId:id,quantity:z.number().int().positive().max(999999999)})).min(1).max(200)}).parse(req.body);
    const result=await transaction(c=>receiveB2BReturn(c,store(req),String(req.params.returnId),user(res),p));
    res.status(201).json(result);
  }));

  app.get("/api/dukkan/stores/:storeId/sales-drafts",safe(async(req,res)=>{
    res.setHeader("Cache-Control","private,no-store");
    const kind=z.enum(['sale','purchase']).default('sale').parse(req.query.kind);if(kind==='purchase')accountant(res);
    return res.json(await listSalesDrafts(await ready(),store(req),kind));
  }));
  app.post("/api/dukkan/stores/:storeId/sales-drafts",safe(async(req,res)=>{
    const data=draftSchema.parse(req.body);if(data.kind==='purchase')accountant(res);
    return res.status(201).json(await transaction(c=>saveSalesDraft(c,store(req),user(res),data)));
  }));
  app.patch("/api/dukkan/stores/:storeId/sales-drafts/:draftId",safe(async(req,res)=>{
    const id=draftIdSchema.parse(req.params.draftId),data=draftSchema.extend({revision:z.number().int().nonnegative()}).parse(req.body);
    if(data.kind==='purchase')accountant(res);
    return res.json(await transaction(c=>saveSalesDraft(c,store(req),user(res),data,id,data.revision)));
  }));
  app.delete("/api/dukkan/stores/:storeId/sales-drafts/:draftId",safe(async(req,res)=>{
    const id=draftIdSchema.parse(req.params.draftId),data=z.object({revision:z.number().int().nonnegative(),kind:z.enum(['sale','purchase']).default('sale')}).parse(req.body);
    if(data.kind==='purchase')accountant(res);
    return res.json(await transaction(c=>discardSalesDraft(c,store(req),user(res),id,data.revision,data.kind)));
  }));

  app.post("/api/dukkan/stores/:storeId/invoices",safe(async(req,res)=>{
    const p=docSchema.parse(req.body);
    if(p.kind!=="sale")accountant(res);const sid=store(req);
    const imported=Boolean(p.sourceDocumentSha256);
    const draftPosting=z.object({draftId:draftIdSchema.optional(),draftRevision:z.number().int().nonnegative().optional()}).parse(req.body);
    if(draftPosting.draftId&&(imported||!["sale","purchase"].includes(p.kind)||draftPosting.draftRevision===undefined||p.requestKey!==draftPosting.draftId))throw Object.assign(new Error("Geçersiz taslak fatura işlemi."),{status:422});
    if(imported&&(p.kind!=="sale"||!p.date||!p.sourceDocumentNumber||p.expectedTotal===undefined))
      throw Object.assign(new Error("Belge tarihi, numarası ve onaylanan toplam ile satış kaydı gereklidir."),{status:422});
    const hash=p.sourceDocumentSha256;
    const requestKey=hash?hash.slice(0,8)+"-"+hash.slice(8,12)+"-4"+hash.slice(13,16)+"-a"+hash.slice(17,20)+"-"+hash.slice(20,32):p.requestKey;
    const invoice=await transaction(async c=>{
      let draftFreight:any;
      if(draftPosting.draftId){const locked=await lockDraftForPosting(c,sid,draftPosting.draftId,draftPosting.draftRevision!,p);if(locked.existing)return locked.existing;draftFreight=locked.freight;}
      if(imported)await c.query("SELECT pg_advisory_xact_lock(hashtext($1))",["dukkan-sale-import:"+sid+":"+requestKey]);
      const duplicate=await c.query("SELECT * FROM dukkan_invoices WHERE store_id=$1 AND request_key=$2",[sid,requestKey]);
      if(duplicate.rowCount){
        const previous=duplicate.rows[0];
        if(draftPosting.draftId)throw Object.assign(new Error("Taslak işlem anahtarı mevcut bir faturada kullanılmış."),{status:409});
        if(imported){
          if(String(previous.party_id)!==String(p.partyId)||previous.kind!=="sale"||previous.status!=="posted")
            throw Object.assign(new Error("Bu belge daha önce farklı bir cari veya iptal edilmiş fatura için kullanılmış."),{status:409});
          return {...previous,alreadyImported:true};
        }
        return previous;
      }
      if(imported){
        await c.query("SELECT pg_advisory_xact_lock(hashtext($1))",["dukkan-sale-doc:"+sid+":"+p.partyId+":"+p.sourceDocumentNumber]);
        const existing=await c.query("SELECT id FROM dukkan_invoices WHERE store_id=$1 AND party_id=$2 AND kind='sale' AND status='posted' AND (invoice_no=$3 OR source_document_no=$3) UNION ALL SELECT id FROM dukkan_cari_import_entries WHERE store_id=$1 AND party_id=$2 AND kind='sale' AND document_no=$3 AND voided_at IS NULL LIMIT 1",[sid,p.partyId,p.sourceDocumentNumber]);
        if(existing.rowCount)throw Object.assign(new Error("Bu belge numarası seçilen carinin satış veya arşiv kayıtlarında zaten var."),{status:409});
      }
      await exists(c,"dukkan_parties",sid,p.partyId);
      // Invoice line values are calculated only on the server.
      const lines=p.lines.map(l=>{
        const net=money(l.quantity*money(l.unitPrice));
        const vat=money(net*l.taxRate/100);
        return {...l,net,vat,total:money(net+vat)};
      });
      const subtotal=money(lines.reduce((s,l)=>s+l.net,0));
      const taxTotal=money(lines.reduce((s,l)=>s+l.vat,0));
      const grandTotal=money(subtotal+taxTotal);
      if(imported&&Math.round(grandTotal*100)!==Math.round(p.expectedTotal!*100))throw Object.assign(new Error("Fiş toplamı ile hesaplanan satış toplamı eşleşmiyor."),{status:422});
      if(!imported&&p.kind==="sale"&&isFreight(p.shippingType)&&p.freightCompanyId===null)throw Object.assign(Error("Gönderim için kayıtlı ambar firması seçin."),{status:400});
      const freight=await resolveFreightSelection(c,sid,p.kind,p.shippingType,p.freightCompanyId,draftFreight);
      const shippingCost=normalizeShippingCost(p.kind,p.shippingType,p,{required:!imported});
      const carrier=normalizeShippingCarrier(p.kind,p.shippingType,p.shippingCarrierName);
      const inserted=await c.query("INSERT INTO dukkan_invoices(store_id,party_id,kind,invoice_no,issued_at,subtotal,tax_total,grand_total,request_key,created_by,shipping_type,source_document_no,issued_time,package_count,freight_company_id,freight_snapshot,shipping_cost_payer,shipping_cost_amount,shipping_carrier_name) VALUES($1,$2,$3,nextval('dukkan_invoice_number_seq')::text,COALESCE($4::date,CASE WHEN $3 IN ('purchase','purchase_return') THEN (NOW() AT TIME ZONE 'Europe/Istanbul')::date ELSE CURRENT_DATE END),$5,$6,$7,$8,$9,$10,$11,CASE WHEN $3 IN ('purchase','purchase_return') THEN COALESCE($12::time,CASE WHEN $4::date IS NULL OR $4::date=(NOW() AT TIME ZONE 'Europe/Istanbul')::date THEN date_trunc('minute',NOW() AT TIME ZONE 'Europe/Istanbul')::time END) ELSE NULL END, $13,$14,$15::jsonb,$16,$17,$18) RETURNING *",[sid,p.partyId,p.kind,p.date||null,subtotal,taxTotal,grandTotal,requestKey,user(res),p.shippingType||null,imported?p.sourceDocumentNumber:null,p.time||null,p.shippingType?p.packageCount??null:null,freight.id,JSON.stringify(freight.snapshot),shippingCost.payer,shippingCost.amount,carrier]);
      const doc=inserted.rows[0];
      const sign=(p.kind==="purchase" || p.kind==="sale_return")?1:-1;
      for(const l of lines){
        const updated=await c.query("UPDATE dukkan_products SET stock=stock+$3 WHERE store_id=$1 AND id=$2 AND deleted_at IS NULL AND archived_at IS NULL AND ($4::boolean OR $3::numeric>=0 OR stock+$3>=0) RETURNING id,purchase_price",[sid,l.productId,sign*l.quantity,p.kind==="sale"]);
        if(!updated.rowCount) throw Object.assign(new Error(p.kind==="sale"?"Ürün bu mağazada bulunamadı veya aktif değil: "+l.productId:"Ürün aktif değil veya alış iadesi için stok yetersiz: "+l.productId),{status:409});
        await c.query("INSERT INTO dukkan_invoice_lines(invoice_id,product_id,quantity,unit_price,tax_rate,line_total,recorded_unit_cost) VALUES($1,$2,$3,$4,$5,$6,$7)",[doc.id,l.productId,l.quantity,money(l.unitPrice),l.taxRate,l.total,p.kind==="sale"&&!imported&&Number(updated.rows[0]?.purchase_price)>0?updated.rows[0].purchase_price:null]);
        await c.query("INSERT INTO dukkan_stock_movements(store_id,product_id,delta,reason,invoice_id,created_by) VALUES($1,$2,$3,$4,$5,$6)",[sid,l.productId,sign*l.quantity,p.kind,doc.id,user(res)]);
      }
      const debit=p.kind==="sale" || p.kind==="purchase_return" ? grandTotal : 0;
      const credit=p.kind==="purchase" || p.kind==="sale_return" ? grandTotal : 0;
      await c.query("INSERT INTO dukkan_cari_entries(store_id,party_id,debit,credit,description,invoice_id) VALUES($1,$2,$3,$4,$5,$6)",[sid,p.partyId,debit,credit,p.kind+" "+doc.invoice_no,doc.id]);
      if(draftPosting.draftId)await markDraftPosted(c,sid,draftPosting.draftId,doc.id,user(res));
      return doc;
    });
    res.status(201).json(invoice);
  }));
  app.post("/api/dukkan/stores/:storeId/orders",safe(async(req,res)=>{
    const p=orderSchema.parse(req.body);
    if(p.kind!=="sale")accountant(res);const sid=store(req);
    const result=await transaction(async c=>{
      await exists(c,"dukkan_parties",sid,p.partyId);
      const row=await c.query("INSERT INTO dukkan_orders(store_id,party_id,kind,order_no,created_by) VALUES($1,$2,$3,$4,$5) RETURNING *",[sid,p.partyId,p.kind,p.number,user(res)]);
      for(const l of p.lines){await exists(c,"dukkan_products",sid,l.productId);await c.query("INSERT INTO dukkan_order_lines(order_id,product_id,quantity,unit_price) VALUES($1,$2,$3,$4)",[row.rows[0].id,l.productId,l.quantity,money(l.unitPrice)]);}
      return row.rows[0];
    });res.status(201).json(result);
  }));
  app.post("/api/dukkan/stores/:storeId/banks",safe(async(req,res)=>{
    accountant(res);
    const p=z.object({name:string,iban:z.string().max(34).optional()}).parse(req.body);
    const db=await ready();const r=await db.query("INSERT INTO dukkan_banks(store_id,name,iban) VALUES($1,$2,$3) RETURNING *",[store(req),p.name,p.iban||null]);res.status(201).json(r.rows[0]);
  }));
  app.post("/api/dukkan/stores/:storeId/bank-movements",safe(async(req,res)=>{
    accountant(res);
    const p=z.object({bankId:id,type:z.enum(["deposit","withdrawal"]),amount, note:z.string().max(500).optional()}).parse(req.body);
    const sid=store(req);const result=await transaction(async c=>{
      await exists(c,"dukkan_banks",sid,p.bankId);
      const signed=p.type==="deposit"?money(p.amount):-money(p.amount);
      const r=await c.query("INSERT INTO dukkan_bank_movements(store_id,bank_id,amount,type,note,created_by) VALUES($1,$2,$3,$4,$5,$6) RETURNING *",[sid,p.bankId,signed,p.type,p.note||null,user(res)]);return r.rows[0];
    });res.status(201).json(result);
  }));
  app.post("/api/dukkan/stores/:storeId/payments",safe(async(req,res)=>{
    const p=z.object({partyId:id,direction:z.enum(["collection","payment"]),method:z.enum(["cash","bank"]),bankId:id.optional(),amount,note:z.string().max(500).optional()}).parse(req.body);
    if (p.method==="bank"&&!p.bankId) return res.status(400).json({error:"Banka seçmelisiniz"});
    if(p.direction==="payment" || (res.locals.dukkanRole==="cashier" && p.method==="bank"))accountant(res);
    const sid=store(req);
    const result=await transaction(async c=>{
      await exists(c,"dukkan_parties",sid,p.partyId);
      if(p.bankId)await exists(c,"dukkan_banks",sid,p.bankId);
      const pay=await c.query("INSERT INTO dukkan_payments(store_id,party_id,direction,method,bank_id,amount,note,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *",[sid,p.partyId,p.direction,p.method,p.method==="bank"?p.bankId:null,money(p.amount),p.note||null,user(res)]);
      const row=pay.rows[0];
      await c.query("INSERT INTO dukkan_cari_entries(store_id,party_id,debit,credit,description,payment_id) VALUES($1,$2,$3,$4,$5,$6)",[sid,p.partyId,p.direction==="payment"?money(p.amount):0,p.direction==="collection"?money(p.amount):0,p.direction,row.id]);
      if(p.method==="bank"){
        await c.query("INSERT INTO dukkan_bank_movements(store_id,bank_id,amount,type,note,payment_id,created_by) VALUES($1,$2,$3,$4,$5,$6,$7)",[sid,p.bankId,p.direction==="collection"?money(p.amount):-money(p.amount),p.direction,p.note||null,row.id,user(res)]);
      }
      return row;
    });res.status(201).json(result);
  }));
  app.post("/api/dukkan/stores/:storeId/instruments",safe(async(req,res)=>{
    accountant(res);
    const p=z.object({partyId:id,kind:z.enum(["cheque","promissory"]),direction:z.enum(["received","issued"]),number:string,amount,dueDate:z.string().regex(/^\d{4}-\d{2}-\d{2}$/),date:z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),note:z.string().max(500).optional()}).parse(req.body);
    const sid=store(req);
    const result=await transaction(async c=>{
      await exists(c,"dukkan_parties",sid,p.partyId);
      const r=await c.query("INSERT INTO dukkan_instruments(store_id,party_id,kind,direction,document_no,amount,due_date,note,issued_on) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *",[sid,p.partyId,p.kind,p.direction,p.number,money(p.amount),p.dueDate,p.note||null,p.date||null]);return r.rows[0];
    });res.status(201).json(result);
  }));
  app.patch("/api/dukkan/stores/:storeId/instruments/:instrumentId",safe(async(req,res)=>{
    accountant(res);
    const p=z.object({status:z.enum(["pending","settled","bounced","cancelled"])}).parse(req.body);
    const db=await ready();
    const r=await db.query("UPDATE dukkan_instruments SET status=$3 WHERE store_id=$1 AND id=$2 AND status='pending' RETURNING *",[store(req),id.parse(req.params.instrumentId),p.status]);
    if(!r.rowCount)return res.status(409).json({error:"Kayıt bulunamadı veya daha önce sonuçlandırıldı"});
    // Settlement marking tracks the document only; collection/payment is a separate posting.
    res.json(r.rows[0]);
  }));
  // Start the idempotent catalog import when the server boots. It must not
  // depend on a manager visiting Products before products become available.
  void ready().catch(error=>console.error("Dukkan catalog startup sync failed:",error));
}
