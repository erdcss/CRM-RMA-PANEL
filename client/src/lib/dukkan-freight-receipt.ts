import {jsPDF} from "jspdf";
import {showDukkanInvoicePrint} from "./dukkan-invoice-pdf";
import type {ShippingLabelData} from "@/components/dukkan-shipping";
// Logo cropped from the user's supplied ambar receipt; no customer data included.
const GROUP_LOGO="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAARcAAABJAQAAAAA/W19KAAADeElEQVR42q2Wz6ocRRTGf3W6uV0XRtNZCCOIafEFxp0LIYUBceHCR7gR15KduRqwgnmA+wCi8wCuJa7sKwF3OkIW7uwbsrgulJ4wkBpSXeWiuufPzc2MQs6qu+rr75w65zunS0X2WRT2mwDEfD/mUdiPmdr9GL7aiVERUMTd53qcnha7fE3BAX/vYspi9MTYXI8vsCAdgAIaTnOWirt0+kxZQZm5oMypXWevjQYcVoGfchIjpu3j8YAHIIDp8RZHwBKhAXE9U+k8kL6M4FkomrQiXAUX4RuABuqVb+kJEcaWFvgCN9AQINDkA16YpKdnnqKhqRqALAj1GAx4EJqGBhuxrS4HP514bAW2JoD0ZwkRSk39cV/oEgw2xS9wTk3tqaFoVyEtwELVKEDm1kMq2VoMlgA2KsBaBAIWZgDz0p44gCOAmli1UCMQLWCgbFdE11xKVtoQ4DvyDsDNIngsXV4AbQCoEuYxSWhLUwLc1XQKjhzgKAc9+wbQsNkfJ94POowWct2/VZkPQyPojsJ59MADYHMw6V2BkGPJIQfhFngHRZ3BnTx1iGWEcF8TEBAcSAqsLpJqyW8xUWrVfTQPECnh8Ovo17IvtjQPhtiiNPBgFdyx3eqvOB1RjWUG2UqD3N7uwTCZxOlBZ9nQ6XaJBVqDUfeA5dpBeQFzaIFPATZG1XY8dBb4ECjWHuLF+VOvhLBrRu2cP0jiCPtn3X+Yvb2d6aUS5tLliFJmtb45mSsgWhXTuWeX8XRgobZMU6qXR6NPsoe3t3g8TOHPoQ19Zl//8veFT9LZsn+Gh9BR83Dtq+7r2IJfFTRrb9jJaMCofrEGUEPKu3dOzHv6ZPtcowlX/ioPxv10LyJ8lObPerCWV1rn0Lm/UJ3NHEZVLstLNv5PLarnFCiX8fS7zh+EeBmPAMxboPKOGLYqKcmPAli0gOnKtD/ewpikcd1VFORwCEJsNjHKUmESt7Y/ryTz6E57/P7xW/VGzCYHMA2USUCv3v/j2Q/Zr8MdoEmUWZq7lWEMLO6Vge4JCOhAfa5B2RFU7ZGq3+VIwWj2vZC9AsxPr7k3vi38zV8u/kfPfvuRz/VnPwURKvf2TS/rTA/25uSDTi+uGnh6GtvrMYtnT1/8X9bwBErQO2oqvFZzvrvuORpyyl2Y3ofehSmfb9jL7jYv6872EjD/AnzKmQMwYICcAAAAAElFTkSuQmCC";
export async function exportFreightReceipt(data:ShippingLabelData,date:string,print:boolean,win:Window|null){
 const canvas=document.createElement("canvas");canvas.width=1836;canvas.height=2376;
 const ctx=canvas.getContext("2d");if(!ctx)throw Error("Ambar fişi çizilemedi.");
 ctx.scale(3,3);ctx.fillStyle="#fff";ctx.fillRect(0,0,612,792);ctx.fillStyle="#000";ctx.strokeStyle="#000";ctx.lineWidth=.65;
 const group=data.storeName?.trim().toLocaleLowerCase("tr-TR")==="çalışkan group";
 let logo:HTMLImageElement|null=null;
 if(group){logo=new Image();logo.src=GROUP_LOGO;await logo.decode();}
 const text=(v:string,x:number,y:number,size=8,bold=false,max?:number,align:CanvasTextAlign="left")=>{ctx.font=(bold?"700 ":"400 ")+size+"px Arial,sans-serif";ctx.textAlign=align;if(max)ctx.fillText(v,x,y,max);else ctx.fillText(v,x,y);};
 const wrap=(v:string,width:number,size:number)=>{ctx.font=size+"px Arial,sans-serif";const out:string[]=[];let line="";for(const word of v.trim().split(/\s+/)){const next=line?line+" "+word:word;if(ctx.measureText(next).width>width&&line){out.push(line);line=word;}else line=next;}if(line)out.push(line);return out;};
 const fitLines=(v:string,x:number,y:number,width:number,rows:number,size=8)=>{let lines=wrap(v,width,size);while(lines.length>rows&&size>6){size-=.5;lines=wrap(v,width,size);}if(lines.length>rows)throw Error("Sevk adresi veya firma bilgileri belgeye sığmıyor. Bilgileri kısaltın.");lines.forEach((l,i)=>text(l,x,y+i*(size+2),size,false,width));};
 // Keep the original receipt's company emblem in both the letterhead and
 // the sender's stamp area, without stretching it or covering contact text.
 const drawLogo=(x:number,y:number,w:number,h:number,center=false)=>{
  if(!logo)return;
  const scale=Math.min(w/logo.naturalWidth,h/logo.naturalHeight);
  const dw=logo.naturalWidth*scale,dh=logo.naturalHeight*scale;
  ctx.drawImage(logo,x+(center?(w-dw)/2:0),y+(h-dh)/2,dw,dh);
 };
 const copy=(top:number,title:string)=>{
  const y=(n:number)=>top+n;
  if(logo)drawLogo(52,y(26),213,55);else text(data.sender.name,52,y(60),17,true,260);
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
  if(logo)drawLogo(63.5,y(293),205,31,true);
  else {const names=wrap(data.sender.name,205,10);names.slice(0,2).forEach((l,i)=>text(l,166,y(307+i*11),10,true,205,"center"));}
  const addressLines=wrap(data.sender.address,205,7);addressLines.slice(0,2).forEach((l,i)=>text(l,166,y(330+i*8),7,true,205,"center"));
  text(data.sender.phone,166,y(347),8,true,200,"center");
  text("TESLİM EDİLDİ",166,y(360),9,false,200,"center");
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
