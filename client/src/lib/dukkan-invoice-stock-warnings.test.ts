import test from "node:test";
import assert from "node:assert/strict";
import {invoiceStockWarnings} from "./dukkan-invoice-stock-warnings";
test("duplicate product lines count together and no warning blocks saving",()=>{
 const product={id:1,stock:3,name:"Ürün"};
 const lines=[{productId:"1",quantity:"2"},{productId:"1",quantity:"4"}];
 assert.equal(invoiceStockWarnings(lines,[product]).get("1")?.missing,3);
 assert.equal(invoiceStockWarnings(lines,[product],[{product_id:1,quantity:4}]).size,0);
 assert.equal(invoiceStockWarnings([{productId:"1",quantity:"1"}],[{...product,stock:-5}]).get("1")?.missing,1);
});
