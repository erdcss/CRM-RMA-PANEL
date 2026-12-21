import test from "node:test";
import assert from "node:assert/strict";
import {normalizeShippingCost,shippingAmount,shippingCostNote,normalizeShippingCarrier,shippingCostFormPayload} from "./dukkan-shipping-cost";

test("legacy invoices keep an unknown payer",()=>{
 assert.deepEqual(normalizeShippingCost("sale","Ambar",{}, {previous:{shipping_type:"Ambar"}}),{payer:null,amount:null});
});
test("new delivery requires a payer",()=>{
 assert.throws(()=>normalizeShippingCost("sale","Kargo",{}, {required:true}),/karşılayan tarafı seçin/);
});
test("company and buyer charges are mutually exclusive",()=>{
 assert.deepEqual(normalizeShippingCost("sale","Nakliye",{shippingCostPayer:"company",shippingCostAmount:"125,50"},{required:true}),{payer:"company",amount:"125.50"});
 assert.deepEqual(normalizeShippingCost("sale","Ambar",{shippingCostPayer:"buyer"},{required:true}),{payer:"buyer",amount:null});
 assert.throws(()=>normalizeShippingCost("sale","Ambar",{shippingCostPayer:"buyer",shippingCostAmount:1}),/girilemez/);
});
test("invalid amounts cannot reach the database",()=>{
 for(const amount of [-1,NaN,Infinity,"","1e3","1.234",true,null,1000000000]) assert.throws(()=>shippingAmount(amount));
 assert.equal(shippingAmount("0"),"0.00");
 assert.equal(shippingAmount("1,2"),"1.20");
});
test("legacy clients do not overwrite known payer when editing",()=>{
 const previous={shipping_type:"Kargo",shipping_cost_payer:"company",shipping_cost_amount:"90.10"};
 assert.deepEqual(normalizeShippingCost("sale","Kargo",{},{previous}),{payer:"company",amount:"90.10"});
 assert.deepEqual(normalizeShippingCost("sale","Kargo",{shippingCostPayer:"buyer",shippingCostAmount:null},{previous}),{payer:"buyer",amount:null});
 assert.deepEqual(normalizeShippingCost("sale","Elden",{},{previous}),{payer:null,amount:null});
});
test("purchases and non-delivery types reject explicit shipping charges",()=>{
 for(const [kind,type] of [["purchase","Kargo"],["sale_return","Kargo"],["sale","Elden"]]) assert.throws(()=>normalizeShippingCost(kind,type,{shippingCostPayer:"company",shippingCostAmount:10}));
});
test("shipping note reports unknown status rather than inventing a payer",()=>{
 assert.match(shippingCostNote({shipping_type:"Kargo",package_count:4}),/bilinmiyor/);
 assert.match(shippingCostNote({shipping_type:"Ambar",shipping_cost_payer:"company",shipping_cost_amount:"120.00",freight_snapshot:{name:"Örnek Ambar"},package_count:2}),/Örnek Ambar.*120,00 TL/);
});

test("carrier name is validated and preserves historical values",()=>{
 assert.equal(normalizeShippingCarrier("sale","Kargo","  Örnek Kargo  "),"Örnek Kargo");
 assert.equal(normalizeShippingCarrier("sale","Kargo",undefined,{shipping_type:"Kargo",shipping_carrier_name:"Eski firma"}),"Eski firma");
 assert.equal(normalizeShippingCarrier("sale","Nakliye",undefined,{shipping_type:"Kargo",shipping_carrier_name:"Eski firma"}),null);
 assert.throws(()=>normalizeShippingCarrier("sale","Kargo","A".repeat(201)));
});
test("hidden form amounts are not sent",()=>{
 assert.deepEqual(shippingCostFormPayload("sale","Kargo","buyer","200",true),{shippingCostPayer:"buyer",shippingCostAmount:null});
 assert.deepEqual(shippingCostFormPayload("sale","Elden","company","200",true),{shippingCostPayer:null,shippingCostAmount:null});
});
