import {test} from "node:test";
import assert from "node:assert/strict";
import {PGlite} from "@electric-sql/pglite";
import {readBusinessWidgetSummary,shouldPushWidgetRefresh,SALES_PUSH_INTERVAL_MS} from "./business-widget-summary";
import {makeBusinessApplicationAlert} from "./business-application-alerts";

test("summary counts pending applications and only today's paid, real orders",async()=>{
  const db=new PGlite();
  try{
    await db.exec(`
      CREATE TABLE users(role text,application_status text,company_name text);
      INSERT INTO users VALUES ('b2b_customer','pending','A'),('b2b_customer','approved','B'),
        ('b2b_customer','pending','Çalışkan B2B - Apple İnceleme');
      CREATE TABLE b2b_orders(status text,payment_status text,order_number text,total_amount numeric,
        created_at timestamptz NOT NULL DEFAULT NOW());
      INSERT INTO b2b_orders(status,payment_status,order_number,total_amount) VALUES
        ('paid','SUCCESS','S-1',1000.50),('approved','SUCCESS','S-2',250),
        ('awaiting_bank_transfer',NULL,'S-3',5000),('cancelled','SUCCESS','S-4',700),
        ('paid','FAILURE','S-5',900),('paid','SUCCESS','TEST-1',800);
      INSERT INTO b2b_orders VALUES ('paid','SUCCESS','S-6',9999,NOW()-INTERVAL '25 hours');
    `);
    assert.deepEqual(await readBusinessWidgetSummary(db as any),{count:1,salesToday:1250.5});
    await db.exec("DROP TABLE b2b_orders");
    assert.deepEqual(await readBusinessWidgetSummary(db as any),{count:1,salesToday:null});
  }finally{await db.close();}
});

test("applications push at once, sales are spaced out and failures never push",()=>{
  const sent={count:1,salesToday:100};
  assert.equal(shouldPushWidgetRefresh(sent,{count:2,salesToday:100},0),true);
  assert.equal(shouldPushWidgetRefresh(sent,{count:1,salesToday:200},1000),false);
  assert.equal(shouldPushWidgetRefresh(sent,{count:1,salesToday:200},SALES_PUSH_INTERVAL_MS),true);
  assert.equal(shouldPushWidgetRefresh(sent,sent,SALES_PUSH_INTERVAL_MS),false);
  assert.equal(shouldPushWidgetRefresh(sent,{count:1,salesToday:null},SALES_PUSH_INTERVAL_MS),false);
});

test("only customer application alerts wake the app for the widget",()=>{
  assert.equal((makeBusinessApplicationAlert({kind:"b2b_customer",id:1}) as any).contentAvailable,true);
  assert.equal((makeBusinessApplicationAlert({kind:"supplier",id:1}) as any).contentAvailable,undefined);
});
