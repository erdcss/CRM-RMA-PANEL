import test,{mock} from "node:test";
import assert from "node:assert/strict";
import type {AddressInfo} from "node:net";
import express from "express";
import {PGlite} from "@electric-sql/pglite";
process.env.DATABASE_URL||="postgres://test:test@127.0.0.1:1/test";
const {default:pg}=await import("pg");
// db.ts runs a start-up query on import; keep the test away from any real server.
const startup=mock.method(pg.Pool.prototype,"query",(async()=>({rows:[],rowCount:0})) as any);
const {pool}=await import("./db");
await new Promise(r=>setTimeout(r,50));startup.mock.restore();
const {registerB2BFulfillmentRoutes}=await import("./b2b-order-fulfillment");
const {listB2BSalesOrders}=await import("./dukkan-b2b-orders");
const {checkShipment,shipmentProgress}=await import("../shared/b2b-order-shipments");
const items=[{name:"A",sku:"a",quantity:3,unitsPerBox:10},{name:"B",quantity:2,unitsPerBox:5}];

test("shipment arithmetic",()=>{
 const p=shipmentProgress(items,[{lines:[{line:0,name:"A",quantity:1}]}]);
 assert.deepEqual(p.map(l=>l.remaining),[2,2]);
 assert.ok("error" in checkShipment(p,[{line:0,quantity:3}]));
 for(const bad of [[],null,[{line:9,quantity:1}],[{line:0,quantity:0}],[{line:0,quantity:1.5}],[{line:0,quantity:1},{line:0,quantity:1}]])assert.ok("error" in checkShipment(p,bad));
 assert.equal((checkShipment(p,[{line:0,quantity:2},{line:1,quantity:2}]) as any).completes,true);
 assert.deepEqual(shipmentProgress(items,[],true).map(l=>l.remaining),[0,0]);
});

test("partial shipments, completion, undo and the sales list",async()=>{
 const lite=new PGlite();
 const query=async(sql:any,params?:any[])=>{if(!params?.length){const r=await lite.exec(sql);const last=r[r.length-1];return {rows:last?.rows||[],rowCount:last?.rows.length||0};}const r=await lite.query(sql,params);return {rows:r.rows as any[],rowCount:r.rows.length||r.affectedRows||0};};
 await lite.exec(`CREATE TABLE users(id SERIAL PRIMARY KEY,email TEXT,role TEXT,username TEXT);INSERT INTO users(email,role) VALUES('m@x.com','b2b_customer'),('a@x.com','admin');
  CREATE TABLE b2b_orders(id SERIAL PRIMARY KEY,user_id INT,order_number TEXT,customer_email TEXT,status TEXT,payment_method TEXT,payment_status TEXT,total_amount NUMERIC,shipping_method TEXT,billing_details JSONB,items JSONB,created_at TIMESTAMPTZ DEFAULT NOW());
  CREATE TABLE dukkan_invoices(id SERIAL PRIMARY KEY,store_id BIGINT,invoice_no TEXT,status TEXT,b2b_order_id TEXT);INSERT INTO dukkan_invoices(store_id,invoice_no,status,b2b_order_id) VALUES(1,'10','posted','1'),(2,'11','posted','2');
  -- the production outbox as it was before partial shipments existed
  CREATE TABLE b2b_fulfillment_events(id BIGSERIAL PRIMARY KEY,order_id TEXT NOT NULL,order_number TEXT NOT NULL,user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,actor_id INTEGER NOT NULL REFERENCES users(id),previous_status TEXT,status TEXT NOT NULL CHECK(status IN ('preparing','shipped','cancelled')),recipient TEXT,title TEXT NOT NULL,body TEXT NOT NULL,notification_id BIGINT,email_state TEXT NOT NULL DEFAULT 'pending',push_state TEXT NOT NULL DEFAULT 'pending',email_attempts INTEGER NOT NULL DEFAULT 0,push_attempts INTEGER NOT NULL DEFAULT 0,email_error TEXT,push_sent INTEGER NOT NULL DEFAULT 0,push_tokens INTEGER NOT NULL DEFAULT 0,retry_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),lease_until TIMESTAMPTZ,created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),UNIQUE(order_id,status));`);
 const add=(n:string,status:string,method:string,pay:string)=>lite.query("INSERT INTO b2b_orders(user_id,order_number,customer_email,status,payment_method,payment_status,total_amount,billing_details,items) VALUES(1,$1,'m@x.com',$2,$3,$4,100,'{\"companyName\":\"Örnek Ltd\"}',$5)",[n,status,method,pay,JSON.stringify(items)]);
 await add("CLK-1","paid","bank_transfer","bank_confirmed");await add("CLK-2","paid","card","SUCCESS");
 await add("CLK-3","awaiting_bank_confirmation","bank_transfer","customer_reported_paid");await add("CLK-4","awaiting_bank_transfer","bank_transfer","pending");
 mock.method(pool!,"query",query as any);
 let tail=Promise.resolve();
 mock.method(pool!,"connect",(async()=>{let free!:()=>void;const before=tail;tail=new Promise<void>(r=>free=r);await before;return {query,release:free};}) as any);
 mock.timers.enable({apis:["setInterval"]});
 const mails:any[]=[];const app=express();app.use(express.json());
 registerB2BFulfillmentRoutes(app,(_q,_s,n)=>n(),()=>2,async m=>{mails.push(m);});
 const server=app.listen(0);const base="http://127.0.0.1:"+(server.address() as AddressInfo).port+"/api/admin/orders/";
 const call=async(path:string,body?:unknown)=>{const r=await fetch(base+path,body===undefined?{}:{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});return {status:r.status,body:await r.json() as any};};
 try{
  const first=await call("1/shipments",{lines:[{line:0,quantity:2}],expectedShipped:0,note:"n"});
  assert.equal(first.status,201,JSON.stringify(first.body));
  assert.deepEqual([first.body.completed,first.body.status,first.body.lines[0].remaining,first.body.lines[1].remaining],[false,"preparing",1,2]);
  assert.equal((await call("1/shipments",{lines:[{line:0,quantity:1}],expectedShipped:0})).status,409);
  assert.equal((await call("1/shipments",{lines:[{line:0,quantity:2}],expectedShipped:2})).status,400);
  const second=await call("1/shipments",{lines:[{line:1,quantity:1}],expectedShipped:2});
  assert.equal(second.status,201,JSON.stringify(second.body));
  assert.equal(second.body.events.filter((e:any)=>e.status==="partially_shipped").length,2);
  const undone=await call("1/shipments/"+second.body.shipments[1].id+"/void",{});
  assert.deepEqual([undone.status,undone.body.lines[1].remaining,undone.body.shipments.length],[200,2,1]);
  const row=async()=>(await listB2BSalesOrders(pool as any,1)).find(r=>r.order_number==="CLK-1");
  assert.deepEqual([(await row()).shipped_boxes,(await row()).ordered_boxes,(await row()).invoice.invoice_no],[2,5,"10"]);
  const rest=await call("1/fulfillment",{status:"shipped",expectedStatus:"preparing"});
  assert.deepEqual([rest.body.status,rest.body.shipments.length,rest.body.shipments[1].shipment_no],["shipped",2,3]);
  assert.equal((await row()).shipped_boxes,5);
  assert.equal((await call("1/shipments",{lines:[{line:0,quantity:1}],expectedShipped:5})).status,409);
  assert.equal((await call("1/shipments/"+rest.body.shipments[0].id+"/void",{})).status,409);
  const whole=await call("2/shipments",{lines:[{line:0,quantity:3},{line:1,quantity:2}],expectedShipped:0});
  assert.deepEqual([whole.body.completed,whole.body.status,whole.body.events[0].status],[true,"shipped","shipped"]);
  assert.equal((await call("3/shipments",{lines:[{line:0,quantity:1}],expectedShipped:0})).status,409);
  // Only collected payments are listed; an invoice of another store is not shown.
  const list=await listB2BSalesOrders(pool as any,1);
  assert.deepEqual(list.map(r=>r.order_number).sort(),["CLK-1","CLK-2"]);
  assert.equal(list.find(r=>r.order_number==="CLK-2").invoice,null);
  assert.equal((await listB2BSalesOrders(pool as any,1,"örnek")).length,2);assert.equal((await listB2BSalesOrders(pool as any,1,"%")).length,0);
  for(let n=0;n<50&&!mails.length;n++)await new Promise(r=>setTimeout(r,20));
  assert.match(mails[0].text,/A: 2 koli[\s\S]*Kalan 3 koli/);
 }finally{server.close();mock.restoreAll();mock.timers.reset();}
});
