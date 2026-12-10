import * as Print from "expo-print";
import * as Sharing from "expo-sharing";
import {b2bPrintLogoDataUri,type SalesDocument} from "./remote-db";
import {compactSalesHtml,isGroup} from "./compact-sales-html";

const e=(v:unknown)=>String(v??"").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/'/g,"&#39;");
const n=(v:unknown)=>Number(v??0).toLocaleString("tr-TR",{minimumFractionDigits:2,maximumFractionDigits:2});
const q=(v:unknown)=>Number(v??0).toLocaleString("tr-TR",{maximumFractionDigits:3});
export async function shareSalesInvoicePdf(doc:SalesDocument){
 const inv=doc.invoice,c=doc.template;
 if(!c)throw Error("Web fatura şablonu alınamadı.");
 const purchase=inv.kind.startsWith("purchase"),classic=!purchase&&c.layout==="classic";
 if(classic){
  const logo=isGroup(inv.store_name)?await b2bPrintLogoDataUri():null;
  const html=compactSalesHtml(doc,logo);
  const {uri}=await Print.printToFileAsync({html,width:c.paperSize==="a5"?420:595,height:c.paperSize==="a5"?595:842});
  if(!(await Sharing.isAvailableAsync()))throw Error("Bu cihazda PDF paylaşımı desteklenmiyor");
  await Sharing.shareAsync(uri,{UTI:".pdf",mimeType:"application/pdf",dialogTitle:"Çalışkan Dükkan Satış Belgesi"});
  return;
 }
 const company=e(c.companyName||inv.store_name), date=e(new Date(inv.issued_at).toLocaleDateString("tr-TR"));
 const perPage=classic?30:16,pages=Math.max(1,Math.ceil(doc.lines.length/perPage));
 const color= purchase||classic?"#111111":({navy:"#101c34",blue:"#123b69",emerald:"#064e3b",charcoal:"#20262e"}[c.color]||"#101c34");
 const details=c.showCompanyDetails?e(c.companyAddress)+"<br>Tel: "+e(c.companyPhone)+" · "+e(c.companyEmail)+"<br>"+e([c.companyTaxOffice,c.companyTaxNumber].filter(Boolean).join(" · ")):"";
 const party=e(inv.party_name)+(c.showPartyPhone&&inv.party_phone?"<br>Tel: "+e(inv.party_phone):"")+(c.showPartyTaxNumber&&inv.party_tax_number?"<br>VKN/TCKN: "+e(inv.party_tax_number):"");
 const cell=(v:unknown)=>"<td>"+e(v)+"</td>";
 const head=(v:unknown)=>"<th>"+e(v)+"</th>";
 const content=Array.from({length:pages},(_,p)=>{
 const rows=doc.lines.slice(p*perPage,(p+1)*perPage).map(r=>"<tr>"+(classic?cell("□ "+(c.showProductCode?r.sku:"")):"")+"<td>"+e(r.product_name)+(!classic&&c.showProductCode?"<small>"+e(r.sku)+"</small>":"")+"</td>"+cell(classic?q(r.quantity):q(r.quantity)+" "+r.unit)+(classic?cell(r.unit):"")+(c.showUnitPrice?cell(n(classic&&Number(r.quantity)>0?Number(r.line_total)/Number(r.quantity):r.unit_price)):"")+(!classic&&c.showTaxRate?cell("%"+q(r.tax_rate)):"")+cell(n(r.line_total))+"</tr>").join("");
 return '<section><header><div><b>'+company+'</b><br>'+details+'</div><div>Tarih: '+date+'<br>Belge NO: '+e(inv.invoice_no)+'<br>Sayfa: '+(p+1)+'</div></header><h2>'+e(c.documentTitle)+'</h2><div class="party"><b>'+(classic?"AD SOYAD":purchase?"TEDARİKÇİ / CARİ":"MÜŞTERİ / CARİ")+'</b><br>'+party+'</div><table><thead><tr>'+(classic?head("STOK KODU"):"")+head(c.productHeader)+head(c.quantityHeader)+(classic?head(c.unitHeader):"")+(c.showUnitPrice?head(c.priceHeader):"")+(!classic&&c.showTaxRate?head(c.taxHeader):"")+head(c.amountHeader)+'</tr></thead><tbody>'+rows+'</tbody></table><div class="bottom">'+(classic?'<div><b>AMBAR İLETİŞİM :</b> '+e(c.warehouseContact)+'<br><br><b>TESLİM EDİLEN BAĞ/KOLİ :</b> '+e(c.deliveredPackages)+'</div>':'<div></div>')+(p===pages-1?'<div class="totals">'+(classic?'Şimdi Alınan Mal: <b>'+n(inv.grand_total)+'</b><br>Toplam Bakiye: <b>'+(inv.party_balance==null?"—":n(inv.party_balance))+'</b>':'Ara Toplam: '+n(inv.subtotal)+'<br>KDV Toplamı: '+n(inv.tax_total)+'<br><b>GENEL TOPLAM: '+n(inv.grand_total)+'</b>'+(!purchase?'<br>Bu Listeden Önceki Bakiye: <b>'+(inv.party_previous_balance==null?"—":n(inv.party_previous_balance))+'</b><br>Toplam Bakiye: <b>'+(inv.party_invoice_balance==null?"—":n(inv.party_invoice_balance))+'</b>':""))+'</div>':'<div>Sonraki sayfada devam ediyor.</div>')+'</div><p>'+e(c.headerNote)+'</p><p>'+e(c.footerNote)+'</p><footer>Dahili ön muhasebe belgesidir; GİB e-Fatura veya e-Arşiv yerine geçmez. · '+(p+1)+' / '+pages+'</footer></section>';
 }).join("");
 const html='<!doctype html><html lang="tr"><meta charset="utf-8"><style>@page{margin:0}*{box-sizing:border-box}body{margin:0;font:10px Arial,sans-serif;color:'+color+'}section{padding:22px;page-break-after:always}section:last-child{page-break-after:auto}header,.bottom{display:flex;justify-content:space-between;gap:12px}header,.party{border:1px solid '+color+';padding:9px}header b{font-size:13px}h2{font-size:13px;margin:8px 0}.party{margin-bottom:8px}table{width:100%;border-collapse:collapse;font-size:9px}th,td{padding:4px;text-align:left;border-bottom:1px solid '+color+';'+(classic?'border:1px solid #111;':'')+'}td:last-child,th:last-child{text-align:right}small{display:block}.bottom{margin-top:14px;line-height:1.8}.totals{text-align:right}footer{margin-top:20px;border-top:1px solid;padding-top:5px;font-size:8px}tr{break-inside:avoid}</style>'+content+'</html>';
 const {uri}=await Print.printToFileAsync({html,width:c.paperSize==="a5"?420:595,height:c.paperSize==="a5"?595:842});
 if(!(await Sharing.isAvailableAsync()))throw Error("PDF paylaşımı desteklenmiyor");
 await Sharing.shareAsync(uri,{UTI:".pdf",mimeType:"application/pdf",dialogTitle:"Çalışkan Dükkan "+(purchase?"Alış":"Satış")+" Belgesi"});
}
