// Mirrors EDM official documents linked to a B2B order into the customer's
// account. Internal Dükkan sales documents are not GİB invoices, so production
// does not show them there (see mirrorDukkan). Each mirrored invoice keeps its
// PDF in b2b_invoice_files, so the storefront and the mobile app can serve it
// with the existing /api/b2b/invoices/:id/file route. Invoices issued after the
// first run raise one invoice_issued notification (inbox + Expo push).
import { createHash } from "node:crypto";
import { B2B_INVOICE_AUTO_SCHEMA_SQL } from "./b2b-order-reference-schema";

type Row = Record<string, any>;
export type SyncDb = { query: (sql: string, params?: unknown[]) => Promise<{ rows: Row[]; rowCount?: number | null }> };
export type DukkanPdfData = { invoice: Row; lines: Row[]; template: unknown; officialInvoice: false; disclaimer: string };
export type InvoiceSyncDeps = {
  db: SyncDb;
  /** Collect the data a Dükkan sales invoice PDF is drawn from. */
  dukkanData: (db: SyncDb, storeId: number, invoiceId: number) => Promise<DukkanPdfData | null>;
  renderDukkan: (data: DukkanPdfData) => Promise<Buffer>;
  notify: (userId: number, vars: Record<string, string>, dedupe: string) => Promise<unknown>;
  log?: (message: string, error?: unknown) => void;
  /** Also list internal Dükkan sales documents. Off in production: customers see
   * official invoices only, and previously mirrored internal rows are removed. */
  mirrorDukkan?: boolean;
  /** Most PDFs rendered per run; the rest follow on the next runs. */
  renderLimit?: number;
};

const NOTIFY_WINDOW_MS = 2 * 24 * 60 * 60 * 1000;
const maxPdfBytes = 5 * 1024 * 1024;
const sha = (value: Buffer | string) => createHash("sha256").update(value).digest("hex");
const isPdf = (bytes: unknown): bytes is Buffer =>
  bytes instanceof Uint8Array && bytes.length > 100 && bytes.length <= maxPdfBytes &&
  Buffer.from(bytes.subarray(0, 5)).toString() === "%PDF-";
const safeName = (value: unknown) => String(value ?? "").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 70) || "fatura";
const money = (value: unknown) => Number(value || 0).toLocaleString("tr-TR", { style: "currency", currency: "TRY" });
const trDate = (value: unknown) => {
  const d = value instanceof Date ? value : new Date(String(value ?? ""));
  return Number.isFinite(d.getTime()) ? d.toLocaleDateString("tr-TR", { timeZone: "Europe/Istanbul" }) : "";
};

/** Dükkan sales invoices that belong to exactly one B2B account. An invoice
 * made from a B2B order belongs to that order's account; any other invoice
 * belongs to the account linked to its cari, if only one account is linked. */
export const DUKKAN_SOURCE_SQL = `
  SELECT i.id::text AS ref,i.id AS invoice_id,i.store_id,i.invoice_no,i.issued_at::text AS issued_on,
    i.grand_total::text AS total,COALESCE(i.revision,0)::text AS revision,i.created_at,
    CASE WHEN ou.id IS NOT NULL THEN o.order_number END AS order_number,
    COALESCE(ou.id,lu.user_id)::int AS user_id
  FROM dukkan_invoices i
  LEFT JOIN b2b_orders o ON i.b2b_order_id IS NOT NULL AND o.id::text=i.b2b_order_id
  LEFT JOIN users ou ON ou.id=o.user_id AND ou.role='b2b_customer'
  LEFT JOIN LATERAL (
    SELECT MIN(l.user_id) AS user_id,COUNT(*) AS n FROM dukkan_b2b_party_links l
    JOIN users u ON u.id=l.user_id AND u.role='b2b_customer'
    WHERE l.store_id=i.store_id AND l.party_id=i.party_id) lu ON TRUE
  WHERE i.kind='sale' AND i.status='posted'
    AND (ou.id IS NOT NULL OR (i.b2b_order_id IS NULL AND lu.n=1))`;

export const EDM_SOURCE_SQL = `
  SELECT l.order_id AS ref,l.invoice_number AS invoice_no,l.archive,l.linked_at AS created_at,
    o.order_number,COALESCE(ROUND(d.total_minor::numeric/100,2),o.total_amount)::text AS total,u.id::int AS user_id,l.pdf
  FROM edm_b2b_official_links l
  LEFT JOIN edm_official_drafts d ON d.id=l.draft_id
  JOIN b2b_orders o ON o.id::text=l.order_id
  JOIN users u ON u.id=o.user_id AND u.role='b2b_customer'`;

// The DDL takes exclusive locks, so it runs once per process, not on every sync.
const prepared = new WeakSet<object>();
export async function ensureInvoiceSyncSchema(db: SyncDb) {
  if (prepared.has(db)) return;
  await db.query(B2B_INVOICE_AUTO_SCHEMA_SQL);
  await db.query(`CREATE TABLE IF NOT EXISTS b2b_invoice_sync_state(
    id INTEGER PRIMARY KEY CHECK(id=1),baseline_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`);
  // Invoices that existed before the first run are added without a notification.
  await db.query("INSERT INTO b2b_invoice_sync_state(id) VALUES(1) ON CONFLICT(id) DO NOTHING");
  prepared.add(db);
}

async function tableExists(db: SyncDb, name: string) {
  const r = await db.query("SELECT to_regclass($1) IS NOT NULL AS ok", ["public." + name]);
  return r.rows[0]?.ok === true;
}

type Mirror = {
  source: "dukkan" | "edm"; ref: string; userId: number; invoiceNo: string; orderNumber: string | null;
  total: string; createdAt: unknown; revision: string; fileName: string; pdf: () => Promise<Buffer | null>;
};

export async function syncB2BInvoices(deps: InvoiceSyncDeps) {
  const { db } = deps;
  const log = deps.log ?? ((m, e) => console.error(m, e));
  await ensureInvoiceSyncSchema(db);
  const baselineAt = new Date((await db.query("SELECT baseline_at FROM b2b_invoice_sync_state WHERE id=1")).rows[0]?.baseline_at ?? Date.now());
  const result = { created: 0, updated: 0, removed: 0, notified: 0, pending: 0 };

  const hasDukkan = deps.mirrorDukkan === true && await tableExists(db, "dukkan_invoices") && await tableExists(db, "dukkan_b2b_party_links");
  const hasEdm = await tableExists(db, "edm_b2b_official_links");
  const dukkanRows = hasDukkan ? (await db.query(DUKKAN_SOURCE_SQL)).rows : [];
  const edmRows = hasEdm ? (await db.query(EDM_SOURCE_SQL)).rows : [];

  // An official document (EDM or an admin upload) replaces the internal sales
  // invoice of the same order in the customer's list.
  const official = new Set<string>();
  const manual = new Set<string>();
  for (const r of (await db.query("SELECT user_id,order_number FROM b2b_invoices WHERE source='manual' AND order_number IS NOT NULL")).rows) {
    manual.add(r.user_id + "|" + r.order_number); official.add(r.user_id + "|" + r.order_number);
  }
  const mirrors: Mirror[] = [];
  for (const r of edmRows) {
    const key = r.user_id + "|" + r.order_number;
    if (manual.has(key) || !isPdf(r.pdf)) continue;
    official.add(key);
    const pdf = Buffer.from(r.pdf);
    mirrors.push({ source: "edm", ref: String(r.ref), userId: Number(r.user_id), invoiceNo: String(r.invoice_no),
      orderNumber: r.order_number, total: String(r.total), createdAt: r.created_at, revision: sha(pdf),
      fileName: (r.archive ? "e-Arsiv-" : "e-Fatura-") + safeName(r.invoice_no) + ".pdf", pdf: async () => pdf });
  }
  for (const r of dukkanRows) {
    if (r.order_number && official.has(r.user_id + "|" + r.order_number)) continue;
    mirrors.push({ source: "dukkan", ref: String(r.ref), userId: Number(r.user_id), invoiceNo: String(r.invoice_no),
      orderNumber: r.order_number || null, total: String(r.total), createdAt: r.created_at, revision: String(r.revision),
      fileName: "Caliskan-Satis-" + safeName(r.invoice_no) + ".pdf",
      pdf: async () => {
        const data = await deps.dukkanData(db, Number(r.store_id), Number(r.invoice_id));
        if (!data) return null;
        const bytes = await deps.renderDukkan(data);
        return isPdf(bytes) ? bytes : null;
      } });
  }

  // Remove mirrored rows whose source was cancelled, reassigned or replaced.
  const wanted = new Set(mirrors.map(m => m.source + "|" + m.ref));
  const existing = (await db.query(
    "SELECT id,source,source_ref,source_revision,user_id FROM b2b_invoices WHERE source IN ('dukkan','edm') AND source_ref IS NOT NULL")).rows;
  const byKey = new Map(existing.map(r => [r.source + "|" + r.source_ref, r]));
  for (const r of existing) {
    if (wanted.has(r.source + "|" + r.source_ref)) continue;
    // Cascades to b2b_invoice_files.
    const deleted = await db.query("DELETE FROM b2b_invoices WHERE id=$1 AND source=$2 AND source_ref=$3", [r.id, r.source, r.source_ref]);
    result.removed += deleted.rowCount ?? 0;
  }

  let renders = 0;
  const renderLimit = deps.renderLimit ?? 25;
  for (const m of mirrors) {
    const current = byKey.get(m.source + "|" + m.ref);
    const sameRevision = current && String(current.source_revision) === m.revision && Number(current.user_id) === m.userId;
    if (sameRevision) {
      await db.query(
        "UPDATE b2b_invoices SET invoice_number=$2,order_number=$3,total_amount=$4 WHERE id=$1 AND (invoice_number IS DISTINCT FROM $2 OR order_number IS DISTINCT FROM $3 OR total_amount<>$4::numeric)",
        [current.id, m.invoiceNo, m.orderNumber, m.total]);
      continue;
    }
    if (m.source === "dukkan" && renders >= renderLimit) { result.pending++; continue; }
    let pdf: Buffer | null;
    try {
      if (m.source === "dukkan") renders++;
      pdf = await m.pdf();
    } catch (error) { log("[B2B invoice sync] PDF could not be prepared " + m.source + " " + m.ref, error); continue; }
    if (!pdf) continue;
    const checksum = sha(pdf);
    if (current) {
      await db.query(
        "UPDATE b2b_invoices SET user_id=$2,invoice_number=$3,order_number=$4,total_amount=$5,source_revision=$6 WHERE id=$1",
        [current.id, m.userId, m.invoiceNo, m.orderNumber, m.total, m.revision]);
      await db.query(
        `INSERT INTO b2b_invoice_files(invoice_id,document,sha256,file_name) VALUES($1,$2,$3,$4)
         ON CONFLICT(invoice_id) DO UPDATE SET document=EXCLUDED.document,sha256=EXCLUDED.sha256,file_name=EXCLUDED.file_name,updated_at=NOW()`,
        [current.id, pdf, checksum, m.fileName]);
      result.updated++;
      continue;
    }
    const inserted = await db.query(
      `INSERT INTO b2b_invoices(user_id,invoice_number,order_number,total_amount,created_at,source,source_ref,source_revision)
       VALUES($1,$2,$3,$4,COALESCE($5::timestamptz,NOW()),$6,$7,$8)
       ON CONFLICT(source,source_ref) WHERE source_ref IS NOT NULL DO NOTHING RETURNING id`,
      [m.userId, m.invoiceNo, m.orderNumber, m.total, m.createdAt ?? null, m.source, m.ref, m.revision]);
    const id = inserted.rows[0]?.id;
    if (!id) continue;
    await db.query("UPDATE b2b_invoices SET download_url=$2 WHERE id=$1", [id, `/api/b2b/invoices/${id}/file`]);
    await db.query(
      `INSERT INTO b2b_invoice_files(invoice_id,document,sha256,file_name) VALUES($1,$2,$3,$4)
       ON CONFLICT(invoice_id) DO UPDATE SET document=EXCLUDED.document,sha256=EXCLUDED.sha256,file_name=EXCLUDED.file_name,updated_at=NOW()`,
      [id, pdf, checksum, m.fileName]);
    result.created++;
    const issued = m.createdAt instanceof Date ? m.createdAt : new Date(String(m.createdAt ?? ""));
    if (Number.isFinite(issued.getTime()) && issued > baselineAt && Date.now() - issued.getTime() < NOTIFY_WINDOW_MS) {
      try {
        await deps.notify(m.userId, {
          orderNumber: m.orderNumber || m.invoiceNo, invoiceNumber: m.invoiceNo,
          amount: money(m.total), date: trDate(m.createdAt),
        }, `invoice_issued:${m.source}:${m.ref}`);
        result.notified++;
      } catch (error) { log("[B2B invoice sync] notification failed", error); }
    }
  }
  return result;
}

/** Production wiring: Dükkan PDF data as the e-mailed copy draws it. */
export async function loadDukkanPdfData(db: SyncDb, storeId: number, invoiceId: number): Promise<DukkanPdfData | null> {
  const [{ resolveInvoiceFormForStore }, { invoicePrintBalances }] = await Promise.all([
    import("../shared/dukkan-invoice-forms"), import("./dukkan-invoice-print-balances"),
  ]);
  const doc = (await db.query(
    "SELECT i.id,i.store_id,i.party_id,i.invoice_no,i.kind,i.issued_at::text AS issued_at,i.issued_time,i.subtotal,i.tax_total,i.grand_total,i.status,i.revision,i.shipping_type,i.package_count,i.freight_company_id,i.freight_snapshot,i.shipping_cost_payer,i.shipping_cost_amount,COALESCE(NULLIF(i.shipping_carrier_name,''),NULLIF(to_jsonb(o)->'shipping_details'->>'carrier',''),NULLIF(to_jsonb(o)->'shipping_details'->>'companyName','')) AS shipping_carrier_name,i.b2b_order_id,i.source_document_no,p.name AS party_name,p.tax_number AS party_tax_number,p.phone AS party_phone,s.name AS store_name FROM dukkan_invoices i JOIN dukkan_parties p ON p.id=i.party_id AND p.store_id=i.store_id JOIN dukkan_stores s ON s.id=i.store_id LEFT JOIN b2b_orders o ON o.id::text=i.b2b_order_id WHERE i.id=$1 AND i.store_id=$2 AND i.status='posted' AND i.kind='sale'",
    [invoiceId, storeId])).rows[0];
  if (!doc) return null;
  const lines = await db.query(
    "SELECT l.id,l.product_id,l.quantity,l.unit_price,l.tax_rate,l.line_total,COALESCE(NULLIF(p.b2b_source_sku,''),p.sku) AS sku,p.name AS product_name,p.unit FROM dukkan_invoice_lines l JOIN dukkan_products p ON p.id=l.product_id AND p.store_id=$2 WHERE l.invoice_id=$1 ORDER BY l.id",
    [invoiceId, storeId]);
  const form = await db.query("SELECT settings FROM dukkan_invoice_form_templates WHERE store_id=$1 AND kind='sale'", [storeId]).catch(() => ({ rows: [] as Row[] }));
  const balances = await invoicePrintBalances(db as any, storeId, doc.party_id, invoiceId, null);
  return {
    invoice: { ...doc, party_balance: null, ...balances }, lines: lines.rows,
    template: resolveInvoiceFormForStore("sale", form.rows[0]?.settings, doc.store_name),
    officialInvoice: false, disclaimer: "Dahili ön muhasebe belgesidir; GİB e-Fatura veya e-Arşiv yerine geçmez.",
  };
}

export async function renderDukkanPdf(data: DukkanPdfData) {
  const [{ renderDukkanInvoicePdf }, { registerServerFonts }] = await Promise.all([
    import("../client/src/lib/dukkan-invoice-pdf"), import("./dukkan-mail"),
  ]);
  const pdf = await renderDukkanInvoicePdf(data as any, { registerFonts: registerServerFonts, skipBrowserLogo: true });
  return Buffer.from(pdf.output("arraybuffer"));
}

let timer: ReturnType<typeof setInterval> | undefined;
let running = false;
export function startB2BInvoiceSync(intervalMs = 60_000) {
  if (timer || process.env.B2B_BACKGROUND_WORKERS_ENABLED !== "true") return;
  if (process.env.VITE_APP_MODE === "b2b" || process.env.APP_SERVICE_MODE === "marketplace") return;
  const run = async () => {
    if (running) return;
    running = true;
    try {
      const [{ pool }, { notifyB2BEvent }] = await Promise.all([import("./db"), import("./b2b-notification-center")]);
      if (!pool) return;
      const r = await syncB2BInvoices({
        db: pool as unknown as SyncDb, dukkanData: loadDukkanPdfData, renderDukkan: renderDukkanPdf,
        notify: (userId, vars, dedupe) => notifyB2BEvent(userId, "invoice_issued", vars, dedupe),
      });
      if (r.created || r.updated || r.removed) console.log("[B2B invoice sync]", JSON.stringify(r));
    } catch (error) { console.error("[B2B invoice sync] failed", error); }
    finally { running = false; }
  };
  setTimeout(() => void run(), 15_000).unref?.();
  timer = setInterval(() => void run(), intervalMs);
  timer.unref?.();
}
