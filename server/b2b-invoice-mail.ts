// E-mails each official or uploaded invoice PDF to its B2B customer once.
// Rows are queued from b2b_invoices, so every way of adding an invoice (admin
// upload, EDM official document) is covered and a restart loses nothing.
import { B2B_INVOICE_AUTO_SCHEMA_SQL, B2B_INVOICE_MAIL_SCHEMA_SQL, INVOICE_DOCUMENT_SCHEMA_SQL } from "./b2b-order-reference-schema";

type Row = Record<string, any>;
export type InvoiceMailDb = { query: (sql: string, params?: unknown[]) => Promise<{ rows: Row[]; rowCount?: number | null }> };
export type InvoiceMail = { to: string; subject: string; text: string; html: string; attachment?: { filename: string; content: string } };
export type InvoiceMailDeps = { db: InvoiceMailDb; provider: () => string; send: (mail: InvoiceMail) => Promise<void> };

const MAX_ATTEMPTS = 5;
const ACCOUNT_URL = "https://b2b.ecalisgan.com/hesabim";
const attachmentProviders = new Set(["gmail_api", "resend"]);
const escapeHtml = (s: string) => s.replace(/[&<>"']/g, v => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[v] || v));
const emailOK = (s: string) => s.length <= 254 && /^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/.test(s);
const oneLine = (v: unknown, max = 120) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);

const tables = new WeakMap<object, Promise<void>>();
/** Create the mail queue once per process. */
export function ensureInvoiceMailTables(db: InvoiceMailDb) {
  let ready = tables.get(db);
  if (!ready) {
    ready = (async () => { for (const sql of B2B_INVOICE_MAIL_SCHEMA_SQL) await db.query(sql); })()
      .catch(error => { tables.delete(db); throw error; });
    tables.set(db, ready);
  }
  return ready;
}

export async function ensureInvoiceMailSchema(db: InvoiceMailDb) {
  await db.query(INVOICE_DOCUMENT_SCHEMA_SQL);
  for (const sql of B2B_INVOICE_AUTO_SCHEMA_SQL.split(";").map(s => s.trim()).filter(Boolean)) await db.query(sql);
  await ensureInvoiceMailTables(db);
  // Invoices already in customer accounts before the first run are not mailed.
  await db.query("INSERT INTO b2b_invoice_mail_state(id) VALUES(1) ON CONFLICT(id) DO NOTHING");
}

/** Queue every invoice PDF added or replaced since the feature went live. The
 * unique key keeps the same PDF from being mailed again if its row is recreated. */
export async function queueInvoiceMails(db: InvoiceMailDb) {
  const r = await db.query(`
    INSERT INTO b2b_invoice_mails(invoice_id,user_id,invoice_number,sha256)
    SELECT i.id,i.user_id,COALESCE(i.invoice_number,''),COALESCE(d.sha256,f.sha256)
    FROM b2b_invoices i
    JOIN users u ON u.id=i.user_id AND u.role='b2b_customer'
    LEFT JOIN b2b_invoice_documents d ON d.invoice_id=i.id
    LEFT JOIN b2b_invoice_files f ON f.invoice_id=i.id
    WHERE i.source IN ('manual','edm') AND COALESCE(d.sha256,f.sha256) IS NOT NULL
      AND COALESCE(d.updated_at,f.updated_at)>(SELECT baseline_at FROM b2b_invoice_mail_state WHERE id=1)
    ORDER BY i.id
    ON CONFLICT(user_id,invoice_number,sha256) DO NOTHING`);
  return r.rowCount ?? 0;
}

export function buildInvoiceMail(v: { to: string; customer?: string | null; invoiceNumber: string; orderNumber?: string | null;
  total: unknown; date: unknown; official: boolean; archive: boolean; replaced: boolean; fileName: string; pdf: Buffer; attach: boolean }): InvoiceMail {
  const no = oneLine(v.invoiceNumber), order = oneLine(v.orderNumber), customer = oneLine(v.customer);
  const kind = v.official ? (v.archive ? "e-Arşiv faturanız" : "e-Faturanız") : "Faturanız";
  const heading = v.replaced ? "Faturanız güncellendi" : "Faturanız hazır";
  const when = v.date instanceof Date ? v.date : new Date(String(v.date ?? ""));
  const rows: [string, string][] = [["Fatura No", no]];
  if (order) rows.push(["Sipariş No", order]);
  if (Number.isFinite(when.getTime())) rows.push(["Tarih", when.toLocaleDateString("tr-TR", { timeZone: "Europe/Istanbul" })]);
  rows.push(["Toplam", Number(v.total || 0).toLocaleString("tr-TR", { style: "currency", currency: "TRY" })]);
  const greeting = customer ? `Sayın ${customer},` : "Merhaba,";
  const intro = v.replaced
    ? `${order ? order + " numaralı siparişinize ait " : ""}${no} numaralı faturanız güncellendi. Lütfen bu belgeyi esas alın.`
    : `${order ? order + " numaralı siparişinize ait " : ""}${kind} düzenlendi.`;
  const where = v.attach ? "Faturanızın PDF dosyası bu e-postanın ekindedir. Ayrıca hesabınızdaki Fatura İşlemleri bölümünden indirebilirsiniz."
    : "Faturanızı hesabınızdaki Fatura İşlemleri bölümünden PDF olarak indirebilirsiniz.";
  const text = [greeting, "", intro, "", ...rows.map(([k, x]) => `${k}: ${x}`), "", where, ACCOUNT_URL, "", "Bizi tercih ettiğiniz için teşekkür ederiz.", "Çalışkan B2B"].join("\n");
  const html = `<div style="background:#edf2f7;padding:24px 12px;font:15px/1.65 Arial,sans-serif;color:#142b4e"><div style="max-width:600px;margin:auto;background:#fff;border-radius:16px;overflow:hidden;border:1px solid #dce5ef">
<div style="background:#122a51;color:#fff;padding:24px"><div style="font-size:13px;font-weight:bold;letter-spacing:1px">ÇALIŞKAN B2B</div><h1 style="font-size:23px;margin:6px 0 0">${escapeHtml(heading)}</h1></div>
<div style="padding:24px"><p style="margin-top:0">${escapeHtml(greeting)}</p><p>${escapeHtml(intro)}</p>
<table style="width:100%;border-collapse:collapse;margin:18px 0;background:#f4f8fc;border-radius:10px">${rows.map(([k, x]) => `<tr><td style="padding:9px 14px;color:#64748b">${escapeHtml(k)}</td><td style="padding:9px 14px;text-align:right;font-weight:bold">${escapeHtml(x)}</td></tr>`).join("")}</table>
<p>${escapeHtml(where)}</p><p><a href="${ACCOUNT_URL}" style="display:inline-block;background:#122a51;color:#fff;text-decoration:none;padding:11px 20px;border-radius:10px;font-weight:bold">Hesabımı Aç</a></p>
<p style="margin-bottom:0;color:#64748b;font-size:13px">Bizi tercih ettiğiniz için teşekkür ederiz.</p></div></div></div>`;
  const filename = (v.fileName.replace(/[^a-zA-Z0-9._-]/g, "_").replace(/\.pdf$/i, "").slice(0, 100) || "fatura") + ".pdf";
  return { to: v.to, subject: `Çalışkan B2B · ${heading} · ${no}`, text, html,
    ...(v.attach ? { attachment: { filename, content: v.pdf.toString("base64") } } : {}) };
}

export async function deliverInvoiceMails(deps: InvoiceMailDeps, limit = 10) {
  const { db } = deps, result = { sent: 0, retry: 0, failed: 0, skipped: 0 };
  // Without a mail service the queue waits instead of using up its attempts.
  if (deps.provider() === "none") return result;
  for (let n = 0; n < limit; n++) {
    const job = (await db.query(`
      UPDATE b2b_invoice_mails SET attempts=attempts+1,lease_until=NOW()+INTERVAL '3 minutes'
      WHERE id=(SELECT id FROM b2b_invoice_mails WHERE state IN ('pending','retry') AND retry_at<=NOW()
        AND (lease_until IS NULL OR lease_until<NOW()) ORDER BY id FOR UPDATE SKIP LOCKED LIMIT 1)
      RETURNING *`)).rows[0];
    if (!job) break;
    const finish = (state: string, recipient: string | null = null, error: string | null = null) => db.query(
      `UPDATE b2b_invoice_mails SET state=$2,recipient=$3,error=$4,lease_until=NULL,
        sent_at=CASE WHEN $2='sent' THEN NOW() ELSE sent_at END,
        retry_at=NOW()+make_interval(mins=>LEAST(60,attempts*attempts*2)) WHERE id=$1`, [job.id, state, recipient, error]);
    const doc = (await db.query(`
      SELECT i.invoice_number,i.order_number,i.total_amount,i.created_at,i.source,u.email,
        COALESCE(NULLIF(TRIM(u.company_name),''),NULLIF(TRIM(u.first_name),'')) AS customer,
        COALESCE(d.document,f.document) AS document,COALESCE(d.sha256,f.sha256) AS sha256,COALESCE(d.file_name,f.file_name) AS file_name,
        EXISTS(SELECT 1 FROM b2b_invoice_mails m WHERE m.id<$2 AND m.state='sent' AND m.user_id=i.user_id
          AND (m.invoice_id=i.id OR m.invoice_number=i.invoice_number)) AS replaced
      FROM b2b_invoices i JOIN users u ON u.id=i.user_id AND u.role='b2b_customer'
      LEFT JOIN b2b_invoice_documents d ON d.invoice_id=i.id LEFT JOIN b2b_invoice_files f ON f.invoice_id=i.id
      WHERE i.id=$1 AND i.user_id=$3`, [job.invoice_id, job.id, job.user_id])).rows[0];
    // The invoice was removed, moved or replaced while waiting; a new PDF has its own row.
    if (!doc?.document || doc.sha256 !== job.sha256) { await finish("skipped"); result.skipped++; continue; }
    const to = String(doc.email || "").trim();
    if (!emailOK(to)) { await finish("no_email", null, "Geçerli müşteri e-posta adresi yok."); result.skipped++; continue; }
    try {
      await deps.send(buildInvoiceMail({ to, customer: doc.customer, invoiceNumber: doc.invoice_number, orderNumber: doc.order_number,
        total: doc.total_amount, date: doc.created_at, official: doc.source === "edm", archive: String(doc.file_name).startsWith("e-Arsiv-"),
        replaced: doc.replaced === true, fileName: String(doc.file_name || "fatura.pdf"), pdf: Buffer.from(doc.document), attach: attachmentProviders.has(deps.provider()) }));
    } catch {
      const failed = Number(job.attempts) >= MAX_ATTEMPTS;
      await finish(failed ? "failed" : "retry", to, "E-posta servisi gönderimi onaylamadı."); result[failed ? "failed" : "retry"]++; continue;
    }
    await finish("sent", to); result.sent++;
  }
  return result;
}

let timer: ReturnType<typeof setInterval> | undefined;
let running = false, prepared = false;
export function startB2BInvoiceMails(mail: Pick<InvoiceMailDeps, "provider" | "send">, intervalMs = 20_000) {
  // Same single worker service as the invoice sync.
  if (timer || process.env.B2B_BACKGROUND_WORKERS_ENABLED !== "true") return;
  if (process.env.VITE_APP_MODE === "b2b" || process.env.APP_SERVICE_MODE === "marketplace") return;
  const run = async () => {
    if (running) return;
    running = true;
    try {
      const { pool } = await import("./db");
      if (!pool) return;
      const db = pool as unknown as InvoiceMailDb;
      if (!prepared) { await ensureInvoiceMailSchema(db); prepared = true; console.log("[B2B invoice mail] ready"); }
      await queueInvoiceMails(db);
      const r = await deliverInvoiceMails({ db, ...mail });
      if (r.sent || r.retry || r.failed || r.skipped) console.log("[B2B invoice mail]", JSON.stringify(r));
    } catch (error) { console.error("[B2B invoice mail] failed", error instanceof Error ? error.message : "unknown"); }
    finally { running = false; }
  };
  setTimeout(() => void run(), 5_000).unref?.();
  timer = setInterval(() => void run(), intervalMs);
  timer.unref?.();
}
