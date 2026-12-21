import assert from "node:assert/strict";
import {test} from "node:test";
import {calculateB2BInvoice} from "../shared/edm-b2b-billing";
import {buildB2BInvoiceUbl} from "./edm-b2b-ubl";
import {validateB2BInvoiceXml} from "./edm-ubl-validate";
import {orderDraftSource,invoicePieces,DRAFT_CALCULATION_VERSION} from "./edm-official-drafts";

// Order lines keep boxes in quantity and the box size in unitsPerBox; the
// price and total are per piece. The official invoice must be in pieces.
const uuid="11111111-2222-4333-8444-555555555555";
const issuer={party:{name:"Örnek Satıcı A.Ş.",taxId:"1234567890",taxOffice:"Merkez",city:"İstanbul",district:"Fatih",address:"Test Cd. No: 1"},alias:"urn:mail:defaultgb@example.invalid"};
const recipient={name:"Alıcı Ltd. Şti.",taxId:"9876543210",taxOffice:"Kadıköy",city:"İstanbul",district:"Kadıköy",address:"Alıcı Sk. No: 2"};
const today=new Date().toLocaleDateString("sv-SE",{timeZone:"Europe/Istanbul"});
// 4 boxes x 4 heaters at 432 TL (gross) and 1 box x 6 kettles at 350 TL (gross).
const row={order_number:"B2B-PIECES",payment_status:"SUCCESS",payment_method:"card",status:"processing",total_amount:"9012.00",
  billing_details:{taxNumber:"9876543210",companyName:"Alıcı Ltd. Şti.",city:"İstanbul",district:"Kadıköy",addressLine:"Alıcı Sk. No: 2"},
  items:[{name:"Ayak altı ısıtıcı",quantity:4,unitsPerBox:4,totalUnits:16,unitPrice:432,total:"6912.00"},{name:"Çelik ketıl",quantity:1,unitsPerBox:6,totalUnits:6,unitPrice:350,total:"2100.00"}]};

test("invoice quantity is the ordered piece count, not the box count",()=>{
  const source=orderDraftSource(row);
  assert.deepEqual(source.reasons,[]);
  assert.deepEqual(source.lines.map(l=>l.quantity),[16,6]);
  assert.equal(DRAFT_CALCULATION_VERSION,3);
});

test("piece count falls back to boxes x box size and refuses a contradicting record",()=>{
  assert.equal(invoicePieces({quantity:3,unitsPerBox:12}),36);
  assert.equal(invoicePieces({quantity:2}),2);
  assert.equal(invoicePieces({quantity:2,unitsPerBox:6,totalUnits:12}),12);
  assert.ok(Number.isNaN(invoicePieces({quantity:2,unitsPerBox:6,totalUnits:10})));
  assert.ok(Number.isNaN(invoicePieces({quantity:0,unitsPerBox:6})));
  assert.ok(Number.isNaN(invoicePieces({quantity:2,unitsPerBox:1.5})));
  assert.ok(orderDraftSource({...row,items:[{...row.items[0],totalUnits:15},row.items[1]]}).reasons.length);
});

test("UBL lines carry pieces with unit code C62 and per-piece prices; totals stay the order total",()=>{
  const source=orderDraftSource(row);
  const totals=calculateB2BInvoice(source.lines,[20,20],source.discountMinor,source.totalMinor)!;
  assert.ok(totals);
  assert.equal(totals.totalMinor,901200);
  assert.equal(totals.lines[0].unitPrice,"360.00000000");
  assert.equal(totals.lines[1].unitPrice,"291.66666667");
  const x=buildB2BInvoiceUbl({uuid,date:today,time:"10:00:00",orderDate:today,orderNumber:"B2B-PIECES",issuer,recipient,profile:"TEMELFATURA",totals,paymentMethod:"card"});
  const quantities=[...x.xml.matchAll(/<cbc:InvoicedQuantity unitCode="([^"]+)">(\d+)</g)].map(m=>[m[1],Number(m[2])]);
  assert.deepEqual(quantities,[["C62",16],["C62",6]]);
  assert.doesNotMatch(x.xml,/unitCode="BX"/);
  assert.match(x.xml,/<cbc:PayableAmount currencyID="TRY">9012.00</);
  // Line amounts are integer kuruş from the order, never unit price x quantity re-rounded:
  // 6 x 291.66666667 is written as 1750.00, not 1750.02.
  const lineAmounts=[...x.xml.matchAll(/<cac:InvoiceLine>.*?<cbc:LineExtensionAmount currencyID="TRY">([\d.]+)<.*?<cbc:PriceAmount currencyID="TRY">([\d.]+)</g)].map(m=>[m[1],m[2]]);
  assert.deepEqual(lineAmounts,[["5760.00","360.00000000"],["1750.00","291.66666667"]]);
  assert.match(x.xml,/<cac:LegalMonetaryTotal><cbc:LineExtensionAmount currencyID="TRY">7510.00</);
  for(const l of totals.lines)assert.equal(Math.round(Number(l.unitPrice)*l.quantity*100),l.originalNetMinor);
  const issues=validateB2BInvoiceXml(x.xml,{uuid,profile:"TEMELFATURA",senderTaxId:issuer.party.taxId,receiverTaxId:recipient.taxId,totalMinor:901200,issueDate:today},x.internetHeader);
  assert.deepEqual(issues.filter(i=>i.level==="error"),[]);
});

test("a 4% EFT discount on piece lines still reconciles to the order total",()=>{
  const discounted={...row,payment_method:"bank_transfer",payment_status:"bank_confirmed",total_amount:"8651.52",checkout_trace:{bankTransferDiscount:{rate:4,subtotal:"9012.00",discountAmount:"360.48",total:"8651.52"}}};
  const source=orderDraftSource(discounted);
  assert.deepEqual(source.reasons,[]);
  const totals=calculateB2BInvoice(source.lines,[20,20],source.discountMinor,source.totalMinor)!;
  assert.ok(totals);
  assert.equal(totals.totalMinor,865152);
  assert.deepEqual(totals.lines.map(l=>l.quantity),[16,6]);
});
