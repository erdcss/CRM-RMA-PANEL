import test from "node:test";
import assert from "node:assert/strict";
import {splitB2BInvoiceLine} from "./dukkan-b2b-orders";
test("B2B split keeps quantity and verified gross cents",()=>{
 for(const [qty,gross,rate] of [[6,653760,20],[12,96001,0],[3,255000,10],[1,85000,0],[24,120000,20]]){
   const parts=splitB2BInvoiceLine(qty,gross,rate);
   assert.equal(parts.reduce((sum,p)=>sum+p.quantity,0),qty);
   assert.equal(parts.reduce((sum,p)=>sum+p.total,0),gross);
   for(const p of parts){assert.ok(Number.isInteger(p.unitPrice));assert.equal(p.net,p.unitPrice*p.quantity);assert.equal(p.tax,Math.round(p.net*rate/100));}
 }
});
test("unrepresentable gross is rejected rather than changed",()=>assert.throws(()=>splitB2BInvoiceLine(1,3,20),/kuruş/));
