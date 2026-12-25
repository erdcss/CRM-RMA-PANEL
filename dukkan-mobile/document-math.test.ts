import test from "node:test";
import assert from "node:assert/strict";
import {documentTotals,lineTotals,matchBarcode,parseAmount,searchRows,shortNumber,validPrice,validQuantity} from "./document-math";

test("KDV is added on top of the unit price, as on the server",()=>{
 assert.deepEqual(lineTotals({quantity:4,unitPrice:450,taxRate:20}),{net:1800,tax:360,total:2160});
 assert.deepEqual(documentTotals([{key:"a",productId:1,quantity:4,unitPrice:450,taxRate:0},{key:"b",productId:2,quantity:3,unitPrice:19.99,taxRate:10}]),{net:1859.97,tax:6,total:1865.97});
});
test("amount input",()=>{
 assert.equal(parseAmount("1.250,50"),1250.5);assert.equal(parseAmount("1250,5"),1250.5);assert.equal(parseAmount("1250.50"),1250.5);
 assert.equal(parseAmount("1.250"),1250);assert.equal(parseAmount("0.500"),0.5);
 assert.ok(Number.isNaN(parseAmount("")));assert.ok(Number.isNaN(parseAmount("-5")));assert.ok(Number.isNaN(parseAmount("1e5")));
 assert.ok(validPrice(19.99));assert.ok(!validPrice(1.999));assert.ok(!validQuantity(0));assert.ok(validQuantity(1.5));
});
test("barcode matching",()=>{
 const rows=[{barcode:"012345678905",code:"A"},{barcode:"8690000000001",code:"B-1"}];
 assert.equal(matchBarcode(rows,"0012345678905")[0],rows[0]);
 assert.equal(matchBarcode(rows,"b-1")[0],rows[1]);
 assert.equal(matchBarcode(rows,"999").length,0);assert.equal(matchBarcode([{barcode:null,code:""}],"").length,0);
});
test("search folds Turkish letters; numbers shorten",()=>{
 assert.equal(searchRows([{name:"AYAK ALTI ISITICI"}],"isitici",["name"]).length,1);
 assert.equal(shortNumber("10000000000040"),"40");assert.equal(shortNumber("ABC1"),"ABC1");
});
