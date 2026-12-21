import test from "node:test";
import assert from "node:assert/strict";
import {classifyBusinessOrder} from "./business-order-filter.ts";
const pending={status:"awaiting_bank_confirmation",payment_method:"bank_transfer",payment_status:"customer_reported_paid"};
test("customer-reported EFT awaits bank approval",()=>assert.equal(classifyBusinessOrder(pending),"bank_pending"));
test("unpaid, cancelled, failed and stock-review orders do not enter either filter",()=>{
  for(const o of [{...pending,status:"awaiting_bank_transfer",payment_status:"pending"},{...pending,status:"cancelled"},{...pending,payment_method:"card"},{...pending,payment_status:"failure"},{...pending,status:"paid_stock_review"},{status:"paid",payment_status:"3ds_failed"}])assert.equal(classifyBusinessOrder(o),null);
});
test("bank-confirmed order moves from pending to approved",()=>assert.equal(classifyBusinessOrder({...pending,status:"paid",payment_status:"bank_confirmed"}),"approved"));
test("approved card and legacy approved orders are retained",()=>{
  assert.equal(classifyBusinessOrder({status:"paid",payment_method:"card",payment_status:"SUCCESS"}),"approved");
  assert.equal(classifyBusinessOrder({status:"approved"}),"approved");
});
