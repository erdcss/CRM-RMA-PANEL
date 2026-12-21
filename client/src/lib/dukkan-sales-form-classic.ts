import {shippingCostNote} from "@shared/dukkan-shipping-cost";
import {invoiceBalanceRows} from "@shared/dukkan-invoice-balance-rows";
import {resolveInvoiceForm} from "@shared/dukkan-invoice-forms";
import {isCaliskanGroup} from "./dukkan-b2b-print-logo";
import type {SalesInvoicePdfData} from "./dukkan-invoice-pdf";

const W=1240,H=1754,X=20,R=1220,INK="#111111";
const str=(v:unknown)=>String(v??"").trim();
const num=(v:unknown)=>Number(v??0).toLocaleString("tr-TR",{minimumFractionDigits:2,maximumFractionDigits:2});
const qty=(v:unknown)=>Number(v??0).toLocaleString("tr-TR",{maximumFractionDigits:3});
export const CLASSIC_SALES_LINES_PER_PAGE=30;

/** Compact, top-aligned full-width monochrome sales form. */
export function drawClassicSalesPage(ctx:CanvasRenderingContext2D,data:SalesInvoicePdfData,page:number,pages:number,items:SalesInvoicePdfData["lines"],logo:HTMLCanvasElement|null=null){
 const config=resolveInvoiceForm("sale",data.template);
 ctx.fillStyle="#fff";ctx.fillRect(0,0,W,H);ctx.strokeStyle=INK;ctx.lineWidth=1.5;
 const font=(size:number,bold=false)=>{ctx.font=(bold?"700 ":"400 ")+size+"px Arial,sans-serif";};
 const text=(v:unknown,x:number,y:number,size=16,bold=false,max?:number,align:CanvasTextAlign="left",color=INK)=>{
  font(size,bold);ctx.fillStyle=color;ctx.textAlign=align;
  if(max!==undefined)ctx.fillText(str(v),x,y,max);else ctx.fillText(str(v),x,y);
 };
 const box=(x:number,y:number,w:number,h:number,fill?:string)=>{
  if(fill){ctx.fillStyle=fill;ctx.fillRect(x,y,w,h);}
  ctx.strokeStyle=INK;ctx.strokeRect(x,y,w,h);
 };
 const line=(x:number,y:number,x2:number,y2:number)=>{ctx.strokeStyle=INK;ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(x2,y2);ctx.stroke();};
 const wrap=(v:string,width:number,size:number,bold=false)=>{
  font(size,bold);const out:string[]=[];
  for(const p of v.split(/\r?\n/)){let row="";
   for(const word of p.split(/\s+/).filter(Boolean)){
    const candidate=row?row+" "+word:word;
    if(ctx.measureText(candidate).width<=width){row=candidate;continue;}
    if(row)out.push(row);row="";
    for(const c of word){if(row&&ctx.measureText(row+c).width>width){out.push(row);row="";}row+=c;}
   }if(row)out.push(row);
  }return out;
 };
 const block=(v:string,x:number,top:number,width:number,height:number,size:number,bold=false)=>{
  let rows=wrap(v,width,size,bold),leading=Math.ceil(size*1.12);
  while(rows.length*leading>height&&size>12){size-=.5;rows=wrap(v,width,size,bold);leading=Math.ceil(size*1.12);}
  if(rows.length*leading>height)throw Error("Fatura bilgileri şablona sığmıyor. Yazdırma formu ayarlarını kontrol edin.");
  rows.forEach((v,i)=>text(v,x,top+size+i*leading,size,bold,width));
 };
 // Use the registered logo, not an invented brand or another store's logo.
 const group=isCaliskanGroup(data.invoice.store_name);
 box(X,20,R-X,112);
 line(380,32,380,120);line(916,32,916,120);
 if(group&&logo){
  const pixels=logo.getContext("2d")?.getImageData(0,0,logo.width,logo.height).data;
  let left=0,top=0,sw=logo.width,sh=logo.height;
  if(pixels){let x0=sw,y0=sh,x1=-1,y1=-1;
   for(let y=0;y<sh;y++)for(let x=0;x<sw;x++){const k=(y*sw+x)*4;if(pixels[k+3]>40&&Math.min(pixels[k],pixels[k+1],pixels[k+2])<235){x0=Math.min(x,x0);x1=Math.max(x,x1);y0=Math.min(y,y0);y1=Math.max(y,y1);}}
   if(x1>=x0&&y1>=y0){left=x0;top=y0;sw=x1-x0+1;sh=y1-y0+1;}
  }
  const scale=Math.min(326/sw,88/sh),dw=sw*scale,dh=sh*scale;
  ctx.drawImage(logo,left,top,sw,sh,38+(326-dw)/2,32+(88-dh)/2,dw,dh);
 }else block(group?"ÇALIŞKAN B2B":str(config.companyName||data.invoice.store_name),36,44,330,66,23,true);
 if(config.showCompanyDetails){
  text("Adres",394,45,16,true);text(":",463,45,16,true);
  block(config.companyAddress,476,29,428,42,15);
  const telY=group?77:84,emailY=group?98:109;
  text("Tel",394,telY,16,true);text(":",463,telY,16,true);text(config.companyPhone,476,telY,15,false,428);
  text("E-posta",394,emailY,16,true);text(":",463,emailY,16,true);text(config.companyEmail,476,emailY,15,false,428);
  if(group){text("Web",394,119,16,true);text(":",463,119,16,true);text("b2b.ecalisgan.com",476,119,15,true,428);}
 }
 const raw=str(data.invoice.issued_at),d=new Date(raw);
 const date=Number.isNaN(d.valueOf())?raw:d.toLocaleDateString("tr-TR",{timeZone:"Europe/Istanbul"});
 text("Tarih",930,45,16,true);text(":",1012,45,16,true);text(date,1027,45,16,false,181);
 text("Belge No",930,79,16,true);text(":",1012,79,16,true);text(data.invoice.invoice_no,1027,79,15,true,181);
 text("Sayfa",930,111,16,true);text(":",1012,111,16,true);text(String(page+1)+" / "+pages,1027,111,15,false,181);

 box(X,145,R-X,64);line(X,177,R,177);
 text("AD SOYAD :",35,167,16,true);text(data.invoice.party_name,215,167,17,true,990);
 text("TEL :",35,199,16,true);
 if(config.showPartyPhone)text(data.invoice.party_phone,215,199,16,false,990);

 const cols=[X,218,718,820,914,1060,R],headY=223,headH=30,rowH=26;
 box(X,headY,R-X,headH,"#111");
 const taxable=!data.importedArchive&&data.lines.some(item=>Number(item.tax_rate)>0);
 const headings=["STOK KODU",config.productHeader,config.quantityHeader,config.unitHeader,config.showUnitPrice?(taxable?config.priceHeader+" (KDV hariç)":config.priceHeader):"",taxable?config.amountHeader+" (KDV dahil)":config.amountHeader];
 headings.forEach((v,i)=>text(v,(cols[i]+cols[i+1])/2,headY+21,15,true,cols[i+1]-cols[i]-10,"center","#fff"));
 cols.slice(1,-1).forEach(x=>{ctx.strokeStyle="#fff";ctx.beginPath();ctx.moveTo(x,headY);ctx.lineTo(x,headY+headH);ctx.stroke();});
 let y=headY+headH;
 items.forEach(item=>{
  box(X,y,R-X,rowH);cols.slice(1,-1).forEach(x=>line(x,y,x,y+rowH));
  box(X+8,y+6,13,13);
  if(config.showProductCode)text(item.sku||"—",X+27,y+18,15,false,cols[1]-X-35);
  text(item.product_name,cols[1]+8,y+18,15,false,cols[2]-cols[1]-16);
  text(qty(item.quantity),(cols[2]+cols[3])/2,y+18,15,false,cols[3]-cols[2]-8,"center");
  text(item.unit||"adet",(cols[3]+cols[4])/2,y+18,15,false,cols[4]-cols[3]-8,"center");
  // The invoice editor stores a net unit price; print that exact snapshot.
  // The posted line total already includes tax and must never be recalculated here.
  if(config.showUnitPrice)text(num(item.unit_price),cols[5]-9,y+18,15,false,cols[5]-cols[4]-18,"right");
  text(num(item.line_total),R-9,y+18,15,true,cols[6]-cols[5]-18,"right");y+=rowH;
 });
 if(!items.length){box(X,y,R-X,rowH);text(data.importedArchive?"Kaynak ekstrede ürün kalemi bulunamadı.":"Ürün kalemi bulunamadı.",X+10,y+18,15);y+=rowH;}
 y+=14;
 if(page===pages-1){
  const sx=650,mid=1018,sh=36;
  const summary=(label:string,value:string,top:number)=>{box(sx,top,R-sx,sh);line(mid,top,mid,top+sh);text(label,sx+12,top+24,16,true,mid-sx-24);text(value,R-11,top+24,20,true,R-mid-22,"right");};
  summary(data.importedArchive?"Arşiv Ekstre Tutarı":data.invoice.kind==="sale_return"?"İade Tutarı":"Şimdi Alınan Mal",num(data.invoice.grand_total)+" ₺",y);
  y+=sh;
  for(const row of invoiceBalanceRows(data.invoice)){summary(row.label,row.value==null?"—":num(row.value)+" ₺",y);y+=sh;}
 }else{text("Belgenin devamı sonraki sayfadadır.",R,y+18,15,true,500,"right");y+=25;}
 // Keep optional notes and the applicable internal-document warning close to the content,
 // leaving the remaining page blank. Never silently turn a return or archive into a sale.
 y+=12;
 for(const note of [config.headerNote,config.footerNote,page===pages-1&&data.invoice.kind==="sale"?shippingCostNote(data.invoice):""]){
  if(!note)continue;const rows=wrap(note,R-X-10,14);rows.forEach(row=>{text(row,X+4,y+14,14,false,R-X-10);y+=17;});
 }
 // Archived documents retain their "Arşiv Ekstre Tutarı" label in the summary.
 // Omit the redundant archive footer in the classic print layout only.
 if(!data.importedArchive){
  const warning=(data.invoice.kind==="sale_return"?"SATIŞ İADESİ · ":"")+"Dahili ön muhasebe belgesi · GİB e-Fatura / e-Arşiv yerine geçmez.";
  if(y+25>H-25)throw Error("Fatura açıklamaları sayfaya sığmıyor.");
  text(warning,X+4,y+15,12,false,R-X-12);
 }else if(y>H-25)throw Error("Fatura açıklamaları sayfaya sığmıyor.");
}

// A raster preview is only used in Settings; downloaded PDFs use the same
// drawing commands through the native vector PDF surface.
export function paintClassicSalesPage(data:SalesInvoicePdfData,page:number,pages:number,items:SalesInvoicePdfData["lines"],logo:HTMLCanvasElement|null=null):HTMLCanvasElement{
 const canvas=document.createElement("canvas");canvas.width=W;canvas.height=H;
 const ctx=canvas.getContext("2d");if(!ctx)throw Error("Satış önizlemesi başlatılamadı");
 drawClassicSalesPage(ctx,data,page,pages,items,logo);return canvas;
}
