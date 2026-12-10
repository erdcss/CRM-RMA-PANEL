import * as Print from "expo-print";
import * as Sharing from "expo-sharing";
import {getCariStatement,b2bPrintLogoDataUri,type CariMovement,type ReportDay,type CariStatement} from "./remote-db";
import {detailedStatementHtml} from "./detailed-statement-html";
const e=(v:unknown)=>String(v??"").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/'/g,"&#39;");
export const formatMoney=(v:unknown)=>Number(v||0).toLocaleString("tr-TR",{style:"currency",currency:"TRY"});
export const formatDate=(v:unknown)=>String(v??"").slice(0,10).split("-").reverse().join(".");
const cell=(v:unknown)=>"<td>"+e(v)+"</td>";
const table=(heads:string[],rows:string)=>"<table><thead><tr>"+heads.map(h=>"<th>"+e(h)+"</th>").join("")+"</tr></thead><tbody>"+rows+"</tbody></table>";
async function share(title:string,company:string,subtitle:string,body:string){
 const html='<!doctype html><html lang="tr"><meta charset="utf-8"><style>@page{size:A4;margin:12mm}*{box-sizing:border-box}body{font:11px Arial,sans-serif;color:#142744}h1{font-size:21px;margin:6px 0}h2{font-size:15px}header{border-bottom:2px solid #163b69;padding-bottom:12px;margin-bottom:16px}table{width:100%;border-collapse:collapse;table-layout:auto}th,td{border-bottom:1px solid #dbe3ee;padding:7px 4px;vertical-align:top;overflow-wrap:anywhere}th{background:#e8f0fa;text-align:left}thead{display:table-header-group}tr{break-inside:avoid}p{line-height:1.5}.detail{background:#f4f7fb;padding:8px}.detail table{font-size:9px}footer{margin-top:16px;color:#62748c;font-size:9px}</style><header><b>'+e(company)+'</b><h1>'+e(title)+'</h1>'+e(subtitle)+'</header>'+body+'<footer>Dahili ön muhasebe raporudur. Resmî mali belge değildir.</footer></html>';
 const {uri}=await Print.printToFileAsync({html,width:595,height:842});
 if(!await Sharing.isAvailableAsync())throw Error("PDF paylaşımı desteklenmiyor.");
 await Sharing.shareAsync(uri,{mimeType:"application/pdf",UTI:".pdf",dialogTitle:title});
}
export function totals(days:ReportDay[]){
 return days.reduce((a,d)=>({sales:a.sales+Number(d.sales),purchases:a.purchases+Number(d.purchases),saleReturns:a.saleReturns+Number(d.sale_returns),purchaseReturns:a.purchaseReturns+Number(d.purchase_returns),documents:a.documents+Number(d.documents),archived:a.archived+Number(d.archived)}),{sales:0,purchases:0,saleReturns:0,purchaseReturns:0,documents:0,archived:0});
}
export async function exportPeriodReport(company:string,label:string,days:ReportDay[]){
 const t=totals(days);
 const body="<p>Net satış: <b>"+e(formatMoney(t.sales-t.saleReturns))+"</b> · Net alış: <b>"+e(formatMoney(t.purchases-t.purchaseReturns))+"</b><br>Satış iadeleri: "+e(formatMoney(t.saleReturns))+" · Alış iadeleri: "+e(formatMoney(t.purchaseReturns))+"<br>Belge sayısı: "+t.documents+" · Arşiv belgesi: "+t.archived+"</p>"+table(["Tarih","Net satış","Net alış","Satış iadesi","Alış iadesi","Belge"],days.map(d=>"<tr>"+cell(formatDate(d.day))+cell(formatMoney(Number(d.sales)-Number(d.sale_returns)))+cell(formatMoney(Number(d.purchases)-Number(d.purchase_returns)))+cell(formatMoney(d.sale_returns))+cell(formatMoney(d.purchase_returns))+cell(d.documents)+"</tr>").join(""));
 await share(label+" finans raporu",company,formatDate(days[0]?.day)+" – "+formatDate(days[days.length-1]?.day),body);
}
export async function exportCariStatement(id:number,mode:"standard"|"detailed"){
 let offset:number|null=0,company="",name="";let party:CariStatement["party"]|undefined,letterhead:CariStatement["letterhead"];
 const records:CariMovement[]=[];const seen=new Set<string>();
 while(offset!==null){
  const page=await getCariStatement(id,offset,mode,"chronological");
  company=page.storeName||company;name=page.party.name;party=page.party;letterhead=page.letterhead;
  for(const entry of page.entries){if(seen.has(String(entry.id)))throw Error("Hareketler dışa aktarılırken değişti. Tekrar deneyiniz.");seen.add(String(entry.id));records.push(entry);}
  if(page.nextOffset!==null&&page.nextOffset<=offset)throw Error("Ekstre sayfalaması tamamlanamadı.");
  offset=page.nextOffset;
 }
 const sum=(key:"debit"|"credit")=>records.reduce((a,r)=>a+Math.round(Number(r[key]||0)*100),0)/100;
 const debit=sum("debit"),credit=sum("credit"),balance=Number(records[records.length-1]?.running_balance||0);
 if(Math.abs(debit-credit-balance)>0.011)throw Error("Ekstre bakiyesi değişti; lütfen tekrar dışa aktarın.");
 if(mode==="detailed"){
  if(!party)throw Error("Cari hesabı bulunamadı.");
  const group=company.normalize("NFKC").trim().toLocaleLowerCase("tr-TR")==="çalışkan group";
  const logo=group?await b2bPrintLogoDataUri():null;
  const html=detailedStatementHtml({company,party,letterhead,records,balance,logo});
  const {uri}=await Print.printToFileAsync({html,width:595,height:842});
  if(!await Sharing.isAvailableAsync())throw Error("PDF paylaşımı desteklenmiyor.");
  await Sharing.shareAsync(uri,{mimeType:"application/pdf",UTI:".pdf",dialogTitle:"Detaylı Cari Ekstre"});return;
 }
 const rows=records.map(r=>{
  const label=[r.invoice_no?"Fatura "+r.invoice_no:r.document_no?"Belge "+r.document_no:"",r.description,r.payment_method==="card"?"Kredi kartı":r.payment_method==="bank"?"Havale/EFT":r.payment_method==="cash"?"Nakit":""].filter(Boolean).join(" · ");
  let row="<tr>"+cell(formatDate(r.document_date||r.created_at))+cell(label)+cell(formatMoney(r.debit))+cell(formatMoney(r.credit))+cell(formatMoney(r.running_balance))+"</tr>";
  if(mode==="detailed"&&r.invoice_lines?.length)row+='<tr><td colspan="5" class="detail">'+table(["Ürün / Kod","Miktar","Birim fiyat","KDV","Tutar"],r.invoice_lines.map(l=>"<tr>"+cell(l.product_name+(l.sku?" / "+l.sku:""))+cell(String(l.quantity)+" "+l.unit)+cell(l.unit_price==null?"—":formatMoney(l.unit_price))+cell(l.tax_rate==null?"—":"%"+l.tax_rate)+cell(formatMoney(l.line_total))+"</tr>").join(""))+"</td></tr>";
  else if(mode==="detailed"&&(r.invoice_no||r.invoice_kind))row+='<tr><td colspan="5" class="detail">Kaynak belgede ürün kalemi bulunamadı.</td></tr>';
  return row;
 }).join("");
 await share(mode==="detailed"?"Detaylı cari ekstre":"Standart cari ekstre",company||"Çalışkan Dükkan",name+" · "+records.length+" hareket","<h2>"+e(name)+"</h2><p>Toplam borç: "+e(formatMoney(debit))+" · Toplam alacak: "+e(formatMoney(credit))+" · Bakiye: <b>"+e(formatMoney(balance))+"</b></p>"+table(["Tarih","İşlem / belge","Borç","Alacak","Bakiye"],rows));
}
