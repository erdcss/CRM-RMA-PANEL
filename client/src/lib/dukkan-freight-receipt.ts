import {jsPDF} from "jspdf";
import {showDukkanInvoicePrint} from "./dukkan-invoice-pdf";
import type {ShippingLabelData} from "@/components/dukkan-shipping";
// Resolve the same published brand asset as the B2B storefront.
// Rasterize locally to keep PDF generation independent of image CORS.
async function loadB2BReceiptLogo():Promise<HTMLCanvasElement|null>{
 const ctl=new AbortController();
 const timeout=window.setTimeout(()=>ctl.abort(),8000);
 try{
  let current="";
  try{
   const r=await fetch("/api/public/branding",{credentials:"include",cache:"no-store",signal:ctl.signal});
   if(r.ok){const b=await r.json();if(typeof b.b2b_logo==="string")current=b.b2b_logo;}
  }catch{if(ctl.signal.aborted)return null;}
  for(const src of [...new Set([current,"/api/public/branding-asset/b2b_logo","/api/public/branding-asset/b2b_mobile_logo"].filter(Boolean))]){
   try{
    const url=new URL(src,window.location.origin);
    if(url.origin!==window.location.origin)continue;
    const r=await fetch(url.toString(),{credentials:"include",signal:ctl.signal});
    if(!r.ok||!r.headers.get("content-type")?.startsWith("image/"))continue;
    const objectUrl=URL.createObjectURL(await r.blob());
    try{
     const img=new Image();img.src=objectUrl;await img.decode();
     if(!img.naturalWidth||!img.naturalHeight)continue;
     const scale=Math.min(1,1200/img.naturalWidth,1200/img.naturalHeight);
     const canvas=document.createElement("canvas");
     canvas.width=Math.max(1,Math.round(img.naturalWidth*scale));
     canvas.height=Math.max(1,Math.round(img.naturalHeight*scale));
     const c=canvas.getContext("2d");if(!c)continue;
     c.drawImage(img,0,0,canvas.width,canvas.height);
     // A white logo on a transparent background is unreadable on a white page.
     const pixels=c.getImageData(0,0,canvas.width,canvas.height);let visible=0,light=0,transparent=0;
     for(let i=0;i<pixels.data.length;i+=4){if(pixels.data[i+3]<32){transparent++;continue;}visible++;if(Math.min(pixels.data[i],pixels.data[i+1],pixels.data[i+2])>230)light++;}
     if(!visible)continue;
     if(transparent>canvas.width*canvas.height*.1&&light/visible>.85){
      for(let i=0;i<pixels.data.length;i+=4)pixels.data[i]=pixels.data[i+1]=pixels.data[i+2]=0;
      c.putImageData(pixels,0,0);
     }
     return canvas;
    }finally{URL.revokeObjectURL(objectUrl);}
   }catch{if(ctl.signal.aborted)return null;}
  }
  return null;
 }finally{window.clearTimeout(timeout);}
}
/** Two identical, data-driven copies on a single portrait A4 page.
 * Match the approved monochrome layout, retaining real signature space.
 */
export async function exportFreightReceipt(data:ShippingLabelData,date:string,print:boolean,win:Window|null){
 if(!Number.isInteger(data.packageCount)||Number(data.packageCount)<1||Number(data.packageCount)>999999)throw Error("Geçerli toplam koli miktarını girin.");
 const W=600,H=848,half=424;
 const canvas=document.createElement("canvas");canvas.width=W*4;canvas.height=H*4;
 const ctx=canvas.getContext("2d");if(!ctx)throw Error("Ambar fişi çizilemedi.");
 ctx.scale(4,4);ctx.fillStyle="#fff";ctx.fillRect(0,0,W,H);
 const group=data.storeName?.trim().toLocaleLowerCase("tr-TR")==="çalışkan group";
 const logo=group?await loadB2BReceiptLogo():null;
 const ink="#000",paper="#fff";
 const text=(v:string,x:number,y:number,size:number,bold=false,max?:number,align:CanvasTextAlign="left",color=ink)=>{
  ctx.fillStyle=color;ctx.font=(bold?"700 ":"400 ")+size+"px Arial,sans-serif";ctx.textAlign=align;
  if(max!==undefined)ctx.fillText(v,x,y,max);else ctx.fillText(v,x,y);
 };
 const rect=(x:number,y:number,w:number,h:number,fill?:string,line=1)=>{
  if(fill){ctx.fillStyle=fill;ctx.fillRect(x,y,w,h);}
  if(line){ctx.strokeStyle=ink;ctx.lineWidth=line;ctx.strokeRect(x,y,w,h);}
 };
 const rule=(x:number,y:number,x2:number,y2:number,line=1)=>{
  ctx.strokeStyle=ink;ctx.lineWidth=line;ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(x2,y2);ctx.stroke();
 };
 const wrap=(value:string,width:number,size:number,bold=false)=>{
  ctx.font=(bold?"700 ":"400 ")+size+"px Arial,sans-serif";
  const lines:string[]=[];
  for(const paragraph of String(value||"").split(/\r?\n/)){
   let line="";
   for(const word of paragraph.split(/\s+/).filter(Boolean)){
    const next=line?line+" "+word:word;
    if(ctx.measureText(next).width<=width){line=next;continue;}
    if(line)lines.push(line);line="";
    for(const ch of word){
     if(line&&ctx.measureText(line+ch).width>width){lines.push(line);line="";}
     line+=ch;
    }
   }
   if(line)lines.push(line);
  }
  return lines;
 };
 // Fit long real-world addresses without clipping or overwriting adjacent cells.
 const block=(value:string,x:number,top:number,width:number,height:number,size:number,bold=false,min=7)=>{
  let lines=wrap(value,width,size,bold),leading=Math.ceil(size*1.16);
  while(lines.length*leading>height&&size>min){size-=.5;lines=wrap(value,width,size,bold);leading=Math.ceil(size*1.16);}
  if(lines.length*leading>height)throw Error("Firma veya sevk adresi belgeye sığmıyor. Bilgileri kısaltın.");
  const baseline=top+(height-lines.length*leading)/2+size;
  lines.forEach((v,i)=>text(v,x,baseline+i*leading,size,bold,width));
 };
 const drawLogo=(x:number,y:number,w:number,h:number)=>{
  if(!logo)return;
  // Crop transparent/white margins of the actual published logo, retaining proportions.
  const source=logo.getContext("2d");let left=0,top=0,sw=logo.width,sh=logo.height;
  if(source){
   const image=source.getImageData(0,0,logo.width,logo.height).data;
   let x0=logo.width,y0=logo.height,x1=-1,y1=-1;
   for(let yy=0;yy<logo.height;yy++)for(let xx=0;xx<logo.width;xx++){
    const i=(yy*logo.width+xx)*4;
    if(image[i+3]>=40&&Math.min(image[i],image[i+1],image[i+2])<235){x0=Math.min(x0,xx);y0=Math.min(y0,yy);x1=Math.max(x1,xx);y1=Math.max(y1,yy);}
   }
   if(x1>=x0&&y1>=y0){left=x0;top=y0;sw=x1-x0+1;sh=y1-y0+1;}
  }
  const scale=Math.min(w/sw,h/sh),dw=sw*scale,dh=sh*scale;
  ctx.drawImage(logo,left,top,sw,sh,x,y+(h-dh)/2,dw,dh);
 };
 const copy=(top:number,title:string)=>{
  const y=(n:number)=>top+n;
  const x=18,right=582,width=564;
  // Header: brand and sender contacts at left, copy badge and document title at right.
  if(logo)drawLogo(26,y(17),204,51);
  else text(group?"ÇALIŞKAN B2B":data.sender.name,26,y(52),24,true,320);
  block(data.sender.address,21,y(76),328,14,8.5,false,6.5);
  block([data.sender.phone,data.companyEmail].filter(Boolean).join(" - "),21,y(91),328,13,8.5,false,6.5);
  rule(358,y(44),358,y(100),1);
  rect(374,y(20),208,23,ink,0);
  text(title,478,y(36),11,true,198,"center",paper);
  rect(374,y(49),208,49,undefined,2);
  text("AMBAR FİŞİ",478,y(81),26,true,194,"center");
  rule(x,y(108),right,y(108),1.2);
  // Recipient and separate date/reference table.
  rect(x,y(121),390,73,undefined,1.1);
  rule(x,y(141),408,y(141));rule(x,y(160),408,y(160));
  text("AD SOYAD",26,y(135),10,true,100);
  text(":",123,y(135),10,true);
  text(data.receiver.name,135,y(135),11,true,265);
  text("TELEFON",26,y(154),10,true,100);
  text(":",123,y(154),10,true);
  text(data.receiver.phone,135,y(154),10,true,265);
  text("SEVK ADRESİ",26,y(179),10,true,100);
  text(":",123,y(174),10,true);
  block(data.receiver.address,135,y(162),266,30,9,false,7);
  rect(416,y(121),166,73,undefined,1.1);
  rule(422,y(155),576,y(155),.8);
  text("Sevk Tarihi : "+date.split("-").reverse().join("."),423,y(143),10,true,152);
  text("Belge No : "+data.invoiceNo,423,y(177),9.5,true,152);
  // Province/district strip, using saved delivery region.
  rect(x,y(203),width,24,undefined,1.1);
  rule(220,y(208),220,y(222),1);
  text("İL   :",28,y(219),10,true,45);
  text(data.receiverRegion?.city||"",77,y(219),10,false,133);
  text("İLÇE   :",241,y(219),10,true,72);
  text(data.receiverRegion?.district||"",317,y(219),10,false,255);
  // High-contrast package quantity: largest text on the receipt after its brand.
  rect(x,y(242),width,47,undefined,2.2);
  rect(x,y(242),134,47,ink,0);
  text("Teslim Edilen",28,y(260),12,true,115,"left",paper);
  text("Koli/Bağ Adeti :",28,y(277),12,true,115,"left",paper);
  text(data.packageCount+" KOLİ TESLİM EDİLDİ",367,y(274),27,true,420,"center");
  // Actual signature/stamp boxes; leave sender body completely empty.
  const boxW=276,boxY=y(304),boxH=102;
  rect(x,boxY,boxW,boxH,undefined,1.1);
  rect(306,boxY,boxW,boxH,undefined,1.1);
  rect(x,boxY,boxW,24,"#e8e8e8",1.1);
  rect(306,boxY,boxW,24,"#e8e8e8",1.1);
  text("TESLİM EDEN İMZA / KAŞE",156,y(320),10.5,true,260,"center");
  text("TESLİM ALAN NAKLİYE İMZA / KAŞE",444,y(320),10.5,true,260,"center");
  // Keep the carrier name and phone in one compact line, preserving stamp space.
  const freightLine=[data.freightName?.trim(),data.freightPhone?.trim()].filter(Boolean).join(" · ").replace(/\s+/g," ");
  if(freightLine){
   let size=10;
   ctx.font="700 "+size+"px Arial,sans-serif";
   while(ctx.measureText(freightLine).width>260&&size>7.5){size-=.5;ctx.font="700 "+size+"px Arial,sans-serif";}
   text(freightLine,444,y(343),size,true,260,"center");
  }
 };
 copy(0,"FİRMADA KALACAK");
 ctx.setLineDash([6,5]);rule(14,half,586,half,1.2);ctx.setLineDash([]);
 copy(half,"NAKLİYE ŞİRKETİNDE KALACAK");
 const pdf=new jsPDF({orientation:"portrait",unit:"mm",format:"a4",compress:true});
 pdf.addImage(canvas.toDataURL("image/png"),"PNG",0,0,210,297);
 if(pdf.getNumberOfPages()!==1)throw Error("Ambar fişi tek sayfaya sığmadı.");
 if(print)showDukkanInvoicePrint(pdf,win);else pdf.save("Ambar-Fisi-"+data.invoiceNo+".pdf");
}
