import assert from "node:assert/strict";
import {test} from "node:test";
import {mergeB2BSales,type B2BSalesOrder} from "../components/dukkan-sales-b2b-orders";
const order=(id:string,created_at:string,invoice:B2BSalesOrder["invoice"]=null):B2BSalesOrder=>({id,order_number:"CLK-"+id,customer:"Firma",status:"paid",payment_method:"card",total_amount:"10",created_at,fulfillment_status:null,shipped_boxes:0,ordered_boxes:1,invoice});
test("B2B orders and invoices form one dated list without duplicates",()=>{
 const invoices=[{id:"9",invoice_no:"900",issued_at:"2026-12-26",kind:"sale"},{id:"8",invoice_no:"800",issued_at:"2026-12-15",kind:"sale",b2b_order_id:"b"}];
 const rows=mergeB2BSales(invoices,[order("a","2026-12-27T22:30:00Z"),order("b","2026-12-14T10:00:00Z",{id:"8",invoice_no:"800",status:"posted"}),order("c","2026-12-20T10:00:00Z",{id:"7",invoice_no:"700",status:"voided"})]);
 assert.deepEqual(rows.map(r=>r.invoice_no),["CLK-a","900","CLK-c","800"]);
 assert.equal(rows[0].issued_at,"2026-12-28","order day follows Istanbul time");
 assert.equal(rows[3].b2bOrder.id,"b");assert.equal(rows[1].b2bOrder,undefined);
});
