import {test} from "node:test";
import assert from "node:assert/strict";
import {summarizeCariReport,renderCariBalanceReport,type CariReportRow} from "../shared/dukkan-cari-balance-pdf";
import {registerServerFonts} from "./dukkan-mail";
test("separates signed balances, excludes zero and calculates exact cents",()=>{
 const r=summarizeCariReport([{name:"A",balance:"2512753.70"},{name:"B",balance:"-1235649.00"},{name:"C",balance:"0.00"}]);
 assert.equal(r.debt.length,1);assert.equal(r.credit.length,1);assert.equal(r.net,BigInt("127710470"));
 assert.equal(r.debtTotal,BigInt("251275370"));assert.equal(r.creditTotal,BigInt("123564900"));
});
test("combined PDF fits 53 debtors and 17 creditors on exactly one portrait A4 page",async()=>{
 const rows:CariReportRow[]=Array.from({length:70},(_,i)=>({name:"Örnek Elektronik Ev Aletleri Ticaret "+i,city:"İstanbul",type:"customer",balance:i<53?"34500.25":"-1499.99",email:"test@example.com",account_code:String(i)}));
 const pdf=await renderCariBalanceReport({storeName:"ÇALIŞKAN GROUP",generatedAt:"2026-12-11T09:00:00Z",company:{companyName:"Çalışkan B2B",companyAddress:"İstoç, Bağcılar",companyEmail:"",companyPhone:""},rows},registerServerFonts);
 assert.equal(pdf.getNumberOfPages(),1);
 assert.ok(Math.abs(pdf.internal.pageSize.getWidth()-210)<0.1);
 assert.ok(Math.abs(pdf.internal.pageSize.getHeight()-297)<0.1);
 assert.equal(Buffer.from(pdf.output("arraybuffer")).subarray(0,5).toString(),"%PDF-");
});
test("empty reports still render both sections on one page",async()=>{
 const pdf=await renderCariBalanceReport({storeName:"Örnek Mağaza",generatedAt:"2026-12-11T09:00:00Z",company:{companyName:"",companyAddress:"",companyEmail:"",companyPhone:""},rows:[]},registerServerFonts);
 assert.equal(pdf.getNumberOfPages(),1);
});

test("oversized reports fail explicitly instead of dropping balances or producing tiny text",async()=>{
 const rows:CariReportRow[]=Array.from({length:300},(_,i)=>({name:"Örnek cari "+i,balance:"1.00"}));
 await assert.rejects(renderCariBalanceReport({storeName:"Örnek",generatedAt:"2026-12-11T09:00:00Z",company:{companyName:"",companyAddress:"",companyEmail:"",companyPhone:""},rows},registerServerFonts),/tek A4/);
});
