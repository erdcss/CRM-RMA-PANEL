import {jsPDF} from "jspdf";
import {registerInvoiceFonts} from "./dukkan-vector-pdf";
import {isCaliskanGroup,loadB2BPrintLogo} from "./dukkan-b2b-print-logo";
import type {Statement} from "@/components/dukkan-cari-actions-drawer";
export type StatementLetterhead={companyName:string;companyAddress:string;companyPhone:string;companyEmail:string;showCompanyDetails:boolean};
type Entry=Statement["entries"][number];
const fmt=(v:unknown)=>v==null?"—":Number(v).toLocaleString("tr-TR",{minimumFractionDigits:2,maximumFractionDigits:2});
const str=(v:unknown)=>String(v??"").trim()||"—";
export async function renderDetailedStatementPdf(statement:Statement,label:(e:Entry)=>string,date:(s:string)=>string){
 const pdf=new jsPDF({orientation:"portrait",unit:"mm",format:"a4",compress:true,putOnlyUsedFonts:true});
 await registerInvoiceFonts(pdf);
 const group=isCaliskanGroup(statement.storeName),logo=group?await loadB2BPrintLogo():null,c=statement.letterhead;
 const X=3.5,R=206.5,W=R-X,limit=282;
 const widths=[23,27,32,49,24,24,24],productWidths=[28,67,16,16,27,17,26];
 const ending=statement.entries.at(-1)?.running_balance??0;
 let running=0;
 for(const entry of statement.entries){
  const values=[entry.debit,entry.credit,entry.running_balance].map(Number);
  if(values.some(v=>!Number.isFinite(v)))throw Error("Ekstrede geçersiz tutar var.");
  running+=Math.round(values[0]*100)-Math.round(values[1]*100);
  if(Math.abs(running-Math.round(values[2]*100))>1)throw Error("Cari ekstre bakiyesi değişti. Tekrar yükleyin.");
 }
 const font=(size=7,bold=false)=>{pdf.setFont("InvoiceUnicode",bold?"bold":"normal");pdf.setFontSize(size);};
 const text=(v:unknown,x:number,y:number,size=7,bold=false,max?:number,align:"left"|"center"|"right"="left",white=false)=>{
  font(size,bold);const t=str(v),w=pdf.getTextWidth(t);if(max&&w>max)pdf.setFontSize(size*max/w);
  pdf.setTextColor(white?255:0);pdf.text(t,x,y,{align});
 };
 const box=(x:number,y:number,w:number,h:number,black=false)=>{pdf.setLineWidth(.18);pdf.setDrawColor(0);if(black){pdf.setFillColor(0,0,0);pdf.rect(x,y,w,h,"FD");}else pdf.rect(x,y,w,h);};
 const lines=(v:unknown,w:number,size:number,bold=false):string[]=>{font(size,bold);return pdf.splitTextToSize(str(v),w) as string[];};
 const rule=(x:number,y:number,x2:number,y2:number)=>{pdf.setDrawColor(0);pdf.setLineWidth(.18);pdf.line(x,y,x2,y2);};
 let y=0;
 const rowHeight=(cells:unknown[],ws:number[],size:number,bold=false)=>Math.max(5.5,...cells.map((v,i)=>lines(v,ws[i]-2,size,bold).length*size*.43+2));
 const drawRow=(cells:unknown[],ws:number[],x:number,head=false,size=7,nums:number[]=[],lastBold=true)=>{
  const h=rowHeight(cells,ws,size,head);let px=x;
  cells.forEach((v,i)=>{
   box(px,y,ws[i],h,head);
   const bold=head||(lastBold&&i===cells.length-1),ls=lines(v,ws[i]-2,size,bold);
   ls.forEach((l,j)=>text(l,head?px+ws[i]/2:nums.includes(i)?px+ws[i]-1:px+1,y+size*.36+1+j*size*.43,size,bold,ws[i]-2,head?"center":nums.includes(i)?"right":"left",head));
   px+=ws[i];
  });y+=h;
 };
 const ledgerHead=()=>drawRow(["TARİH","İŞLEM","BELGE NO","AÇIKLAMA","BORÇ","ALACAK","BAKİYE"],widths,X,true,7);
 const productHead=()=>drawRow(["STOK KODU","ÜRÜN / HİZMET","MİKTAR","BİRİM","BİRİM FİYAT","KDV","TUTAR"],productWidths,X+3,true,6.6);
 const startPage=()=>{
  y=4;box(X,y,W,24);rule(64,y+2,64,y+22);rule(158,y+2,158,y+22);
  if(logo){
   const ratio=Math.min(56/logo.width,20/logo.height),w=logo.width*ratio,h=logo.height*ratio;
   pdf.addImage(logo.toDataURL("image/png"),"PNG",X+(60-w)/2,y+(24-h)/2,w,h,undefined,"FAST");
  }else text(group?"ÇALIŞKAN B2B":c?.companyName||statement.storeName,X+2,y+13,12,true,56);
  if(c?.showCompanyDetails!==false){
   const address=lines(c?.companyAddress||"—",73,6.7);address.slice(0,3).forEach((l,i)=>text(l,83,y+4+i*3,6.7,false,73));
   text("Adres :",66,y+4,6.8,true);text("Tel :",66,y+14,6.8,true);text(c?.companyPhone||"—",83,y+14,6.8,false,73);
   text("E-posta :",66,y+18,6.8,true);text(c?.companyEmail||"—",83,y+18,6.8,false,73);
   if(group){text("Web :",66,y+22,6.8,true);text("b2b.ecalisgan.com",83,y+22,7,true,73);}
  }
  text("Rapor Tarihi :",160,y+5,7,true);text(new Date().toLocaleDateString("tr-TR",{timeZone:"Europe/Istanbul"}),R-2,y+5,7,false,24,"right");
  text("Toplam Hareket :",160,y+12,7,true);text(statement.entries.length,R-2,y+12,7,true,18,"right");
  y+=27;box(X,y,W,9);text("DETAYLI CARİ EKSTRE",X+2,y+6.2,12,true);y+=12;
  box(X,y,W,12);rule(X,y+6,R,y+6);text("AD SOYAD :",X+2,y+4,7.5,true);text(statement.party.name,40,y+4,8,true,164);
  text("Cari No: "+str(statement.party.source_cari_no||statement.party.id),X+2,y+10,7);text("Hesap Kodu: "+str(statement.party.account_code),70,y+10,7);y+=16;ledgerHead();
 };
 const next=()=>{pdf.addPage();startPage();};
 const cells=(r:Entry,continued=false)=>[date(r.document_date||r.created_at)+(r.due_date?"\nVade: "+date(r.due_date):""),continued?"Fatura Devamı":label(r),r.invoice_no||r.document_no||"—",continued?"Ürün kalemleri (devam)":r.description||"—",continued?"—":fmt(r.debit),continued?"—":fmt(r.credit),continued?"—":fmt(r.running_balance)];
 startPage();
 for(const entry of statement.entries){
  const row=cells(entry),items=entry.invoice_lines||[];
  const pCells=(l:NonNullable<Entry["invoice_lines"]>[number])=>[l.sku||"—",l.product_name,l.quantity,l.unit,fmt(l.discounted_unit_price??l.unit_price),l.tax_rate==null?"—":"%"+l.tax_rate,fmt(l.line_total)];
  const min=rowHeight(row,widths,7)+(items.length?rowHeight(pCells(items[0]),productWidths,6.6)+8:0);
  if(y+min>limit)next();
  if(y+rowHeight(row,widths,7)>limit)throw Error("Ekstre açıklaması tek sayfaya sığmıyor.");
  drawRow(row,widths,X,false,7,[4,5,6]);
  if(items.length){
   y+=1.2;productHead();
   for(const l of items){
    const p=pCells(l),h=rowHeight(p,productWidths,6.6);
    if(y+h>limit){next();drawRow(cells(entry,true),widths,X,false,7,[4,5,6]);y+=1.2;productHead();}
    if(y+h>limit)throw Error("Ürün açıklaması tek sayfaya sığmıyor.");
    drawRow(p,productWidths,X+3,false,6.6,[4,6]);
   }
   y+=1.2;
  }
 }
 if(!statement.entries.length){text("Bu cari hesap için henüz işlem yok.",X+2,y+6,8);y+=10;}
 if(y+13>limit)next();
 y+=3;box(128,y,78.5,9);rule(164,y,164,y+9);text("SON BAKİYE",130,y+6,9,true,32);text(fmt(ending)+" TL",R-2,y+6,10,true,40,"right");
 const pages=pdf.getNumberOfPages();
 for(let p=1;p<=pages;p++){pdf.setPage(p);text("Sayfa : "+p+" / "+pages,160,23,7,true);text("İşyeri içi ön muhasebe ekstresi",X,290,6);text(p+" / "+pages,R,290,6,false,20,"right");}
 return pdf;
}
