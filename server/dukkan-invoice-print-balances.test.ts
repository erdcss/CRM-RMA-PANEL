import {test} from "node:test";
import assert from "node:assert/strict";
import {PGlite} from "@electric-sql/pglite";
import {invoicePrintBalancesSql} from "./dukkan-invoice-print-balances";
import {invoiceBalanceRows} from "../shared/dukkan-invoice-balance-rows";
import {registerServerFonts} from "./dukkan-mail";
import {renderDukkanInvoicePdf,type SalesInvoicePdfData} from "../client/src/lib/dukkan-invoice-pdf";
import {resolveInvoiceFormForStore} from "../shared/dukkan-invoice-forms";
test("same-day payments before and after the invoice are shown once; other dates and parties are excluded",async()=>{
 const db=new PGlite();
 try{
  await db.exec("CREATE TABLE dukkan_cari_entries(id bigint,store_id bigint,party_id bigint,debit numeric,credit numeric,invoice_id bigint,payment_id bigint,created_at timestamptz,corrected_document_date date); CREATE TABLE dukkan_invoices(id bigint,store_id bigint,party_id bigint,issued_at date,kind text,grand_total numeric,created_at timestamptz); CREATE TABLE dukkan_payments(id bigint,store_id bigint,party_id bigint,paid_on date,direction text,method text,note text); CREATE TABLE dukkan_cari_openings(entry_id bigint,store_id bigint,party_id bigint,opened_on date); CREATE TABLE dukkan_cari_import_entries(id bigint,entry_id bigint,store_id bigint,party_id bigint,document_date date,kind text,voided_at timestamptz,source_description text);");
  await db.exec("INSERT INTO dukkan_invoices VALUES(1,1,1,'2026-12-12','sale',21625,'2026-12-12 10:00Z'),(2,1,1,'2026-12-12','sale',100,'2026-12-12 14:00Z'),(3,1,2,'2026-12-12','purchase',1000,'2026-12-12 10:00Z'); INSERT INTO dukkan_payments VALUES(1,1,1,'2026-12-12','collection','cash',NULL),(2,1,1,'2026-12-12','collection','card',NULL),(3,1,1,'2026-12-13','collection','cash',NULL),(4,1,2,'2026-12-12','payment','bank',NULL),(5,2,1,'2026-12-12','collection','cash',NULL);");
  await db.exec("INSERT INTO dukkan_cari_entries VALUES(1,1,1,1000,0,NULL,NULL,'2026-12-11 08:00Z',NULL),(2,1,1,0,5000,NULL,1,'2026-12-12 08:00Z',NULL),(3,1,1,21625,0,1,NULL,'2026-12-12 10:00Z',NULL),(4,1,1,0,2000,NULL,2,'2026-12-12 12:00Z',NULL),(5,1,1,0,200,NULL,3,'2026-12-13 08:00Z',NULL),(6,1,1,100,0,2,NULL,'2026-12-12 14:00Z',NULL),(7,1,2,0,1000,3,NULL,'2026-12-12 10:00Z',NULL),(8,1,2,300,0,NULL,4,'2026-12-12 12:00Z',NULL),(9,2,1,0,999,NULL,5,'2026-12-12 08:00Z',NULL),(10,1,1,0,100,NULL,NULL,'2026-12-12 12:00Z',NULL); INSERT INTO dukkan_cari_import_entries VALUES(1,10,1,1,'2026-12-12','collection',NULL,'ÖDEME (POS)');");
  const sale=(await db.query<any>(invoicePrintBalancesSql,[1,1,1,null])).rows[0];
  assert.equal(Number(sale.before_balance),1000);
  assert.equal(Number(sale.after_balance),15525);
  assert.deepEqual(sale.payments.map((p:any)=>[p.method,Number(p.delta)]),[["card",-2100],["cash",-5000]]);
  const purchase=(await db.query<any>(invoicePrintBalancesSql,[1,2,3,null])).rows[0];
  assert.equal(Number(purchase.after_balance),-700);
  assert.deepEqual(invoiceBalanceRows({kind:"purchase",party_previous_balance:purchase.before_balance,party_invoice_balance:purchase.after_balance,party_same_day_payments:purchase.payments}).map(r=>[r.label,r.value]),[["Bu Listeden Önceki Bakiye",-0],["Verilen Ödeme (EFT / Havale)",-300],["Toplam Bakiye",700]]);
  const second=(await db.query<any>(invoicePrintBalancesSql,[1,1,2,null])).rows[0];assert.equal(Number(second.before_balance),22625);assert.equal(Number(second.after_balance),15625);
 }finally{await db.close();}
});
test("classic, modern and purchase PDFs reserve space for all payment rows",async()=>{
 for(const kind of ["sale","purchase"] as const)for(const layout of ["classic","modern"] as const){
  const template={...resolveInvoiceFormForStore(kind,null,"ÇALIŞKAN GROUP"),layout};
  const data:SalesInvoicePdfData={invoice:{id:1,invoice_no:"TEST",kind,issued_at:"2026-12-12",party_name:"Örnek Cari",store_name:"ÇALIŞKAN GROUP",subtotal:100,tax_total:0,grand_total:100,party_previous_balance:0,party_invoice_balance:80,party_same_day_payments:["collection","payment"].flatMap(direction=>["cash","card","bank","other","unknown"].map(method=>({direction:direction as "collection"|"payment",method,delta:direction==="collection"?-10:10})))},lines:Array.from({length:30},(_,i)=>({id:i,quantity:1,unit_price:100,tax_rate:0,line_total:100,sku:"TEST",product_name:"Ürün",unit:"ADET"})),template,officialInvoice:false,disclaimer:"Dahili belge"};
  const pdf=await renderDukkanInvoicePdf(data,{registerFonts:registerServerFonts,skipBrowserLogo:true});assert.ok(pdf.getNumberOfPages()>1);assert.equal(Buffer.from(pdf.output("arraybuffer")).subarray(0,5).toString(),"%PDF-");
 }
});
