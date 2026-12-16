import { jsPDF } from "jspdf";
import type { SupplierOrderView } from "./supplier-privacy";
import { orderNumberValue, sumKnown, deliveryLabel } from "../business-mobile/lib/order-detail-data";

export type AdminA5Variant="standard"|"simple";
const clean=(v:unknown)=>String(v??"").replace(/[ğĞ]/g,"g").replace(/[şŞ]/g,"s")
  .replace(/[ıİ]/g,"i").replace(/[çÇ]/g,"c").replace(/[öÖ]/g,"o").replace(/[üÜ]/g,"u")
  .replace(/[^\x20-\x7e\n]/g," ");
const money=(value:unknown)=>{
  const n=orderNumberValue(value);
  return n===null?"-":n.toLocaleString("tr-TR",{minimumFractionDigits:2,maximumFractionDigits:2})+" TL";
};
const count=(value:number|null)=>value===null?"-":String(value);

/** One A5 master for authenticated web and Business mobile exports.
 * Contact data is intentionally excluded before the order reaches this renderer. */
export function generateAdminOrderA5Pdf(order:SupplierOrderView,variant:AdminA5Variant,
  options:{billingAddress?:string|null;deliveryInfo?:string|null;logo?:string|null}={}):Buffer{
  const pdf=new jsPDF({unit:"mm",format:"a5",orientation:"portrait",compress:true});
  const left=10,right=138,width=128,bottom=192;
  let y=12;
  function text(value:unknown,x:number,yy:number,size=9,bold=false,align:"left"|"right"="left"){
    pdf.setFont("helvetica",bold?"bold":"normal");pdf.setFontSize(size);pdf.setTextColor(20,20,20);
    pdf.text(clean(value),x,yy,{align});
  }
  function lines(value:unknown,maxWidth:number,size=8.5,bold=false):string[]{
    pdf.setFont("helvetica",bold?"bold":"normal");pdf.setFontSize(size);
    return pdf.splitTextToSize(clean(value),maxWidth);
  }
  function divider(yy:number,strong=false){
    pdf.setDrawColor(strong?25:208,strong?25:213,strong?25:221);pdf.setLineWidth(strong?0.6:0.22);pdf.line(left,yy,right,yy);
  }
  function header(){
    y=12;
    let logo=false;
    if(options.logo&&/^data:image\/(png|jpeg|jpg);base64,/i.test(options.logo)){
      try{
        const props=pdf.getImageProperties(options.logo);
        const scale=Math.min(42/props.width,15/props.height);
        pdf.addImage(options.logo,props.fileType,left,y-3,props.width*scale,props.height*scale);
        logo=true;
      }catch{/* A missing or invalid logo must not prevent an order export. */}
    }
    if(!logo)text("CALISKAN B2B",left,y+3,12,true);
    text("Siparis",right,y,15,true,"right");
    text(order.order_number||"#"+order.order_id,right,y+6,9,true,"right");
    const date=new Date(order.created_at);
    text(Number.isNaN(date.getTime())?"-":date.toLocaleString("tr-TR",{timeZone:"Europe/Istanbul"}),right,y+11,8,false,"right");
    y+=17;divider(y,true);y+=6;
  }
  function boxes(){
    const boxWidth=(width-3)/2;
    const billingLines=lines([order.customer_company,options.billingAddress].filter(Boolean).join("\n")||"-",boxWidth-6);
    const deliveryLines=lines([options.deliveryInfo,order.delivery_address].filter(Boolean).join("\n")||"-",boxWidth-6);
    const height=Math.max(22, Math.max(billingLines.length,deliveryLines.length)*4+13);
    pdf.setDrawColor(208,213,221);
    pdf.roundedRect(left,y,boxWidth,height,2,2);
    pdf.roundedRect(left+boxWidth+3,y,boxWidth,height,2,2);
    text("Fatura Adresi",left+3,y+5,9,true);
    text(deliveryLabel(order.delivery_mode),left+boxWidth+6,y+5,9,true);
    billingLines.forEach((line,i)=>text(line,left+3,y+10+i*4,8.5));
    deliveryLines.forEach((line,i)=>text(line,left+boxWidth+6,y+10+i*4,8.5));
    y+=height+6;
  }
  function tableHeader(){
    text("Urun / Kod",left,y,8,true);
    text("Koli",84,y,8,true,"right");
    text("Koli ici",105,y,8,true,"right");
    text("Toplam adet",right,y,8,true,"right");
    divider(y+2);y+=7;
  }
  function newPage(){pdf.addPage();header();tableHeader();}
  header();if(variant==="standard")boxes();tableHeader();
  for(const item of order.items){
    const name=lines(item.name||"Urun",54,9,true);
    const code=lines([item.sku||"-","Birim: "+money(item.price)+" | Tutar: "+money(item.total)].join("\n"),54,8);
    const rowHeight=Math.max(12,(name.length+code.length)*4+3);
    if(y+rowHeight>bottom)newPage();
    name.forEach((line,i)=>text(line,left,y+i*4,9,true));
    code.forEach((line,i)=>text(line,left,y+(name.length+i)*4,8));
    text(count(item.boxes),84,y,9,false,"right");
    text(count(item.unitsPerBox),105,y,9,false,"right");
    text(count(item.totalUnits),right,y,9,true,"right");
    y+=rowHeight;divider(y-2);y+=3;
  }
  if(y+22>bottom){pdf.addPage();header();}
  text("Toplam koli: "+count(sumKnown(order.items.map(i=>i.boxes))),left,y,8);
  text("Toplam: "+money(order.subtotal),right,y,12,true,"right");
  text("Toplam adet: "+count(sumKnown(order.items.map(i=>i.totalUnits))),left,y+5,8);
  y+=12;divider(y);text("Siparis hazirlik ciktisi - Caliskan B2B (fatura degildir)",left,y+5,7.5);
  return Buffer.from(pdf.output("arraybuffer"));
}
