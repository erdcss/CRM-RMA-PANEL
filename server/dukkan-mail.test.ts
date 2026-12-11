import {test} from "node:test";
import assert from "node:assert/strict";
import {parseDukkanEmails,dukkanEmailField,registerServerFonts} from "./dukkan-mail";
import {renderDukkanInvoicePdf,type SalesInvoicePdfData} from "../client/src/lib/dukkan-invoice-pdf";
import {resolveInvoiceFormForStore} from "../shared/dukkan-invoice-forms";
test("multiple recipient addresses are validated and deduplicated",()=>{
 assert.deepEqual(parseDukkanEmails("one@example.com; TWO@example.com, one@example.com"),["one@example.com","TWO@example.com"]);
 assert.deepEqual(parseDukkanEmails(""),[]);
 assert.throws(()=>parseDukkanEmails("one@example.com; invalid"));
 assert.equal(dukkanEmailField.parse("one@example.com; two@example.com"),"one@example.com, two@example.com");
});
test("manual sale PDF can be rendered server-side with Turkish Unicode fonts",async()=>{
 const data:SalesInvoicePdfData={invoice:{id:1,invoice_no:"TEST-1",kind:"sale",issued_at:"2026-12-11",party_name:"Örnek Müşteri",store_name:"ÇALIŞKAN GROUP",subtotal:"100",tax_total:"20",grand_total:"120"},lines:[{id:1,quantity:1,unit_price:100,tax_rate:20,line_total:120,sku:"TEST",product_name:"Tıraş makinesi",unit:"ADET"}],template:resolveInvoiceFormForStore("sale",null,"ÇALIŞKAN GROUP"),officialInvoice:false,disclaimer:"Dahili ön muhasebe belgesi"};
 const pdf=await renderDukkanInvoicePdf(data,{registerFonts:registerServerFonts,skipBrowserLogo:true});
 assert.equal(Buffer.from(pdf.output("arraybuffer")).subarray(0,5).toString(),"%PDF-");
 assert.equal(pdf.getNumberOfPages(),1);
});
