import { jsPDF } from "jspdf";
import type { SupplierOrderView } from "./supplier-privacy";
import {orderNumberValue,sumKnown} from "../business-mobile/lib/order-detail-data";

export type SupplierPdfVariant="standard"|"simple";
const clean=(value:unknown)=>String(value??"")
  .replace(/[ğĞ]/g,"g").replace(/[şŞ]/g,"s").replace(/[ıİ]/g,"i")
  .replace(/[çÇ]/g,"c").replace(/[öÖ]/g,"o").replace(/[üÜ]/g,"u")
  .replace(/[^\x20-\x7e\n]/g," ");
const currency=(value:unknown)=>{
  const v=orderNumberValue(value);
  return v===null?"-":v.toLocaleString("tr-TR",{minimumFractionDigits:2,maximumFractionDigits:2})+" TL";
};
/** These are order summaries, never legal e-invoices. No telephone/email/user ID. */
export function generateSupplierOrderPdf(order:SupplierOrderView,variant:SupplierPdfVariant="standard"):Buffer {
  const pdf=new jsPDF({unit:"mm",format:"a4",compress:true});
  const left=15,right=195,width=right-left;
  let y=17;
  const newPage=()=>{pdf.addPage();y=16;};
  const title=(text:string,x:number,yy:number,size=11)=>{
    pdf.setTextColor(15,23,42);pdf.setFont("helvetica","bold");pdf.setFontSize(size);
    pdf.text(clean(text),x,yy);
  };
  const body=(text:string,x:number,yy:number,size=9)=>{
    pdf.setTextColor(65,79,99);pdf.setFont("helvetica","normal");pdf.setFontSize(size);
    pdf.text(clean(text),x,yy);
  };
  const line=()=>{pdf.setDrawColor(225,232,240);pdf.line(left,y,right,y);y+=5;};
  const checkHeight=(height=18)=>{if(y+height>275)newPage();};
  // Header matches the app's dark / amber brand identity, print-friendly.
  pdf.setFillColor(12,20,38);pdf.rect(0,0,210,35,"F");
  pdf.setFillColor(255,205,0);pdf.roundedRect(left,11,20,14,3,3,"F");
  pdf.setTextColor(8,15,28);pdf.setFont("helvetica","bold");pdf.setFontSize(9);
  pdf.text("CB",left+5.6,20);
  pdf.setTextColor(255,255,255);pdf.setFontSize(15);pdf.text("CALISKAN BUSINESS",41,19);
  pdf.setFontSize(8);pdf.text("SIPARIS OZETI - FATURA DEGILDIR",41,25);
  y=45;
  title(variant==="simple"?"SADE URUN LISTESI":"STANDART SIPARIS DETAYI",left,y,14);y+=10;
  body("Siparis No: #"+String(order.order_number||order.order_id||order.id),left,y);
  body("Tarih: "+(order.created_at?new Date(order.created_at).toLocaleString("tr-TR"):"-"),left,y+5,9);
  y+=5;
  y+=7;
  if(variant==="standard"){
    line();
    if(order.customer_company){body("Firma",left,y);title(order.customer_company,42,y,9);y+=7;}
    if(order.delivery_address){
      body("Teslimat",left,y);
      const lines=pdf.splitTextToSize(clean(order.delivery_address),145);
      pdf.setTextColor(15,23,42);pdf.setFont("helvetica","normal");pdf.setFontSize(8.5);
      pdf.text(lines,42,y);y+=Math.max(1,lines.length)*5+2;
    }
    body("Durum",left,y);title(["paid","approved","confirmed","onaylandi"].includes(String(order.status))?"Onaylandi":"Onay Bekliyor",42,y,9);y+=7;
    body("Odeme",left,y);title(order.payment_method==="bank_transfer"?"Havale / EFT":
      order.payment_method==="card"?"Kredi / Banka Karti":"Belirtilmemis",42,y,9);y+=7;
    body("Teslimat turu",left,y);title(({warehouse:"Depo",direct:"Dogrudan teslimat",cargo:"Kargo",freight:"Ambar / Nakliye",pickup:"Magazadan teslim"} as Record<string,string>)[order.delivery_mode]||"Belirtilmemis",42,y,9);y+=9;
  }else y+=3;
  const heading=()=>{
    pdf.setFillColor(241,245,249);pdf.roundedRect(left,y-5,width,11,2,2,"F");
    title("URUN / KOD",left+3,y+2,8);title("KOLI / ADET",112,y+2,8);title("TUTAR",right-22,y+2,8);y+=13;
  };
  heading();
  for(let i=0;i<(order.items||[]).length;i++){
    const item=order.items[i];
    const name=clean(item.name||item.sku||"Urun");
    const textLines=pdf.splitTextToSize((i+1)+". "+name,88);
    const height=Math.max(22,textLines.length*4.5+9);
    if(y+height+12>275){newPage();heading();}
    pdf.setFont("helvetica","bold");pdf.setFontSize(9);pdf.setTextColor(20,30,44);
    pdf.text(textLines,left+3,y);
    body(item.sku?"Kod: "+item.sku:"",left+3,y+textLines.length*4.5+0.5,7);
    body("Koli: "+String(item.boxes??"-"),112,y,8);
    body("Koli ici: "+String(item.unitsPerBox??"-"),112,y+5,8);
    body("Adet: "+String(item.totalUnits??"-"),112,y+10,8);
    body("Birim: "+currency(item.price),112,y+15,8);
    pdf.setFont("helvetica","bold");pdf.setTextColor(15,23,42);pdf.setFontSize(8.5);
    pdf.text(currency(item.total),right-3,y,{align:"right"});
    y+=height;line();
  }
  checkHeight(55);y+=5;
  body("Toplam koli: "+String(sumKnown(order.items.map(item=>item.boxes))??"-"),left,y);
  body("Toplam adet: "+String(sumKnown(order.items.map(item=>item.totalUnits))??"-"),left,y+6);
  const subtotal=sumKnown(order.items.map(item=>item.total));
  body("Urun ara toplami: "+currency(subtotal),left,y+12);
  const recorded=orderNumberValue(order.subtotal);
  const difference=subtotal!==null&&recorded!==null?Math.round((recorded-subtotal)*100)/100:null;
  if(difference!==null&&difference!==0)body("Toplam farki: "+(difference<0?"-":"")+currency(Math.abs(difference)),left,y+18);
  pdf.setFillColor(238,246,255);pdf.roundedRect(103,y-6,92,24,3,3,"F");
  body("GENEL TOPLAM",108,y+1,9);
  pdf.setTextColor(10,36,78);pdf.setFontSize(12);pdf.setFont("helvetica","bold");
  pdf.text(currency(order.subtotal),190,y+11,{align:"right"});
  y+=29;
  checkHeight(14);
  body("Belge: Siparis ozeti. Resmi fatura yerine gecmez.",left,y,7.5);
  // Do not add customer phone, buyer email, full account record or raw order JSON.
  return Buffer.from(pdf.output("arraybuffer"));
}
