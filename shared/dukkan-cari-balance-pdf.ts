import {jsPDF} from "jspdf";
import {autoTable} from "jspdf-autotable";
export type CariReportRow={source_cari_no?:string|null;account_code?:string|null;name:string;city?:string|null;phone?:string|null;type?:string|null;tax_number?:string|null;email?:string|null;special_code?:string|null;balance:string|number};
export type CariReport={storeName:string;generatedAt:string;company:{companyName:string;companyAddress:string;companyPhone:string;companyEmail:string};rows:CariReportRow[]};
export type ReportLogo={data:string;width:number;height:number};
const cents=(value:string|number)=>{
 const m=String(value).match(/^(-?)(\d+)(?:\.(\d{1,2}))?$/);
 if(!m)throw Error("Cari raporunda geçersiz bakiye bulundu.");
 return (m[1]?BigInt(-1):BigInt(1))*(BigInt(m[2])*BigInt(100)+BigInt((m[3]||"").padEnd(2,"0")));
};
export function summarizeCariReport(rows:CariReportRow[]){
 const debt:CariReportRow[]=[],credit:CariReportRow[]=[];
 let debtTotal=BigInt(0),creditTotal=BigInt(0);
 for(const r of rows){const n=cents(r.balance);if(n>0){debt.push(r);debtTotal+=n;}else if(n<0){credit.push(r);creditTotal-=n;}}
 const sort=(a:CariReportRow,b:CariReportRow)=>{const aN=cents(a.balance),bN=cents(b.balance),x=aN<0?-aN:aN,y=bN<0?-bN:bN;return x>y?-1:x<y?1:a.name.localeCompare(b.name,"tr");};
 debt.sort(sort);credit.sort(sort);
 return {debt,credit,debtTotal,creditTotal,net:debtTotal-creditTotal};
}
const money=(n:bigint)=>{const a=n<0?-n:n;return (n<0?"-":"")+(a/BigInt(100)).toLocaleString("tr-TR")+","+(a%BigInt(100)).toString().padStart(2,"0")+" TL";};
const cell=(v:unknown)=>String(v??"").trim()||"—";
export async function renderCariBalanceReport(report:CariReport,registerFonts:(pdf:jsPDF)=>Promise<void>,logo?:ReportLogo){
 const pdf=new jsPDF({orientation:"landscape",unit:"mm",format:"a4",compress:true});
 await registerFonts(pdf);
 const w=pdf.internal.pageSize.getWidth(),h=pdf.internal.pageSize.getHeight(),m=8,usable=w-m*2;
 const group=report.storeName.normalize("NFKC").trim().toLocaleLowerCase("tr-TR")==="çalışkan group";
 const date=new Date(report.generatedAt).toLocaleDateString("tr-TR",{timeZone:"Europe/Istanbul"});
 const summary=summarizeCariReport(report.rows);
 const font=(size:number,bold=false)=>{pdf.setFont("InvoiceUnicode",bold?"bold":"normal");pdf.setFontSize(size);pdf.setTextColor(17);};
 const fit=(s:string,x:number,y:number,width:number,size=8,bold=false)=>{font(size,bold);const tw=pdf.getTextWidth(s);if(tw>width)pdf.setFontSize(size*width/tw);pdf.text(s,x,y);};
 const header=()=>{
  pdf.setDrawColor(17);pdf.setLineWidth(.25);pdf.rect(m,7,usable,25);
  pdf.line(m+67,7,m+67,32);pdf.line(w-m-61,7,w-m-61,32);
  if(group&&logo&&logo.width>0&&logo.height>0){const s=Math.min(61/logo.width,19/logo.height);const dw=logo.width*s,dh=logo.height*s;pdf.addImage(logo.data,"PNG",m+3+(61-dw)/2,10+(19-dh)/2,dw,dh,"cari-report-logo","FAST");}
  else fit(group?"ÇALIŞKAN B2B":cell(report.company.companyName||report.storeName),m+3,21,61,17,true);
  const x=m+70,room=usable-67-61-6;
  font(8,true);pdf.text("Firma / İletişim",x,11);
  const details=[report.company.companyName||report.storeName,report.company.companyAddress,report.company.companyPhone,report.company.companyEmail,group?"b2b.ecalisgan.com":""].filter(Boolean);
  details.slice(0,5).forEach((v,i)=>fit(v,x,15+i*3.5,room,7.3,i===0));
  fit("CARİ BAKİYE RAPORU",w-m-58,14,55,11,true);
  fit("Tarih: "+date,w-m-58,20,55,8);
  fit("Mağaza: "+report.storeName,w-m-58,26,55,8);
 };
 const columns=["Cari No","Hesap Kodu","Cari Adı","İl","Telefon","Cari Tipi","Vergi No","E-posta","Özel Kod","Bakiye (TL)"];
 const widths=[17,22,55,19,25,24,24,45,19,31];
 const labels:Record<string,string>={customer:"Müşteri",supplier:"Tedarikçi",both:"Müşteri / Tedarikçi"};
 const section=(title:string,rows:CariReportRow[],total:bigint)=>{
  font(12,true);pdf.text(title,m,39);font(8);pdf.text(rows.length+" cari hesap",w-m,39,{align:"right"});
  autoTable(pdf,{startY:42,margin:{left:m,right:m,top:42,bottom:13},theme:"grid",head:[columns],body:rows.length?rows.map(r=>[cell(r.source_cari_no),cell(r.account_code),cell(r.name),cell(r.city),cell(r.phone),cell(labels[r.type||""]||r.type),cell(r.tax_number),cell(r.email),cell(r.special_code),money(cents(r.balance)<0?-cents(r.balance):cents(r.balance))]):[[{content:"Bu grupta bakiye bulunmuyor.",colSpan:10,styles:{halign:"center"}}]],
   foot:[[{content:"TOPLAM · "+rows.length+" CARİ",colSpan:9,styles:{halign:"right"}},money(total)]],showFoot:"lastPage",showHead:"everyPage",
   styles:{font:"InvoiceUnicode",fontSize:7,cellPadding:1.55,overflow:"linebreak",lineWidth:.17,lineColor:35,textColor:17,valign:"middle"},
   headStyles:{fillColor:17,textColor:255,fontStyle:"bold",fontSize:7},footStyles:{fillColor:235,textColor:17,fontStyle:"bold",fontSize:8},
   alternateRowStyles:{fillColor:248},columnStyles:Object.fromEntries(widths.map((v,i)=>[i,{cellWidth:v*usable/widths.reduce((a,b)=>a+b,0),...(i===9?{halign:"right",fontStyle:"bold"}:{})}])),rowPageBreak:"avoid",
   didDrawPage:()=>{header();font(10,true);pdf.text(title,m,39);}
  });
 };
 section("BORÇLU CARİLER",summary.debt,summary.debtTotal);
 pdf.addPage();
 section("ALACAKLI CARİLER",summary.credit,summary.creditTotal);
 let y=(pdf as jsPDF&{lastAutoTable?:{finalY:number}}).lastAutoTable?.finalY??42;
 if(y+31>h-15){pdf.addPage();header();y=40;}
 const boxW=112,bx=w-m-boxW;
 [["Toplam borçlu bakiye",summary.debtTotal],["Toplam alacaklı bakiye",summary.creditTotal],["Net bakiye (borç − alacak)",summary.net]].forEach(([label,value],i)=>{
  const yy=y+5+i*7;pdf.setDrawColor(17);pdf.setFillColor(i===2?232:255);pdf.rect(bx,yy,boxW,7,"FD");pdf.line(bx+66,yy,bx+66,yy+7);font(8,true);pdf.text(String(label),bx+2,yy+4.8);pdf.text(money(value as bigint),bx+boxW-2,yy+4.8,{align:"right"});
 });
 const pages=pdf.getNumberOfPages();
 for(let i=1;i<=pages;i++){pdf.setPage(i);pdf.setDrawColor(17);pdf.line(m,h-10,w-m,h-10);font(7);pdf.text("Dahili ön muhasebe raporu · Sıfır bakiyeli cariler dahil değildir.",m,h-6);pdf.text("Sayfa "+i+" / "+pages,w-m,h-6,{align:"right"});}
 return pdf;
}
