import {jsPDF} from "jspdf";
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
 const pdf=new jsPDF({orientation:"portrait",unit:"mm",format:"a4",compress:true});
 await registerFonts(pdf);
 const w=pdf.internal.pageSize.getWidth(),h=pdf.internal.pageSize.getHeight(),m=7,usable=w-2*m,gap=3,colW=(usable-gap)/2;
 const group=report.storeName.normalize("NFKC").trim().toLocaleLowerCase("tr-TR")==="çalışkan group";
 const date=new Date(report.generatedAt).toLocaleDateString("tr-TR",{timeZone:"Europe/Istanbul"});
 const summary=summarizeCariReport(report.rows);
 const font=(size:number,bold=false)=>{pdf.setFont("InvoiceUnicode",bold?"bold":"normal");pdf.setFontSize(size);pdf.setTextColor(17);};
 const fit=(s:string,x:number,y:number,width:number,size=8,bold=false,align:"left"|"right"="left")=>{font(size,bold);const tw=pdf.getTextWidth(s);if(tw>width)pdf.setFontSize(size*width/tw);pdf.text(s,x,y,{align});};
 const line=(x:number,y:number,x2:number,y2:number)=>{pdf.setDrawColor(17);pdf.setLineWidth(.16);pdf.line(x,y,x2,y2);};
 const rect=(x:number,y:number,width:number,height:number,fill?:number)=>{pdf.setDrawColor(17);pdf.setLineWidth(.16);if(fill!==undefined){pdf.setFillColor(fill,fill,fill);pdf.rect(x,y,width,height,"FD");}else pdf.rect(x,y,width,height,"S");};
 rect(m,7,usable,23);line(m+53,7,m+53,30);line(w-m-46,7,w-m-46,30);
 if(group&&logo&&logo.width>0&&logo.height>0){const s=Math.min(48/logo.width,18/logo.height),dw=logo.width*s,dh=logo.height*s;pdf.addImage(logo.data,"PNG",m+2.5+(48-dw)/2,9.5+(18-dh)/2,dw,dh,"cari-report-logo","FAST");}
 else fit(group?"ÇALIŞKAN B2B":cell(report.company.companyName||report.storeName),m+2,20,49,15,true);
 const details=[report.company.companyName||report.storeName,report.company.companyAddress,report.company.companyPhone,report.company.companyEmail,group?"b2b.ecalisgan.com":""].filter(Boolean);
 details.forEach((v,i)=>fit(v,m+55,11.5+i*3.7,usable-103,7,i===0));
 fit("CARİ BAKİYE RAPORU",w-m-44,13,42,10,true);fit("Tarih: "+date,w-m-44,20,42,8);fit("Sayfa: 1 / 1",w-m-44,26,42,8);
 font(8);pdf.text("Mağaza: "+report.storeName,m,35);pdf.text((summary.debt.length+summary.credit.length)+" cari hesap",w-m,35,{align:"right"});
 type Row={name:string;value:bigint;group:0|1;index:number;empty?:boolean};
 const groups=[summary.debt,summary.credit];
 const totals=[summary.debtTotal,summary.creditTotal];
 const entries:Row[]=groups.flatMap((rows,g)=>rows.length?rows.map((r,index)=>({name:cell(r.name),value:cents(r.balance)<0?-cents(r.balance):cents(r.balance),group:g as 0|1,index})): [{name:"Kayıt yok",value:BigInt(0),group:g as 0|1,index:0,empty:true}]);
 const top=38,bottom=h-28,available=bottom-top,amountW=29,noW=7,nameW=colW-amountW-noW;
 type PlanRow=Row&{lines:string[];height:number};
 type Segment={group:0|1;rows:PlanRow[];continued:boolean;last:boolean;height:number};
 function makeSegments(rows:PlanRow[]):Segment[]{
  const out:Segment[]=[];
  for(const row of rows){let seg=out[out.length-1];if(!seg||seg.group!==row.group){seg={group:row.group,rows:[],continued:row.index>0,last:false,height:10};out.push(seg);}seg.rows.push(row);seg.height+=row.height;}
  for(const seg of out){const last=seg.rows[seg.rows.length-1];seg.last=last.index===Math.max(0,groups[seg.group].length-1);if(seg.last)seg.height+=5;}
  return out;
 }
 const height=(segs:Segment[])=>segs.reduce((n,s)=>n+s.height,0)+Math.max(0,segs.length-1)*2;
 let plan:{size:number;leading:number;columns:Segment[][]}|undefined;
 // Choose the largest readable type size and a balanced sequential split.
 // The full names wrap; no row or balance is ever silently omitted.
 for(const size of [9,8.5,8,7.5,7,6.5]){
  font(size);const leading=size*25.4/72*1.12;
  const measured=entries.map(r=>{const lines=pdf.splitTextToSize(r.name,nameW-2) as string[];return {...r,lines,height:Math.max(3.6,lines.length*leading+1.25)};});
  let best:{columns:Segment[][];score:number}|undefined;
  for(let cut=1;cut<measured.length;cut++){
   const columns=[makeSegments(measured.slice(0,cut)),makeSegments(measured.slice(cut))];
   const heights=columns.map(height);
   if(Math.max(...heights)>available)continue;
   const score=Math.max(...heights)+Math.abs(heights[0]-heights[1])*.05;
   if(!best||score<best.score)best={columns,score};
  }
  if(best){plan={size,leading,columns:best.columns};break;}
 }
 if(!plan)throw Error("Cari listesi okunabilir boyutta tek A4 sayfasına sığmıyor. Eksiksiz liste için Excel raporunu kullanın.");
 const {size,leading,columns}=plan;
 columns.forEach((segments,ci)=>{
  const x=m+ci*(colW+gap);let y=top;
  for(const seg of segments){
   const label=seg.group===0?"BORÇLU CARİLER":"ALACAKLI CARİLER";
   rect(x,y,colW,5,17);font(8,true);pdf.setTextColor(255);pdf.text(label+(seg.continued?" (DEVAM)":""),x+1.5,y+3.45);pdf.text(groups[seg.group].length+" cari",x+colW-1.5,y+3.45,{align:"right"});y+=5;
   rect(x,y,colW,5,235);line(x+noW,y,x+noW,y+5);line(x+noW+nameW,y,x+noW+nameW,y+5);
   font(7,true);pdf.text("No",x+1,y+3.4);pdf.text("Cari adı",x+noW+1,y+3.4);pdf.text("Bakiye (TL)",x+colW-1,y+3.4,{align:"right"});y+=5;
   for(const row of seg.rows){
    rect(x,y,colW,row.height,row.index%2===1?248:255);
    line(x+noW,y,x+noW,y+row.height);line(x+noW+nameW,y,x+noW+nameW,y+row.height);
    const center=y+row.height/2+size*25.4/72*.29;
    fit(row.empty?"—":String(row.index+1),x+noW-1,center,noW-2,size,false,"right");
    font(size);const first=y+(row.height-row.lines.length*leading)/2+leading*.79;
    row.lines.forEach((v,i)=>pdf.text(v,x+noW+1,first+i*leading));
    fit(row.empty?"—":money(row.value).replace(/ TL$/,""),x+colW-1,center,amountW-2,size,true,"right");
    y+=row.height;
   }
   if(seg.last){rect(x,y,colW,5,235);fit("TOPLAM · "+groups[seg.group].length+" CARİ",x+1,y+3.5,colW-amountW-2,7.5,true);fit(money(totals[seg.group]),x+colW-1,y+3.5,amountW-2,8,true,"right");y+=5;}
   y+=2;
  }
 });
 const sy=h-24,sw=usable/3;
 const boxes:[string,bigint][]=[["BORÇLU TOPLAMI",summary.debtTotal],["ALACAKLI TOPLAMI",summary.creditTotal],["NET BAKİYE",summary.net]];
 boxes.forEach(([label,value],i)=>{const x=m+i*sw;rect(x,sy,sw,14,i===2?232:255);fit(label,x+2,sy+4.4,sw-4,8,true);fit(money(value),x+sw-2,sy+11,sw-4,11,true,"right");});
 font(6.7);pdf.text("Dahili ön muhasebe raporu · Sıfır bakiyeli cariler dahil değildir.",m,h-5);
 return pdf;
}
