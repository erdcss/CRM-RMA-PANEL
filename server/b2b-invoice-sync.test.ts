import assert from "node:assert/strict";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { syncB2BInvoices, type SyncDb } from "./b2b-invoice-sync";

const pdfBytes = (label: string) => Buffer.from("%PDF-1.4\n" + label.padEnd(200, "x") + "\n%%EOF");

async function setup() {
  const pg = new PGlite();
  await pg.exec(`
    CREATE TABLE users(id SERIAL PRIMARY KEY,role TEXT NOT NULL);
    CREATE TABLE b2b_orders(id TEXT PRIMARY KEY,user_id INTEGER,order_number TEXT,total_amount NUMERIC(14,2));
    CREATE TABLE b2b_invoices(id BIGSERIAL PRIMARY KEY,user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
      invoice_number TEXT,order_number TEXT,total_amount NUMERIC(14,2) NOT NULL DEFAULT 0,download_url TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW());
    CREATE TABLE dukkan_invoices(id BIGSERIAL PRIMARY KEY,store_id BIGINT NOT NULL,party_id BIGINT NOT NULL,kind TEXT NOT NULL,
      invoice_no TEXT NOT NULL,issued_at DATE NOT NULL DEFAULT CURRENT_DATE,grand_total NUMERIC(18,2) NOT NULL,
      status TEXT NOT NULL DEFAULT 'posted',revision INTEGER NOT NULL DEFAULT 0,b2b_order_id TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW());
    CREATE TABLE dukkan_b2b_party_links(store_id BIGINT NOT NULL,user_id INTEGER NOT NULL,party_id BIGINT NOT NULL,PRIMARY KEY(store_id,user_id));
    CREATE TABLE edm_b2b_official_links(order_id TEXT PRIMARY KEY,draft_id UUID,uuid UUID,invoice_number TEXT NOT NULL,
      archive BOOLEAN NOT NULL,pdf BYTEA NOT NULL,linked_at TIMESTAMPTZ NOT NULL DEFAULT NOW());
    CREATE TABLE edm_official_drafts(id UUID,total_minor BIGINT);
    INSERT INTO users(role) VALUES('b2b_customer'),('b2b_customer'),('b2b_customer'),('b2b_customer'),('admin');
    INSERT INTO dukkan_b2b_party_links VALUES(1,1,10),(1,2,20),(1,4,30),(1,3,30);
    INSERT INTO b2b_orders VALUES('ord-a',1,'CLK-A',1200),('ord-b',2,'CLK-B',500);
  `);
  const db: SyncDb = {
    query: async (sql, params) => {
      if (params?.length) {
        const r = await pg.query(sql, params as any[]);
        return { rows: r.rows as any[], rowCount: r.affectedRows ?? r.rows.length };
      }
      const all = await pg.exec(sql);
      const last = all[all.length - 1];
      return { rows: (last?.rows ?? []) as any[], rowCount: last?.affectedRows ?? last?.rows.length ?? 0 };
    },
  };
  const notified: Array<{ userId: number; vars: Record<string, string>; dedupe: string }> = [];
  const rendered: number[] = [];
  const deps = {
    db, mirrorDukkan: true,
    dukkanData: async (_db: SyncDb, _store: number, invoiceId: number) =>
      ({ invoice: { id: invoiceId }, lines: [], template: {}, officialInvoice: false as const, disclaimer: "" }),
    renderDukkan: async (data: any) => { rendered.push(Number(data.invoice.id)); return pdfBytes("dukkan-" + data.invoice.id); },
    notify: async (userId: number, vars: Record<string, string>, dedupe: string) => { notified.push({ userId, vars, dedupe }); },
    log: () => undefined,
  };
  return { pg, db, deps, notified, rendered };
}

test("backfills existing invoices silently, then notifies new ones once", async () => {
  const { pg, deps, notified } = await setup();
  try {
    // Cari 10 → user 1, B2B order invoice → order owner; shared cari 30 is ambiguous.
    await pg.exec(`
      INSERT INTO dukkan_invoices(store_id,party_id,kind,invoice_no,grand_total,created_at) VALUES
        (1,10,'sale','1001',250,NOW()-interval '10 days'),
        (1,30,'sale','1002',90,NOW()-interval '10 days'),
        (1,10,'purchase','1003',70,NOW()-interval '10 days');
      INSERT INTO dukkan_invoices(store_id,party_id,kind,invoice_no,grand_total,b2b_order_id,created_at) VALUES
        (1,20,'sale','1004',500,'ord-b',NOW()-interval '5 days');
    `);
    const first = await syncB2BInvoices(deps);
    assert.equal(first.created, 2);
    assert.equal(notified.length, 0, "invoices that existed before the first run are not announced");
    const rows = (await pg.query<any>("SELECT user_id,invoice_number,order_number,source,download_url FROM b2b_invoices ORDER BY invoice_number")).rows;
    assert.deepEqual(rows.map(r => [r.user_id, r.invoice_number, r.order_number, r.source]),
      [[1, "1001", null, "dukkan"], [2, "1004", "CLK-B", "dukkan"]]);
    assert.ok(rows.every(r => /^\/api\/b2b\/invoices\/\d+\/file$/.test(r.download_url)));
    const files = (await pg.query<any>("SELECT COUNT(*)::int AS n FROM b2b_invoice_files")).rows[0].n;
    assert.equal(files, 2);

    await pg.exec("INSERT INTO dukkan_invoices(store_id,party_id,kind,invoice_no,grand_total) VALUES(1,10,'sale','1005',1500)");
    const second = await syncB2BInvoices(deps);
    assert.equal(second.created, 1);
    assert.equal(notified.length, 1);
    assert.equal(notified[0].userId, 1);
    assert.equal(notified[0].vars.invoiceNumber, "1005");
    assert.equal(notified[0].dedupe.startsWith("invoice_issued:dukkan:"), true);

    const third = await syncB2BInvoices(deps);
    assert.deepEqual([third.created, third.updated, third.removed, notified.length], [0, 0, 0, 1]);
  } finally { await pg.close(); }
});

test("an EDM official document replaces the internal invoice of the same order", async () => {
  const { pg, deps, notified } = await setup();
  try {
    await pg.exec("INSERT INTO dukkan_invoices(store_id,party_id,kind,invoice_no,grand_total,b2b_order_id) VALUES(1,10,'sale','2001',1200,'ord-a')");
    await syncB2BInvoices(deps);
    await pg.exec("UPDATE b2b_invoice_sync_state SET baseline_at=NOW()-interval '1 hour'");
    await pg.query("INSERT INTO edm_b2b_official_links(order_id,invoice_number,archive,pdf) VALUES('ord-a','CLK2026000000001',TRUE,$1)", [pdfBytes("edm")]);
    const r = await syncB2BInvoices(deps);
    assert.equal(r.removed, 1);
    const rows = (await pg.query<any>("SELECT source,invoice_number,order_number FROM b2b_invoices")).rows;
    assert.deepEqual(rows, [{ source: "edm", invoice_number: "CLK2026000000001", order_number: "CLK-A" }]);
    const file = (await pg.query<any>("SELECT file_name FROM b2b_invoice_files")).rows[0];
    assert.equal(file.file_name, "e-Arsiv-CLK2026000000001.pdf");
    assert.equal(notified.at(-1)?.vars.orderNumber, "CLK-A");
  } finally { await pg.close(); }
});

test("an admin upload for the order wins over both mirrored sources", async () => {
  const { pg, deps } = await setup();
  try {
    await pg.exec(`
      INSERT INTO dukkan_invoices(store_id,party_id,kind,invoice_no,grand_total,b2b_order_id) VALUES(1,10,'sale','3001',1200,'ord-a');
    `);
    await syncB2BInvoices(deps);
    await pg.exec("INSERT INTO b2b_invoices(user_id,invoice_number,order_number,total_amount) VALUES(1,'MAN-1','CLK-A',1200)");
    await pg.query("INSERT INTO edm_b2b_official_links(order_id,invoice_number,archive,pdf) VALUES('ord-a','E-1',FALSE,$1)", [pdfBytes("edm")]);
    await syncB2BInvoices(deps);
    const rows = (await pg.query<any>("SELECT source,invoice_number FROM b2b_invoices ORDER BY id")).rows;
    assert.deepEqual(rows, [{ source: "manual", invoice_number: "MAN-1" }]);
  } finally { await pg.close(); }
});

test("a revised invoice gets a new PDF and a cancelled one leaves the account, without notices", async () => {
  const { pg, deps, notified, rendered } = await setup();
  try {
    await pg.exec("INSERT INTO dukkan_invoices(store_id,party_id,kind,invoice_no,grand_total) VALUES(1,10,'sale','4001',100)");
    await syncB2BInvoices(deps);
    const before = notified.length;
    await pg.exec("UPDATE dukkan_invoices SET revision=1,grand_total=150 WHERE invoice_no='4001'");
    const revised = await syncB2BInvoices(deps);
    assert.equal(revised.updated, 1);
    assert.equal(rendered.length, 2);
    assert.equal((await pg.query<any>("SELECT total_amount::text AS t FROM b2b_invoices")).rows[0].t, "150.00");
    await pg.exec("UPDATE dukkan_invoices SET status='void' WHERE invoice_no='4001'");
    const cancelled = await syncB2BInvoices(deps);
    assert.equal(cancelled.removed, 1);
    assert.equal((await pg.query<any>("SELECT COUNT(*)::int AS n FROM b2b_invoice_files")).rows[0].n, 0);
    assert.equal(notified.length, before);
  } finally { await pg.close(); }
});

test("renders at most renderLimit PDFs per run and finishes on the next run", async () => {
  const { pg, deps } = await setup();
  try {
    await pg.exec("INSERT INTO dukkan_invoices(store_id,party_id,kind,invoice_no,grand_total) SELECT 1,10,'sale','5'||g,10 FROM generate_series(1,5) g");
    const a = await syncB2BInvoices({ ...deps, renderLimit: 3 });
    assert.deepEqual([a.created, a.pending], [3, 2]);
    const b = await syncB2BInvoices({ ...deps, renderLimit: 3 });
    assert.deepEqual([b.created, b.pending], [2, 0]);
  } finally { await pg.close(); }
});

test("the production renderer draws a Dükkan sales invoice as a PDF", async () => {
  const { renderDukkanPdf } = await import("./b2b-invoice-sync");
  const { resolveInvoiceFormForStore } = await import("../shared/dukkan-invoice-forms");
  const pdf = await renderDukkanPdf({
    invoice: { id: 1, invoice_no: "9001", kind: "sale", issued_at: "2026-12-21", party_name: "Örnek Müşteri", store_name: "ÇALIŞKAN GROUP",
      subtotal: "100", tax_total: "20", grand_total: "120", party_balance: null, party_previous_balance: "0", party_invoice_balance: "120", party_same_day_payments: [] },
    lines: [{ id: 1, quantity: 1, unit_price: 100, tax_rate: 20, line_total: 120, sku: "SKU-1", product_name: "Tıraş makinesi", unit: "ADET" }],
    template: resolveInvoiceFormForStore("sale", null, "ÇALIŞKAN GROUP"), officialInvoice: false, disclaimer: "Dahili ön muhasebe belgesi",
  });
  assert.equal(pdf.subarray(0, 5).toString(), "%PDF-");
  assert.ok(pdf.length > 1000 && pdf.length < 5 * 1024 * 1024);
});

test("production shows official invoices only and withdraws internal documents", async () => {
  const { pg, deps } = await setup();
  try {
    await pg.exec(`INSERT INTO dukkan_invoices(store_id,party_id,kind,invoice_no,grand_total,b2b_order_id) VALUES(1,10,'sale','7001',1200,'ord-a'),(1,20,'sale','7002',500,'ord-b')`);
    assert.equal((await syncB2BInvoices(deps)).created, 2);
    await pg.exec("INSERT INTO b2b_invoices(user_id,invoice_number,order_number,total_amount) VALUES(2,'MAN-7','OTHER',10)");
    await pg.query("INSERT INTO edm_b2b_official_links(order_id,invoice_number,archive,pdf) VALUES('ord-a','CLB2026000000001',FALSE,$1)", [pdfBytes("edm")]);
    const r = await syncB2BInvoices({ ...deps, mirrorDukkan: undefined });
    assert.deepEqual([r.created, r.removed], [1, 2]);
    const rows = (await pg.query<any>("SELECT source,invoice_number FROM b2b_invoices ORDER BY source")).rows;
    assert.deepEqual(rows, [{ source: "edm", invoice_number: "CLB2026000000001" }, { source: "manual", invoice_number: "MAN-7" }]);
    assert.equal((await pg.query<any>("SELECT COUNT(*)::int AS n FROM dukkan_invoices")).rows[0].n, 2);
  } finally { await pg.close(); }
});

test("the locking schema statements run once, not on every sync", async () => {
  const { pg, deps } = await setup();
  try {
    let ddl = 0;
    const db: SyncDb = { query: (sql, params) => { if (/ALTER TABLE|CREATE /.test(sql)) ddl++; return deps.db.query(sql, params); } };
    await syncB2BInvoices({ ...deps, db });
    const first = ddl;
    await syncB2BInvoices({ ...deps, db });
    assert.ok(first > 0); assert.equal(ddl, first);
  } finally { await pg.close(); }
});
