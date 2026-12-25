import {jsPDF} from "jspdf";
type Line={name:string;sku?:string|null;unit?:string|null;quantity:string;unit_price:string;tax_rate:string;line_total:string};
export type DailyEntry={id:string;kind:string;at:string;title:string;detail:string|null;amount:string|number|null;invoice?:{subtotal?:string;tax_total?:string;shipping_type?:string|null;lines:Line[]};payment?:{method:string;document_no?:string|null;note?:string|null;bank?:string|null}};
export type DailyReport={storeName:string;generatedAt:string;company:{name:string;address:string;phone:string;email:string};entries:DailyEntry[]};
export type ReportLogo={data:string;width:number;height:number};
const cents=(v:unknown)=>{const n=Number(v??0);if(!Number.isFinite(n))throw Error("Günlük raporda geçersiz tutar var.");return Math.round(n*100);};
const money=(v:number)=>(v/100).toLocaleString("tr-TR",{minimumFractionDigits:2,maximumFractionDigits:2});
const number=(v:unknown)=>Number(v).toLocaleString("tr-TR",{maximumFractionDigits:3});
const methods:Record<string,string>={cash:"Nakit",bank:"Havale / EFT",card:"Kart",other:"Diğer"};
// Only trade and money movements belong in this report. Returns sit in their own
// invoice section with a minus sign; every other kind is left out on purpose.
const kinds=["sale","sale_return","purchase","purchase_return","collection","payment"];
const column:Record<string,0|1|2|3>={sale:0,sale_return:0,purchase:1,purchase_return:1,collection:2,payment:3};
const signed=(e:DailyEntry)=>e.kind.endsWith("_return")?-cents(e.amount):cents(e.amount);
export function dailyReportRows(entries:DailyEntry[]){
 return entries.filter(e=>kinds.includes(e.kind)).sort((a,b)=>kinds.indexOf(a.kind)-kinds.indexOf(b.kind)||new Date(a.at).getTime()-new Date(b.at).getTime());
}
/** Column totals in cents: sales, purchases, collections, payments. */
export function dailyReportTotals(entries:DailyEntry[]){
 const totals=[0,0,0,0];for(const e of dailyReportRows(entries))totals[column[e.kind]]+=signed(e);return totals;
}
const SECTIONS=[["SATIŞLAR","SATIŞ TOPLAMI"],["ALIŞLAR","ALIŞ TOPLAMI"],["TAHSİLATLAR","TAHSİLAT TOPLAMI"],["ÖDEMELER","ÖDEME TOPLAMI"]] as const;
function describe(e:DailyEntry,time:string):string[]{
 if(e.payment)return [[time,methods[e.payment.method]||e.payment.method,e.payment.bank,e.payment.document_no&&"Belge "+e.payment.document_no,e.payment.note].filter(Boolean).join(" · ")];
 const type=e.kind==="sale_return"?"Satış iadesi":e.kind==="purchase_return"?"Alış iadesi":"Fatura";
 return [time+" · "+type+(e.detail?" "+e.detail:""),...(e.invoice?.lines||[]).map(l=>number(l.quantity)+" "+(l.unit||"adet")+" × "+l.name+" · "+money(cents(l.unit_price))+(Number(l.tax_rate)>0?" + %"+number(l.tax_rate)+" KDV":""))];
}
type Text={v:string;name:boolean};
type Row={no:number;value:number;texts:Text[]};
type Block={page:number;col:0|1;y:number;h:number;section:number}&({type:"head";continued:boolean}|{type:"row";row:Row;from:number;take:number}|{type:"empty"}|{type:"total"});
/** Same layout as the account balance report: framed letterhead, black section
 * bars in two columns and total boxes at the foot. */
export async function renderDailyOperationsPdf(report:DailyReport,registerFonts:(pdf:jsPDF)=>Promise<void>,logo?:ReportLogo){
 const pdf=new jsPDF({orientation:"portrait",unit:"mm",format:"a4",compress:true,putOnlyUsedFonts:true});
 await registerFonts(pdf);
 const w=210,h=297,m=7,usable=w-2*m,gap=3,colW=(usable-gap)/2,noW=7,amountW=25,nameW=colW-noW-amountW,top=38,bottom=h-28,tz="Europe/Istanbul";
 const group=report.storeName.normalize("NFKC").trim().toLocaleLowerCase("tr-TR")==="çalışkan group";
 const at=new Date(report.generatedAt),date=at.toLocaleDateString("tr-TR",{timeZone:tz,day:"2-digit",month:"2-digit",year:"numeric"}),weekday=at.toLocaleDateString("tr-TR",{timeZone:tz,weekday:"long"});
 const clock=(v:string)=>new Date(v).toLocaleTimeString("tr-TR",{timeZone:tz,hour:"2-digit",minute:"2-digit"});
 const font=(size:number,bold=false,white=false)=>{pdf.setFont("InvoiceUnicode",bold?"bold":"normal");pdf.setFontSize(size);pdf.setTextColor(white?255:17);};
 const fit=(s:string,x:number,y:number,width:number,size=8,bold=false,align:"left"|"right"="left",white=false)=>{font(size,bold,white);const tw=pdf.getTextWidth(s);if(tw>width)pdf.setFontSize(size*width/tw);pdf.text(s,x,y,{align});};
 const line=(x:number,y:number,x2:number,y2:number)=>{pdf.setDrawColor(17);pdf.setLineWidth(.16);pdf.line(x,y,x2,y2);};
 const rect=(x:number,y:number,width:number,height:number,shade?:number)=>{pdf.setDrawColor(17);pdf.setLineWidth(.16);if(shade===undefined)pdf.rect(x,y,width,height,"S");else{pdf.setFillColor(shade,shade,shade);pdf.rect(x,y,width,height,"FD");}};
 const entries=dailyReportRows(report.entries),totals=dailyReportTotals(report.entries);
 const small=(size:number)=>size*.86,lead=(size:number)=>size*.415,PAD=1.7;
 const plan=(size:number,streams:number[][],columns:(0|1)[][])=>{
  const blocks:Block[]=[];let pages=1;
  const measured=SECTIONS.map((_,s)=>entries.filter(e=>column[e.kind]===s).map((e,i):Row=>{
   const wrap=(v:string,name:boolean):Text[]=>{font(name?size:small(size),name);return (pdf.splitTextToSize(v||"—",nameW-2.4) as string[]).map(v=>({v,name}));};
   return {no:i+1,value:signed(e),texts:[...wrap(e.title,true),...describe(e,clock(e.at)).flatMap(v=>wrap(v,false))]};
  }));
  streams.forEach((sections,k)=>{
   const cols=columns[k];let page=1,c=0,y=top;
   const next=()=>{c++;if(c===cols.length){c=0;page++;pages=Math.max(pages,page);}y=top;};
   const put=(b:any,height:number)=>{blocks.push({...b,page,col:cols[c],y,h:height});y+=height;};
   for(const section of sections){
    const rows=measured[section],full=(r:Row)=>r.texts.length*lead(size)+PAD;
    if(y>top&&y+10+Math.min(rows.length?full(rows[0]):5,40)+5>bottom)next();
    put({type:"head",section,continued:false},10);
    if(!rows.length)put({type:"empty",section},5);
    for(const row of rows){
     let from=0;
     // A row moves whole; only one longer than a column is split.
     if(y+full(row)>bottom-5&&full(row)<=bottom-5-top-10){next();put({type:"head",section,continued:true},10);}
     while(from<row.texts.length){
      const room=Math.floor((bottom-5-y-PAD)/lead(size));
      if(room<1){next();put({type:"head",section,continued:true},10);continue;}
      const take=Math.min(room,row.texts.length-from);put({type:"row",section,row,from,take},take*lead(size)+PAD);from+=take;
     }
    }
    put({type:"total",section},5);y+=2;
   }
  });
  return {blocks,pages,size};
 };
 // Trade on the left and money on the right. A busy day runs on through both
 // columns, and only a very long one needs a second page.
 let layout:ReturnType<typeof plan>|undefined;
 for(const size of [8.5,8,7.5]){const p=plan(size,[[0,1],[2,3]],[[0],[1]]);if(p.pages===1){layout=p;break;}}
 if(!layout)for(const size of [8.5,8,7.5,7,6.5]){layout=plan(size,[[0,1,2,3]],[[0,1]]);if(layout.pages===1)break;}
 const {blocks,pages,size}=layout!;
 for(let page=1;page<=pages;page++){
  if(page>1)pdf.addPage();
  rect(m,7,usable,23);line(m+53,7,m+53,30);line(w-m-46,7,w-m-46,30);
  if(logo&&logo.width>0&&logo.height>0){const s=Math.min(48/logo.width,18/logo.height),dw=logo.width*s,dh=logo.height*s;pdf.addImage(logo.data,"PNG",m+2.5+(48-dw)/2,9.5+(18-dh)/2,dw,dh,"daily-logo","FAST");}
  else fit("ÇALIŞKAN B2B",m+2,20,49,15,true);
  [report.company.name||report.storeName,report.company.address,report.company.phone,report.company.email,group?"b2b.ecalisgan.com":""].filter(Boolean).forEach((v,i)=>fit(v,m+55,11.5+i*3.7,usable-103,7,i===0));
  fit("GÜNLÜK İŞLEM RAPORU",w-m-44,13,42,10,true);fit("Tarih: "+date+" "+weekday,w-m-44,20,42,8);fit("Sayfa: "+page+" / "+pages,w-m-44,26,42,8);
  fit("Mağaza: "+report.storeName,m,35,usable-40,8);fit(entries.length+" işlem",w-m,35,38,8,false,"right");
  for(const b of blocks.filter(b=>b.page===page)){
   const x=m+b.col*(colW+gap),y=b.y,count=entries.filter(e=>column[e.kind]===b.section).length;
   if(b.type==="head"){
    rect(x,y,colW,5,17);fit(SECTIONS[b.section][0]+(b.continued?" (DEVAM)":""),x+1.5,y+3.45,colW-25,8,true,"left",true);fit(count+" işlem",x+colW-1.5,y+3.45,22,8,true,"right",true);
    rect(x,y+5,colW,5,235);line(x+noW,y+5,x+noW,y+10);line(x+noW+nameW,y+5,x+noW+nameW,y+10);
    fit("No",x+1,y+8.4,noW-1,7,true);fit("Cari adı / detay",x+noW+1,y+8.4,nameW-2,7,true);fit("Tutar (TL)",x+colW-1,y+8.4,amountW-2,7,true,"right");
   }else if(b.type==="total"){
    rect(x,y,colW,5,235);fit("TOPLAM · "+count+" İŞLEM",x+1,y+3.5,colW-amountW-10,7.5,true);fit(money(totals[b.section])+" TL",x+colW-1,y+3.5,amountW+6,8,true,"right");
   }else{
    rect(x,y,colW,b.h,b.type==="row"&&b.row.no%2===0?248:255);line(x+noW,y,x+noW,y+b.h);line(x+noW+nameW,y,x+noW+nameW,y+b.h);
    if(b.type==="empty"){fit("Kayıt yok",x+noW+1,y+3.5,nameW-2,8);continue;}
    const base=y+PAD/2+size*.3;
    b.row.texts.slice(b.from,b.from+b.take).forEach((t,i)=>{font(t.name?size:small(size),t.name);pdf.text(t.v,x+noW+1,base+i*lead(size));});
    if(!b.from){fit(String(b.row.no),x+noW-1,base,noW-2,size,false,"right");fit(money(b.row.value),x+colW-1,base,amountW-2,size,true,"right");}
   }
  }
 }
 // The foot of the last page carries the day's totals.
 const sy=h-24,sw=usable/4;
 SECTIONS.forEach(([,label],i)=>{const x=m+i*sw;rect(x,sy,sw,14,i>1?232:255);fit(label,x+2,sy+4.4,sw-4,8,true);fit(money(totals[i])+" TL",x+sw-2,sy+11,sw-4,11,true,"right");});
 for(let page=1;page<=pages;page++){pdf.setPage(page);fit("Dahili ön muhasebe raporu · Hazırlanma saati "+clock(report.generatedAt)+" · İadeler eksi olarak gösterilir.",m,h-5,usable,6.7);}
 return pdf;
}
