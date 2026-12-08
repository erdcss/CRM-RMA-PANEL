import test from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { isValidB2BOrderId, BANK_APPROVAL_SCHEMA_SQL, SUPPLIER_SALES_SCHEMA_SQL, INVOICE_DOCUMENT_SCHEMA_SQL } from "./b2b-order-reference-schema";

test("accepts opaque order keys and legacy numeric keys; rejects invalid input", () => {
  for (const id of ["8d5fc00a8190c3a896d9b78b4e4d0a47", "123", "550e8400-e29b-41d4-a716-446655440000"]) assert.equal(isValidB2BOrderId(id), true);
  for (const id of ["", "../admin", "abc/def", "a b", "a".repeat(129), "1' OR 1=1"]) assert.equal(isValidB2BOrderId(id), false);
});

for (const type of ["text", "bigint"]) {
  test("order reference schemas work with " + type + " IDs and prevent duplicate approvals", async () => {
    const db = new PGlite();
    try {
      await db.exec(`CREATE TABLE b2b_orders(id ${type} PRIMARY KEY);
        CREATE TABLE users(id INTEGER PRIMARY KEY);
        CREATE TABLE mp_suppliers(id BIGINT PRIMARY KEY);
        CREATE TABLE b2b_invoices(id BIGINT PRIMARY KEY);
        INSERT INTO users VALUES (1);
        INSERT INTO mp_suppliers VALUES (1);
        INSERT INTO b2b_invoices VALUES (1);`);
      const id = type === "text" ? "8d5fc00a8190c3a896d9b78b4e4d0a47" : "125";
      await db.query("INSERT INTO b2b_orders VALUES ($1)", [id]);
      for (const sql of [BANK_APPROVAL_SCHEMA_SQL, SUPPLIER_SALES_SCHEMA_SQL, INVOICE_DOCUMENT_SCHEMA_SQL]) {
        await db.exec(sql);
        await db.exec(sql);
      }
      const cols = await db.query<{data_type:string}>(`SELECT data_type FROM information_schema.columns
        WHERE table_name IN ('b2b_bank_payment_approvals','b2b_supplier_sales_ledger','b2b_invoice_documents')
        AND column_name='order_id'`);
      assert.deepEqual(cols.rows.map(row=>row.data_type), [type,type,type]);
      const insert = "INSERT INTO b2b_bank_payment_approvals(order_id,order_number,transfer_code,amount,approved_by) VALUES($1,'TEST','CLKTEST',25,1) ON CONFLICT(order_id) DO NOTHING";
      await db.query(insert,[id]); await db.query(insert,[id]);
      const count = await db.query<{count:string}>("SELECT count(*)::text AS count FROM b2b_bank_payment_approvals");
      assert.equal(count.rows[0].count,"1");
      await db.query("INSERT INTO b2b_supplier_sales_ledger(order_id,supplier_id,order_number,gross_amount,payment_method) VALUES($1,1,'TEST',25,'bank_transfer')",[id]);
      await db.query("INSERT INTO b2b_invoice_documents(invoice_id,order_id,document,sha256,file_name) VALUES(1,$1,decode('00','hex'),'test','test.pdf')",[id]);
      await assert.rejects(db.query(insert,[type==="text"?"nonexistent":"999"]));
    } finally { await db.close(); }
  });
}
