import {jsPDF} from "jspdf";
type Line={name:string;sku?:string|null;unit?:string|null;quantity:string;unit_price:string;tax_rate:string;line_total:string};
export type DailyEntry={id:string;kind:string;at:string;title:string;detail:string|null;amount:string|number|null;invoice?:{subtotal?:string;tax_total?:string;shipping_type?:string|null;lines:Line[]};payment?:{method:string;document_no?:string|null;note?:string|null;bank?:string|null}};
export type DailyReport={storeName:string;generatedAt:string;company:{name:string;address:string;phone:string;email:string};entries:DailyEntry[]};
export type ReportLogo={data:string;width:number;height:number};
const NAVY=[18,42,81] as const,YELLOW=[255,205,31] as const,PALE=[240,245,252] as const,INK=[20,43,78] as const,GREY=[100,116,139] as const,LINE=[214,225,239] as const;
type Color=readonly [number,number,number];
const cents=(v:unknown)=>{const n=Number(v??0);if(!Number.isFinite(n))throw Error("Günlük raporda geçersiz tutar var.");return Math.round(n*100);};
const money=(v:number)=>(v/100).toLocaleString("tr-TR",{minimumFractionDigits:2,maximumFractionDigits:2})+" TL";
const quantity=(v:unknown)=>Number(v).toLocaleString("tr-TR",{maximumFractionDigits:3});
const methods:Record<string,string>={cash:"Nakit",bank:"Havale / EFT",card:"Kart",other:"Diğer"};
const directions:Record<string,string>={received:"Alınan",issued:"Verilen",sale:"Satış siparişi",purchase:"Alış siparişi",collection:"Tahsilat",payment:"Ödeme",deposit:"Para yatırma",withdrawal:"Para çekme",cash:"Nakit",bank:"Havale / EFT"};
const words=(v:string|null)=>String(v||"").split(" · ").map(x=>directions[x]||x).join(" · ")||"—";
const sections:[string,string[]][]=[["SATIŞ FATURALARI",["sale"]],["ALIŞ FATURALARI",["purchase"]],["SATIŞ İADELERİ",["sale_return"]],["ALIŞ İADELERİ",["purchase_return"]],["TAHSİLATLAR",["collection"]],["ÖDEMELER",["payment"]],["BANKA HAREKETLERİ",["bank"]],["ÇEK VE SENETLER",["cheque","promissory"]],["SİPARİŞLER",["order"]],["DİĞER CARİ HAREKETLER",["cari"]]];
export function summarizeDailyOperations(entries:DailyEntry[]){
 const total=(kind:string,test:(e:DailyEntry)=>boolean=()=>true)=>entries.filter(e=>e.kind===kind&&test(e)).reduce((n,e)=>n+cents(e.amount),0);
 return {sales:total("sale")-total("sale_return"),purchases:total("purchase")-total("purchase_return"),collections:total("collection"),payments:total("payment"),
  cashIn:total("collection",e=>e.payment?.method==="cash"),cashOut:total("payment",e=>e.payment?.method==="cash")};
}
export async function renderDailyOperationsPdf(report:DailyReport,registerFonts:(pdf:jsPDF)=>Promise<void>,logo?:ReportLogo){
 const pdf=new jsPDF({orientation:"portrait",unit:"mm",format:"a4",compress:true,putOnlyUsedFonts:true});
 await registerFonts(pdf);
 const M=10,W=190,R=M+W,BOTTOM=280,at=new Date(report.generatedAt),tz="Europe/Istanbul";
 const day=at.toLocaleDateString("tr-TR",{timeZone:tz,day:"numeric",month:"long",year:"numeric",weekday:"long"});
 const time=(v:string)=>new Date(v).toLocaleTimeString("tr-TR",{timeZone:tz,hour:"2-digit",minute:"2-digit"});
 const font=(size:number,bold=false,color:Color=INK)=>{pdf.setFont("InvoiceUnicode",bold?"bold":"normal");pdf.setFontSize(size);pdf.setTextColor(color[0],color[1],color[2]);};
 const fill=(x:number,y:number,w:number,h:number,c:Color)=>{pdf.setFillColor(c[0],c[1],c[2]);pdf.rect(x,y,w,h,"F");};
 const rule=(y:number,x=M,x2=R)=>{pdf.setDrawColor(LINE[0],LINE[1],LINE[2]);pdf.setLineWidth(.2);pdf.line(x,y,x2,y);};
 const text=(v:string,x:number,y:number,size:number,o:{bold?:boolean;color?:Color;max?:number;align?:"left"|"right"|"center"}={})=>{font(size,o.bold,o.color);const w=pdf.getTextWidth(v);if(o.max&&w>o.max)pdf.setFontSize(size*o.max/w);pdf.text(v,x,y,{align:o.align||"left"});};
 const wrap=(v:string,w:number,size:number,bold=false):string[]=>{font(size,bold);return pdf.splitTextToSize(v||"—",w) as string[];};
 let y=0;
 const header=(first:boolean)=>{
  if(!first){fill(0,0,210,13,NAVY);fill(0,13,210,1.2,YELLOW);text("ÇALIŞKAN DÜKKAN",M,8.4,10,{bold:true,color:[255,255,255]});text("Günlük İşlem Raporu · "+day,R,8.4,8,{color:[255,255,255],align:"right"});y=20;return;}
  fill(0,0,210,36,NAVY);fill(0,36,210,1.6,YELLOW);
  pdf.setFillColor(255,255,255);pdf.roundedRect(M,7,54,22,2.5,2.5,"F");
  if(logo&&logo.width>0&&logo.height>0){const s=Math.min(48/logo.width,17/logo.height),w=logo.width*s,h=logo.height*s;pdf.addImage(logo.data,"PNG",M+27-w/2,18-h/2,w,h,"daily-logo","FAST");}
  else text("ÇALIŞKAN B2B",M+27,20,14,{bold:true,align:"center",max:48});
  text("GÜNLÜK İŞLEM RAPORU",R,14.5,15,{bold:true,color:[255,255,255],align:"right"});
  text(day,R,21,9.5,{bold:true,color:YELLOW,align:"right"});
  text(report.storeName+" · Hazırlanma saati "+time(report.generatedAt),R,27,7.5,{color:[214,226,242],align:"right",max:120});
  y=43;
  const info=[report.company.name,report.company.address,report.company.phone&&"Tel: "+report.company.phone,report.company.email].filter(Boolean).join("  ·  ");
  for(const l of wrap(info,W,7.2).slice(0,2)){text(l,M,y,7.2,{color:GREY});y+=3.6;}
  y+=2;
 };
 const room=(h:number)=>{if(y+h<=BOTTOM)return false;pdf.addPage();header(false);return true;};
 header(true);
 const s=summarizeDailyOperations(report.entries);
 const cards:[string,number,string][]=[["NET SATIŞ",s.sales,"İadeler düşülmüş"],["NET ALIŞ",s.purchases,"İadeler düşülmüş"],["TAHSİLAT",s.collections,"Nakit: "+money(s.cashIn)],["ÖDEME",s.payments,"Nakit: "+money(s.cashOut)]];
 const cw=(W-9)/4;
 cards.forEach(([label,value,note],i)=>{const x=M+i*(cw+3);fill(x,y,cw,20,PALE);fill(x,y,1.4,20,i%2?NAVY:YELLOW);text(label,x+4,y+5.4,7,{bold:true,color:GREY});text(money(value),x+4,y+12,11,{bold:true,max:cw-6});text(note,x+4,y+17,6.4,{color:GREY,max:cw-6});});
 y+=26;
 if(!report.entries.length){fill(M,y,W,16,PALE);text("Bugün henüz kayıtlı işlem yok.",M+W/2,y+9.6,9.5,{align:"center"});}
 const entries=[...report.entries].sort((a,b)=>new Date(a.at).getTime()-new Date(b.at).getTime());
 const known=new Set(sections.flatMap(([,k])=>k)),others=entries.filter(e=>!known.has(e.kind));
 const groups=[...sections.map(([title,kinds])=>({title,rows:entries.filter(e=>kinds.includes(e.kind))})),{title:"DİĞER İŞLEMLER",rows:others}].filter(g=>g.rows.length);
 for(const {title,rows} of groups){
  const invoices=rows.some(r=>r.invoice),sum=rows.reduce((n,r)=>n+cents(r.amount),0),priced=rows.some(r=>r.amount!=null);
  const bar=(continued=false)=>{fill(M,y,W,7,NAVY);fill(M,y,1.6,7,YELLOW);text(title+(continued?" (devam)":""),M+4,y+4.8,8.4,{bold:true,color:[255,255,255]});if(!continued)text(rows.length+" kayıt"+(priced?"  ·  "+money(sum):""),R-3,y+4.8,8,{bold:true,color:[255,255,255],align:"right"});y+=7;};
  const heads=()=>{if(invoices)return;fill(M,y,W,5.5,PALE);text("SAAT",M+2,y+3.8,6.6,{bold:true,color:GREY});text("CARİ / HESAP",M+17,y+3.8,6.6,{bold:true,color:GREY});text("AÇIKLAMA",M+82,y+3.8,6.6,{bold:true,color:GREY});text("TUTAR",R-2,y+3.8,6.6,{bold:true,color:GREY,align:"right"});y+=5.5;};
  room(26);bar();heads();
  for(const r of rows){
   if(r.invoice){
    const inv=r.invoice,names=wrap(r.title,W-70,8.6,true);
    if(room(24+names.length*3.8))bar(true);
    y+=2;const top=y;names.forEach((l,i)=>text(l,M+17,y+4+i*3.8,8.6,{bold:true}));
    text(time(r.at),M+2,top+4,8,{bold:true});text(money(cents(r.amount)),R-2,top+4,9.6,{bold:true,align:"right"});
    y+=4+(names.length-1)*3.8;
    text([r.detail,inv.shipping_type&&"Gönderim: "+inv.shipping_type].filter(Boolean).join("  ·  "),M+17,y+4.2,7,{color:GREY,max:W-20});y+=6.6;
    const lineHead=()=>{fill(M+17,y,W-17,4.8,PALE);([["ÜRÜN",M+19,"left"],["MİKTAR",M+124,"right"],["BİRİM FİYAT",M+149,"right"],["KDV",M+162,"right"],["TUTAR",R-2,"right"]] as const).forEach(([v,x,a])=>text(v,x,y+3.4,6.2,{bold:true,color:GREY,align:a}));y+=4.8;};
    if(inv.lines.length)lineHead();
    for(const l of inv.lines){
     const n=wrap(l.name+(l.sku?"  ("+l.sku+")":""),88,7.2),h=n.length*3.3+1.8;
     if(room(h)){bar(true);text(r.title+" · "+(r.detail||"")+" (devam)",M+17,y+4,7,{color:GREY,max:W-20});y+=6;lineHead();}
     n.forEach((v,i)=>text(v,M+19,y+3.4+i*3.3,7.2));
     text(quantity(l.quantity)+" "+(l.unit||"adet"),M+124,y+3.4,7.2,{align:"right",max:16});text(money(cents(l.unit_price)),M+149,y+3.4,7.2,{align:"right",max:24});text("%"+quantity(l.tax_rate),M+162,y+3.4,7.2,{align:"right"});text(money(cents(l.line_total)),R-2,y+3.4,7.2,{align:"right",bold:true,max:25});
     y+=h;rule(y,M+17);
    }
    if(inv.subtotal!=null){if(room(6))bar(true);text("Ara toplam: "+money(cents(inv.subtotal))+"   ·   KDV: "+money(cents(inv.tax_total))+"   ·   Genel toplam: "+money(cents(r.amount)),R-2,y+4,7.2,{align:"right",bold:true});y+=6;}
    pdf.setDrawColor(NAVY[0],NAVY[1],NAVY[2]);pdf.setLineWidth(.25);pdf.line(M,y,R,y);
   }else{
    const p=r.payment,detail=p?[methods[p.method]||p.method,p.bank,p.document_no&&"Belge: "+p.document_no,p.note].filter(Boolean).join(" · "):words(r.detail);
    const a=wrap(r.title,62,7.8,true),b=wrap(detail,74,7.4),h=Math.max(a.length,b.length)*3.5+2.6;
    if(room(h)){bar(true);heads();}
    text(time(r.at),M+2,y+4,7.6);a.forEach((v,i)=>text(v,M+17,y+4+i*3.5,7.8,{bold:true}));b.forEach((v,i)=>text(v,M+82,y+4+i*3.5,7.4));
    text(r.amount==null?"—":money(cents(r.amount)),R-2,y+4,8,{bold:true,align:"right",max:32});y+=h;rule(y);
   }
  }
  y+=5;
 }
 const pages=pdf.getNumberOfPages();
 for(let i=1;i<=pages;i++){pdf.setPage(i);fill(M,286,W,.5,YELLOW);text("Çalışkan Dükkan · Dahili günlük rapor · b2b.ecalisgan.com",M,291,6.6,{color:GREY});text("Sayfa "+i+" / "+pages,R,291,6.6,{color:GREY,align:"right"});}
 return pdf;
}
