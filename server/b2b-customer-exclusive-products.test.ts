import {test} from "node:test";
import assert from "node:assert/strict";
import {PGlite} from "@electric-sql/pglite";
import {ASSIGN_CUSTOMER_PRODUCT_SQL,RELEASE_CUSTOMER_PRODUCT_SQL,PROTECT_LINKED_PRIVATE_PRODUCTS_SQL} from "./b2b-customer-exclusive-products";
import {canReadProductForCustomer} from "../shared/b2b-private-product-policy";
test("exclusive visibility preserves inventory and prevents another account taking ownership",async()=>{
 const db=new PGlite();
 try{
  await db.exec("CREATE TABLE users(id integer primary key); CREATE TABLE b2b_products(id integer primary key,assigned_customer_id integer REFERENCES users(id) ON DELETE CASCADE,is_active boolean,stock integer,updated_at timestamptz); CREATE TABLE dukkan_products(b2b_product_id text,stock integer); INSERT INTO users VALUES(1),(2); INSERT INTO b2b_products VALUES(7,NULL,TRUE,60,NOW()),(8,NULL,FALSE,12,NOW()); INSERT INTO dukkan_products VALUES('7',60);");
  await db.exec(PROTECT_LINKED_PRIVATE_PRODUCTS_SQL);
  assert.equal((await db.query(ASSIGN_CUSTOMER_PRODUCT_SQL,["7",1])).rows.length,1);
  assert.equal((await db.query(ASSIGN_CUSTOMER_PRODUCT_SQL,["7",2])).rows.length,0);
  assert.equal((await db.query(ASSIGN_CUSTOMER_PRODUCT_SQL,["8",1])).rows.length,0);
  assert.equal((await db.query(RELEASE_CUSTOMER_PRODUCT_SQL,["7",2])).rows.length,0);
  const p=(await db.query<{assigned_customer_id:number;stock:number}>("SELECT assigned_customer_id,stock FROM b2b_products WHERE id=7")).rows[0];
  assert.equal(p.stock,60);assert.equal(canReadProductForCustomer(p.assigned_customer_id,1),true);assert.equal(canReadProductForCustomer(p.assigned_customer_id,2),false);assert.equal(canReadProductForCustomer(p.assigned_customer_id,null),false);
  await assert.rejects(db.exec("DELETE FROM users WHERE id=1"),/Önce müşteriye özel/);
  assert.equal((await db.query(RELEASE_CUSTOMER_PRODUCT_SQL,["7",1])).rows.length,1);
  await db.exec("DELETE FROM users WHERE id=1");
  assert.equal((await db.query("SELECT id FROM b2b_products WHERE id=7")).rows.length,1);
 }finally{await db.close();}
});
