import test from "node:test";
import assert from "node:assert/strict";
import {generateAdminOrderA5Pdf} from "./admin-order-a5-pdf";
import {supplierOrderView} from "./supplier-privacy";

test("A5 exports both variants and paginates long orders",()=>{
  const order=supplierOrderView({id:1,order_number:"CB-TEST",created_at:"2026-12-16T10:00:00Z",status:"paid",
    subtotal:12000,delivery_mode:"cargo",customer_company:"Test Firma",delivery_address:"Test Mahallesi",
    items:Array.from({length:55},(_,i)=>({name:"Test Urun "+i,sku:"SKU-"+i,boxes:2,unitsPerBox:3,price:40,total:240}))});
  for(const variant of ["standard","simple"] as const){
    const buffer=generateAdminOrderA5Pdf(order,variant,{billingAddress:"Test Fatura Adresi"});
    const pdf=buffer.toString("latin1");
    assert.ok(pdf.startsWith("%PDF"));
    const box=/\/MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/.exec(pdf);
    assert.ok(box);
    assert.ok(Math.abs(Number(box[1])-419.53)<2&&Math.abs(Number(box[2])-595.28)<2);
    assert.ok((pdf.match(/\/Type \/Page\b/g)||[]).length>1);
  }
});
