import assert from "node:assert/strict";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { deliverInvoiceMails, ensureInvoiceMailSchema, queueInvoiceMails, type InvoiceMail, type InvoiceMailDb } from "./b2b-invoice-mail";

const pdf = (label: string) => Buffer.from("%PDF-1.4\n" + label.padEnd(200, "x"));
async function setup() {
  const pg = new PGlite();
  await pg.exec(`CREATE TABLE users(id SERIAL PRIMARY KEY,role TEXT,email TEXT,company_name TEXT,first_name TEXT);
    CREATE TABLE b2b_orders(id TEXT PRIMARY KEY);
    CREATE TABLE b2b_invoices(id BIGSERIAL PRIMARY KEY,user_id INTEGER,invoice_number TEXT,order_number TEXT,
      total_amount NUMERIC(14,2) DEFAULT 0,download_url TEXT,created_at TIMESTAMPTZ NOT NULL DEFAULT NOW());
    INSERT INTO users(role,email,company_name) VALUES('b2b_customer','musteri@example.com','Örnek <Ticaret>'),('b2b_customer','gecersiz','B'),('admin','a@example.com','C');
    INSERT INTO b2b_orders VALUES('o1'),('o2');`);
  // DDL with several statements goes through exec, everything else through query.
  const db: InvoiceMailDb = { query: async (sql, params) => {
    if (!params && /CREATE|DO \$/.test(sql)) { await pg.exec(sql); return { rows: [] }; }
    const r = await pg.query<any>(sql, params as any[]); return { rows: r.rows, rowCount: r.affectedRows };
  } };
  const sent: InvoiceMail[] = []; let fail = false;
  const deps = { db, provider: () => "gmail_api", send: async (m: InvoiceMail) => { if (fail) throw Error("x"); sent.push(m); } };
  const add = async (user: number, no: string, label: string, source = "edm") => {
    const id = (await pg.query<any>("INSERT INTO b2b_invoices(user_id,invoice_number,order_number,total_amount,source) VALUES($1,$2,'CLK-1',4250,$3) RETURNING id", [user, no, source])).rows[0].id;
    await pg.query("INSERT INTO b2b_invoice_files(invoice_id,document,sha256,file_name) VALUES($1,$2,$3,$4)", [id, pdf(label), label, "e-Arsiv-" + no + ".pdf"]);
    return id;
  };
  const states = async () => (await pg.query<any>("SELECT state FROM b2b_invoice_mails ORDER BY id")).rows.map(r => r.state);
  return { pg, db, deps, sent, add, states, setFail: (v: boolean) => { fail = v; } };
}
const run = async (x: Awaited<ReturnType<typeof setup>>) => { await queueInvoiceMails(x.db); return deliverInvoiceMails(x.deps); };

test("a new invoice is mailed once with its PDF; earlier ones are not", async () => {
  const x = await setup();
  try {
    await ensureInvoiceMailSchema(x.db); await x.add(1, "ESKI", "old");
    await x.pg.exec("UPDATE b2b_invoice_mail_state SET baseline_at=clock_timestamp()");
    const id = await x.add(1, "CLB1", "one"); await x.add(1, "IC-1", "int", "dukkan"); await x.add(3, "ADM", "adm");
    await run(x); await run(x); await ensureInvoiceMailSchema(x.db); await run(x);
    assert.equal(x.sent.length, 1);
    const m = x.sent[0];
    assert.equal(m.to, "musteri@example.com"); assert.match(m.subject, /Faturanız hazır · CLB1/); assert.match(m.text, /CLK-1[\s\S]*4\.250,00/);
    assert.equal(m.attachment?.filename, "e-Arsiv-CLB1.pdf"); assert.ok(Buffer.from(m.attachment!.content, "base64").equals(pdf("one")));
    assert.ok(m.html.includes("Örnek &lt;Ticaret&gt;"));
    // The mirror row can be deleted and recreated; the same PDF is not sent again.
    await x.pg.query("DELETE FROM b2b_invoices WHERE id=$1", [id]); await x.add(1, "CLB1", "one"); await run(x);
    assert.equal(x.sent.length, 1);
  } finally { await x.pg.close(); }
});
test("an uploaded document is mailed and a replaced PDF is announced as updated", async () => {
  const x = await setup();
  try {
    await ensureInvoiceMailSchema(x.db);
    const id = (await x.pg.query<any>("INSERT INTO b2b_invoices(user_id,invoice_number,total_amount) VALUES(1,'MAN-1',10) RETURNING id")).rows[0].id;
    await x.pg.query("INSERT INTO b2b_invoice_documents(invoice_id,order_id,document,sha256,file_name) VALUES($1,'o1',$2,'a','fatura-MAN-1.pdf')", [id, pdf("a")]);
    await run(x);
    await x.pg.query("UPDATE b2b_invoice_documents SET document=$1,sha256='b',updated_at=NOW()", [pdf("b")]); await run(x);
    assert.deepEqual(x.sent.map(m => /güncellendi/.test(m.subject)), [false, true]);
  } finally { await x.pg.close(); }
});
test("failures are retried up to the limit; bad addresses and replaced PDFs are not sent", async () => {
  const x = await setup();
  try {
    await ensureInvoiceMailSchema(x.db); await x.add(2, "BAD", "bad"); await run(x);
    assert.deepEqual(await x.states(), ["no_email"]);
    const id = await x.add(1, "R1", "r1"); x.setFail(true); await run(x); await run(x);
    assert.deepEqual(await x.states(), ["no_email", "retry"]);
    await x.pg.query("UPDATE b2b_invoice_files SET sha256='r2',document=$2 WHERE invoice_id=$1", [id, pdf("r2")]);
    await x.pg.exec("UPDATE b2b_invoice_mails SET retry_at=NOW()"); await run(x);
    assert.deepEqual(await x.states(), ["no_email", "skipped", "retry"]);
    for (let i = 0; i < 6; i++) { await x.pg.exec("UPDATE b2b_invoice_mails SET retry_at=NOW()"); await run(x); }
    assert.deepEqual(await x.states(), ["no_email", "skipped", "failed"]);
    x.setFail(false); await x.add(1, "W", "w"); await queueInvoiceMails(x.db);
    assert.equal((await deliverInvoiceMails({ ...x.deps, provider: () => "none" })).sent, 0);
    assert.equal((await deliverInvoiceMails({ ...x.deps, provider: () => "gmail_smtp" })).sent, 1);
    assert.equal(x.sent[0].attachment, undefined); assert.doesNotMatch(x.sent[0].text, /ekindedir/);
  } finally { await x.pg.close(); }
});
