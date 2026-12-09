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
export async function exportFreightReceipt(data:ShippingLabelData,date:string,print:boolean,win:Window|null){
 const canvas=document.createElement("canvas");canvas.width=1836;canvas.height=2376;
 const ctx=canvas.getContext("2d");if(!ctx)throw Error("Ambar fişi çizilemedi.");
 ctx.scale(3,3);ctx.fillStyle="#fff";ctx.fillRect(0,0,612,792);ctx.fillStyle="#000";ctx.strokeStyle="#000";ctx.lineWidth=.65;
 const group=data.storeName?.trim().toLocaleLowerCase("tr-TR")==="çalışkan group";
 let logo:HTMLCanvasElement|null=null;
 if(group)logo=await loadB2BReceiptLogo();
 const text=(v:string,x:number,y:number,size=8,bold=false,max?:number,align:CanvasTextAlign="left")=>{ctx.font=(bold?"700 ":"400 ")+size+"px Arial,sans-serif";ctx.textAlign=align;if(max)ctx.fillText(v,x,y,max);else ctx.fillText(v,x,y);};
 const wrap=(v:string,width:number,size:number)=>{ctx.font=size+"px Arial,sans-serif";const out:string[]=[];let line="";for(const word of v.trim().split(/\s+/)){const next=line?line+" "+word:word;if(ctx.measureText(next).width>width&&line){out.push(line);line=word;}else line=next;}if(line)out.push(line);return out;};
 const fitLines=(v:string,x:number,y:number,width:number,rows:number,size=8)=>{let lines=wrap(v,width,size);while(lines.length>rows&&size>6){size-=.5;lines=wrap(v,width,size);}if(lines.length>rows)throw Error("Sevk adresi veya firma bilgileri belgeye sığmıyor. Bilgileri kısaltın.");lines.forEach((l,i)=>text(l,x,y+i*(size+2),size,false,width));};
 // Preserve the published logo aspect ratio in the letterhead.
 const drawLogo=(x:number,y:number,w:number,h:number,center=false)=>{
  if(!logo)return;
  const scale=Math.min(w/logo.width,h/logo.height);
  const dw=logo.width*scale,dh=logo.height*scale;
  ctx.drawImage(logo,x+(center?(w-dw)/2:0),y+(h-dh)/2,dw,dh);
 };
 const copy=(top:number,title:string)=>{
  const y=(n:number)=>top+n;
  if(logo)drawLogo(52,y(26),213,55);else text(group?"ÇALIŞKAN B2B":data.sender.name,52,y(60),17,true,260);
  fitLines(data.sender.address,52,y(92),285,2,8);
  text([data.sender.phone,data.companyEmail].filter(Boolean).join("   "),52,y(112),7.8,false,295);
  ctx.setLineDash([1.5,5]);ctx.beginPath();ctx.moveTo(52,y(117));ctx.lineTo(291,y(117));ctx.stroke();ctx.setLineDash([]);
  text(title,556,y(63),9,false,230,"right");
  ctx.strokeRect(445,y(70),111,23);text("AMBAR FİŞİ",500.5,y(87),16,true,106,"center");
  text("Sevk Tarihi : "+date.split("-").reverse().join("."),435,y(111),8.5,true,125);
  text("Belge NO : "+data.invoiceNo,435,y(128),8.5,true,125);
  text("AD SOYAD",55,y(131),8,true);text(": "+data.receiver.name,118,y(131),8.5,true,290);
  text("TELEFON",55,y(148),8,true);text(": "+data.receiver.phone,118,y(148),8.5,true,290);
  text("SEVK ADRESİ",55,y(164),8,true);fitLines(data.receiver.address,122,y(164),280,3,8.5);
  text("İL :",55,y(200),8,true);text(data.receiverRegion?.city||"",78,y(200),8,false,100);
  text("İLÇE :",164,y(200),8,true);text(data.receiverRegion?.district||"",198,y(200),8,false,135);
  text("Teslim Edilen Koli/Bağ Adeti :",39,y(234),7.5,true,106);
  ctx.strokeRect(148,y(222),198,24);text(data.packageCount+" KOLİ TESLİM EDİLDİ",247,y(238),12,true,190,"center");
  text("TESLİM EDEN imza/kaşe",166,y(284),8,true,180,"center");
  text("TESLİM ALAN NAKLİYE imza/kaşe",450,y(284),8,true,220,"center");
  // Leave the sender signature/stamp area empty for an actual stamp and signature.
  text(data.freightName||"",450,y(312),9,true,210,"center");
  if(data.freightPhone)text(data.freightPhone,450,y(325),8,false,210,"center");
 };
 copy(0,"FİRMADA KALACAK");
 ctx.setLineDash([19,5]);ctx.beginPath();ctx.moveTo(45,396);ctx.lineTo(567,396);ctx.stroke();ctx.setLineDash([]);
 copy(397,"NAKLİYE ŞİRKETİNDE KALACAK");
 const pdf=new jsPDF({orientation:"portrait",unit:"pt",format:[612,792],compress:true});
 pdf.addImage(canvas.toDataURL("image/png"),"PNG",0,0,612,792);
 if(print)showDukkanInvoicePrint(pdf,win);else pdf.save("Ambar-Fisi-"+data.invoiceNo+".pdf");
}
