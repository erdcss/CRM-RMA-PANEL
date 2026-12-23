import { test } from "node:test";
import assert from "node:assert/strict";
import { parseMarkupPercent,parsePriceInput,productProfitPreview,suggestedSaleFromMarkup,vatPriceFromNet,suggestedVatSaleFromMarkup,netProfitPreview,priceWithVat,priceWithoutVat } from "./dukkan-profit-price";

test("quick markup 10/20/30 percent derives sale from purchase, not from current sale",()=>{
  assert.equal(suggestedSaleFromMarkup("100",10),110);
  assert.equal(suggestedSaleFromMarkup("100",20),120);
  assert.equal(suggestedSaleFromMarkup("100",30),130);
  assert.equal(suggestedSaleFromMarkup("199.90",20),239.88);
});
test("manual markup supports Turkish decimal and produces 2-decimal prices",()=>{
  assert.equal(parseMarkupPercent("17,5"),17.5);
  assert.equal(suggestedSaleFromMarkup("100","17,5"),117.5);
  assert.equal(suggestedSaleFromMarkup("33.33","12.5"),37.5);
  assert.equal(suggestedSaleFromMarkup("199.99",10),219.99);
});
test("live sale edit shows actual markup and profit without applying a preset",()=>{
  const preview=productProfitPreview("100","120");
  assert.ok(preview);
  assert.equal(preview.profit,20);
  assert.equal(preview.markupPercent,20);
  assert.ok(Math.abs(preview.marginPercent-16.6666667)<0.00001);
});
test("negative profit is visible when existing sale is below purchase",()=>{
  const preview=productProfitPreview("150","120");
  assert.ok(preview);
  assert.equal(preview.profit,-30);
  assert.equal(preview.markupPercent,-20);
  assert.equal(preview.marginPercent,-25);
});
test("invalid purchase or custom percentage never changes sale price",()=>{
  assert.equal(suggestedSaleFromMarkup("0",20),null);
  assert.equal(suggestedSaleFromMarkup("",20),null);
  assert.equal(suggestedSaleFromMarkup("100",""),null);
  assert.equal(suggestedSaleFromMarkup("100","-10"),null);
  assert.equal(suggestedSaleFromMarkup("100","no"),null);
  assert.equal(suggestedSaleFromMarkup("100","1001"),null);
  assert.equal(parsePriceInput(""),null);
  assert.equal(productProfitPreview("0","150"),null);
  assert.equal(productProfitPreview("invalid","150"),null);
});
test("loss and zero sales are clear and never divide by zero",()=>{
  const preview=productProfitPreview("100","0");
  assert.ok(preview);
  assert.equal(preview.profit,-100);
  assert.equal(preview.markupPercent,-100);
  assert.equal(preview.marginPercent,0);
});

test("Explicit VAT price addition supports requested 8, 10 and 20 percent rates",()=>{
 assert.deepEqual(vatPriceFromNet("375",8),{net:375,vat:30,gross:405});
 assert.deepEqual(vatPriceFromNet("375",10),{net:375,vat:37.5,gross:412.5});
 assert.deepEqual(vatPriceFromNet("375",20),{net:375,vat:75,gross:450});
 assert.deepEqual(vatPriceFromNet("199,99",20),{net:199.99,vat:40,gross:239.99});
 assert.deepEqual(vatPriceFromNet("0.05",10),{net:0.05,vat:0.01,gross:0.06});
 for(const v of ["","0","-1","1.999","1e3","abc","99999999999"])assert.equal(vatPriceFromNet(v,20),null);
 assert.equal(vatPriceFromNet("375",18),null);
 assert.equal(vatPriceFromNet("1000000000",20),null);
});

test("markup with VAT saves a VAT-inclusive sale price and keeps the chosen net profit",()=>{
  const excluded={rate:20,purchaseIncludesVat:false} as const,included={rate:20,purchaseIncludesVat:true} as const;
  assert.equal(suggestedVatSaleFromMarkup("100",20,excluded),144);
  assert.equal(suggestedVatSaleFromMarkup("120",20,included),144);
  for(const [purchase,vat] of [["100",excluded],["120",included]] as const){
    const p=netProfitPreview(purchase,"144",vat);
    assert.ok(p);
    assert.deepEqual([p.saleNet,p.saleVat,p.purchaseNet,p.profit],[120,24,100,20]);
    assert.ok(Math.abs(p.markupPercent-20)<1e-9);
  }
});
test("a sale price that only covers VAT shows no profit, and a lower one a loss",()=>{
  const vat={rate:20,purchaseIncludesVat:false} as const;
  assert.equal(netProfitPreview("100","120",vat)?.profit,0);
  assert.equal(netProfitPreview("100","110",vat)?.profit,-8.33);
  assert.equal(netProfitPreview("","110",vat),null);
  assert.equal(netProfitPreview("100","",vat),null);
});
test("net price survives the round trip through the VAT-inclusive price",()=>{
  for(const rate of [1,10,20])for(let kurus=1;kurus<20000;kurus+=7){
    const net=kurus/100;
    assert.equal(priceWithoutVat(priceWithVat(net,rate)!,rate),net);
  }
});
