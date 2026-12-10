import type {jsPDF} from "jspdf";

let fontPromise:Promise<[string,string]>|undefined;
const fontFiles=["DejaVuSans.ttf","DejaVuSans-Bold.ttf"] as const;
async function readFont(name:string){
 const response=await fetch("/print-fonts/"+name,{cache:"force-cache"});
 if(!response.ok)throw Error("PDF yazı tipi yüklenemedi: "+name);
 const bytes=new Uint8Array(await response.arrayBuffer());
 if(bytes.length<10000||bytes[0]!==0||bytes[1]!==1||bytes[2]!==0||bytes[3]!==0)throw Error("PDF yazı tipi geçersiz.");
 let binary="";for(let i=0;i<bytes.length;i+=8192)binary+=String.fromCharCode(...bytes.subarray(i,i+8192));
 return btoa(binary);
}
export async function registerInvoiceFonts(pdf:jsPDF){
 fontPromise??=Promise.all([readFont(fontFiles[0]),readFont(fontFiles[1])]).catch(e=>{fontPromise=undefined;throw e;});
 const [regular,bold]=await fontPromise;
 pdf.addFileToVFS(fontFiles[0],regular);pdf.addFont(fontFiles[0],"InvoiceUnicode","normal");
 pdf.addFileToVFS(fontFiles[1],bold);pdf.addFont(fontFiles[1],"InvoiceUnicode","bold");
}
/** Canvas-compatible drawing surface backed entirely by native PDF operators.
 * Only the published logo is rasterized; all text and geometry remain vector. */
export function vectorInvoiceContext(pdf:jsPDF):CanvasRenderingContext2D{
 const sx=pdf.internal.pageSize.getWidth()/1240,sy=pdf.internal.pageSize.getHeight()/1754;
 let fontSize=16,bold=false,pen:[number,number]=[0,0],end:[number,number]=[0,0];
 const setFont=()=>{pdf.setFont("InvoiceUnicode",bold?"bold":"normal");pdf.setFontSize(fontSize*sx*72/25.4);};
 const ctx={
  fillStyle:"#111111",strokeStyle:"#111111",lineWidth:1,textAlign:"left" as CanvasTextAlign,
  set font(v:string){const m=v.match(/([\d.]+)px/);fontSize=m?Number(m[1]):16;bold=/^(?:bold|[6-9]00)\s/.test(v);setFont();},
  get font(){return (bold?"700 ":"400 ")+fontSize+"px Arial";},
  measureText(v:string){setFont();return {width:pdf.getTextWidth(String(v))/sx};},
  fillText(v:string,x:number,y:number,max?:number){
   setFont();const value=String(v),width=pdf.getTextWidth(value);
   if(max!==undefined&&max>0&&width>max*sx)pdf.setFontSize(fontSize*sx*72/25.4*max*sx/width);
   pdf.setTextColor(this.fillStyle);
   const align=this.textAlign==="center"?"center":this.textAlign==="right"||this.textAlign==="end"?"right":"left";
   pdf.text(value,x*sx,y*sy,{align});setFont();
  },
  fillRect(x:number,y:number,w:number,h:number){pdf.setFillColor(this.fillStyle);pdf.rect(x*sx,y*sy,w*sx,h*sy,"F");},
  strokeRect(x:number,y:number,w:number,h:number){pdf.setDrawColor(this.strokeStyle);pdf.setLineWidth(this.lineWidth*sx);pdf.rect(x*sx,y*sy,w*sx,h*sy,"S");},
  beginPath(){},moveTo(x:number,y:number){pen=[x,y];},lineTo(x:number,y:number){end=[x,y];},
  stroke(){pdf.setDrawColor(this.strokeStyle);pdf.setLineWidth(this.lineWidth*sx);pdf.line(pen[0]*sx,pen[1]*sy,end[0]*sx,end[1]*sy);},
  drawImage(logo:HTMLCanvasElement,left:number,top:number,sw:number,sh:number,x:number,y:number,w:number,h:number){
   const crop=document.createElement("canvas");crop.width=sw;crop.height=sh;
   const c=crop.getContext("2d");if(!c)throw Error("Logo hazırlanamadı.");
   c.drawImage(logo,left,top,sw,sh,0,0,sw,sh);
   pdf.addImage(crop.toDataURL("image/png"),"PNG",x*sx,y*sy,w*sx,h*sy,undefined,"FAST");
  }
 };
 return ctx as unknown as CanvasRenderingContext2D;
}
