import JsBarcode from "jsbarcode";
import {loadThermalLogo,printLabelCanvas,type ThermalLogo} from "@/components/dukkan-shipping";
export type PttLabel={barcode:string;environment:string;orderNumber:string;reference:string;parcelNo:number;parcelCount:number;recipient:string;phone:string;city:string;district:string;address:string;weightGrams:number|null;desi:number|null;codAmount:number;contents:{name:string;units:number}[];buyerPays:boolean;sender:{name:string;address:string;city:string;district:string;phone:string}|null};
const W=752,H=1128,M=18;
/** Keep solid black areas as small as on the freight label: a full-width filled band
 * and heavy bars near the bottom edge put the desktop thermal printer into its error state.
 * Same printer-dot artwork size as the freight label: 94 x 141 mm at 203 DPI. */
export function pttLabelCanvas(p:PttLabel,logo:ThermalLogo|null){
 const canvas=document.createElement("canvas");canvas.width=W;canvas.height=H;
 const ctx=canvas.getContext("2d");if(!ctx)throw Error("Etiket çizimi açılamadı.");
 ctx.fillStyle="#fff";ctx.fillRect(0,0,W,H);
 const font=(size:number)=>{ctx.font="700 "+size+"px Arial, sans-serif";};
 const text=(v:string,x:number,y:number,size:number,align:CanvasTextAlign="left",max=W-2*M,color="#000")=>{font(size);ctx.fillStyle=color;ctx.textAlign=align;ctx.fillText(v,x,y,max);};
 const wrap=(value:string,size:number,max:number)=>{
  font(size);const lines:string[]=[];let line="";
  for(const word of value.split(/\s+/).filter(Boolean)){
   const next=line?line+" "+word:word;if(ctx.measureText(next).width<=max){line=next;continue;}
   if(line)lines.push(line);line="";
   for(const ch of word){if(line&&ctx.measureText(line+ch).width>max){lines.push(line);line="";}line+=ch;}
  }
  if(line)lines.push(line);return lines;
 };
 const box=(y:number,h:number,title:string)=>{ctx.strokeStyle="#000";ctx.lineWidth=4;ctx.strokeRect(M+2,y+2,W-2*M-4,h-4);ctx.fillStyle="#000";ctx.fillRect(M,y,250,34);text(title,M+14,y+26,23,"left",225,"#fff");};
 const inner=W-2*M-32;
 const framed=(v:string,top:number,h:number,size:number)=>{ctx.strokeStyle="#000";ctx.lineWidth=4;ctx.strokeRect(M+2,top+2,W-2*M-4,h-4);text(v,W/2,top+h/2+size*0.36,size,"center",690);};

 if(logo)ctx.drawImage(logo.canvas,M,Math.round((88-logo.canvas.height)/2)+4);else text("ÇALIŞKAN B2B",M,62,40,"left",380);
 text("PTT KARGO",W-M,46,42,"right",330);
 text("Koli "+p.parcelNo+" / "+p.parcelCount,W-M,86,32,"right",330);
 ctx.fillStyle="#000";ctx.fillRect(M,102,W-2*M,5);
 let y=114;
 if(p.environment!=="production"){framed("TEST - KARGOYA VERMEYİN",y,44,30);y+=52;}
 if(p.sender){const s=p.sender;for(const line of wrap("Gönderen: "+[s.name,s.phone,s.address,s.district+" / "+s.city].join(" · "),19,W-2*M).slice(0,3)){text(line,M,y+18,19);y+=23;}y+=6;}

 // Recipient: shrink until the whole address fits; it is never cut off.
 const top=y,recipientHeight=332;box(top,recipientHeight,"ALICI");
 for(let shrink=0;;shrink+=2){
  const rows=[...wrap(p.recipient,Math.max(22,42-shrink),inner).map(v=>[v,Math.max(22,42-shrink)] as const),[ "Tel: "+p.phone,Math.max(22,32-shrink)] as const,...wrap(p.address,Math.max(18,31-shrink),inner).map(v=>[v,Math.max(18,31-shrink)] as const),...wrap(p.district+" / "+p.city,Math.max(24,38-shrink),inner).map(v=>[v,Math.max(24,38-shrink)] as const)];
  const height=rows.reduce((n,[,size])=>n+Math.ceil(size*1.2),0);
  if(height>recipientHeight-52){if(shrink>=20)throw Error("Alıcı bilgileri etikete sığmıyor. Adresi kısaltın.");continue;}
  let at=top+42;for(const [value,size] of rows){text(value,M+16,at+size,size,"left",inner);at+=Math.ceil(size*1.2);}
  break;
 }
 y=top+recipientHeight+10;

 // Products: smaller type first, then a count of the lines that do not fit.
 const barcodeTop=H-250,contentHeight=barcodeTop-58-y;box(y,contentHeight,"ÜRÜN İÇERİĞİ");
 const items=p.contents.map(i=>(i.units?i.units.toLocaleString("tr-TR")+" adet  ":"")+i.name),room=contentHeight-48;
 for(const size of [28,25,22,19]){
  const lineHeight=Math.ceil(size*1.2),wrapped=items.map(i=>wrap(i,size,inner)),total=wrapped.flat().length*lineHeight;
  if(total>room&&size>19)continue;
  const lines:string[]=[];let shown=0;const limit=Math.floor(room/lineHeight);
  for(const w of wrapped){const reserve=shown+1<wrapped.length?1:0;if(lines.length+w.length+reserve>limit)break;lines.push(...w);shown++;}
  if(shown<items.length)lines.push("+ "+(items.length-shown)+" ürün daha");
  if(!items.length)lines.push("Ürün bilgisi girilmedi");
  lines.forEach((v,i)=>text(v,M+16,y+40+size+i*lineHeight,size,"left",inner));break;
 }
 const facts=[p.orderNumber||p.reference,p.weightGrams?(p.weightGrams/1000).toLocaleString("tr-TR")+" kg":"",p.desi?p.desi.toLocaleString("tr-TR")+" desi":""].filter(Boolean).join("  ·  ");
 text(facts,M,barcodeTop-22,24,"left",W-2*M);

 // Code 128 with whole printer dots per module and ten-module quiet zones.
 const target:{encodings?:{data:string}[]}={};JsBarcode(target,p.barcode,{format:"CODE128"});
 const bits=(target.encodings||[]).map(e=>e.data).join("");if(!bits)throw Error("PTT barkodu çizilemedi.");
 const unit=Math.min(3,Math.floor(W/(bits.length+20)));if(unit<2)throw Error("PTT barkodu etikete sığmıyor.");
 const left=Math.floor((W-bits.length*unit)/2);ctx.fillStyle="#000";
 for(let i=0;i<bits.length;i++)if(bits[i]==="1")ctx.fillRect(left+i*unit,barcodeTop,unit,110);
 text(p.barcode.replace(/^(\d)(\d{6})(\d{6})$/,"$1 $2 $3"),W/2,barcodeTop+152,42,"center");
 const note=p.codAmount>0?"KAPIDA ÖDEME: "+p.codAmount.toLocaleString("tr-TR",{minimumFractionDigits:2})+" TL":p.buyerPays?"TAŞIMA ÜCRETİ ALICIDAN":"";
 if(note)framed(note,H-78,54,30);
 const data=ctx.getImageData(0,0,W,H);
 for(let i=0;i<data.data.length;i+=4){const v=data.data[i]<190?0:255;data.data[i]=data.data[i+1]=data.data[i+2]=v;data.data[i+3]=255;}
 ctx.putImageData(data,0,0);return canvas;
}
export async function printPttLabels(rows:PttLabel[]){
 if(!rows.length)return;
 const stop=new AbortController(),timer=setTimeout(()=>stop.abort(),6000);
 const logo=await loadThermalLogo(["/api/public/branding-asset/b2b_logo","/api/public/branding-asset/b2b_mobile_logo"],stop.signal).finally(()=>clearTimeout(timer));
 const [first,...rest]=rows.map(r=>pttLabelCanvas(r,logo));
 await printLabelCanvas(first,rest);
}
