import {jsPDF} from "jspdf";
type Statement={product:{name?:string|null;sku?:string|null;stock?:string|number|null;unit?:string|null};stats:{purchased:string|number;sold:string|number;manual_in:string|number;manual_out:string|number;sale_returned:string|number;purchase_returned:string|number;unrecorded_balance:string|number};entries:Array<{created_at:string;reason:string;delta:string|number;unit_price?:string|number|null;line_total?:string|number|null;tax_rate?:string|number|null;invoice_no?:string|null;issued_at?:string|null;party_name?:string|null;note?:string|null;voided_at?:string|null}>};
const labels:Record<string,string>={purchase:"Alış",sale:"Satış",sale_return:"Satış iadesi",purchase_return:"Alış iadesi",adjustment:"Manuel stok"};
const qty=(v:unknown)=>v==null?"—":Number(v).toLocaleString("tr-TR",{maximumFractionDigits:3});
const money=(v:unknown)=>v==null?"—":Number(v).toLocaleString("tr-TR",{minimumFractionDigits:2,maximumFractionDigits:2})+" TL";
const date=(v:string)=>new Date(v).toLocaleString("tr-TR",{timeZone:"Europe/Istanbul",dateStyle:"short",timeStyle:"short"});
export function downloadDukkanStockStatement(data:Statement){
 const pdf=new jsPDF({orientation:"landscape",unit:"mm",format:"a4",compress:true});
 const rows=[...data.entries].reverse(),size=12,pages=Math.max(1,Math.ceil(rows.length/size));
 for(let p=0;p<pages;p++){
   if(p)pdf.addPage();
   const canvas=document.createElement("canvas");canvas.width=1754;canvas.height=1240;
   const ctx=canvas.getContext("2d");if(!ctx)throw Error("PDF çizim alanı açılamadı.");
   const rect=(x:number,y:number,w:number,h:number,color:string)=>{ctx.fillStyle=color;ctx.fillRect(x,y,w,h);};
   const text=(v:unknown,x:number,y:number,max:number,weight=400,font=19,color="#183355")=>{ctx.font=weight+" "+font+"px Arial, sans-serif";ctx.fillStyle=color;ctx.fillText(String(v??"—"),x,y,max);};
   rect(0,0,1754,1240,"#ffffff");rect(0,0,1754,125,"#122a51");
   text("ÇALIŞKAN DÜKKAN  |  STOK HAREKET EKSTRESİ",55,56,1590,800,35,"#ffffff");
   text("Düzenlenme: "+date(new Date().toISOString())+"   ·   Tüm kayıtlı hareketler",55,96,1590,400,20,"#dbeafe");
   text(data.product.name||"Ürün",55,166,1640,800,30);
   text("Stok kodu: "+(data.product.sku||"—")+"   ·   Güncel stok: "+qty(data.product.stock)+" "+(data.product.unit||"adet"),55,199,1640,600,22);
   text("Alış: "+qty(data.stats.purchased)+"   |   Satış: "+qty(data.stats.sold)+"   |   Satış iadesi: "+qty(data.stats.sale_returned)+"   |   Alış iadesi: "+qty(data.stats.purchase_returned)+"   |   Manuel giriş: "+qty(data.stats.manual_in)+"   |   Manuel çıkış: "+qty(data.stats.manual_out),55,237,1640,500,20);
   text("Başlangıç / kayıtsız stok farkı: "+qty(data.stats.unrecorded_balance)+"   ·   Silinen hareketler stok toplamına dahil değildir.",55,270,1640,400,17);
   rect(45,296,1664,45,"#e9f1fa");
   const xs=[55,245,460,610,815,935,1140];const ws=[180,205,140,195,110,195,560];
   ["Tarih / Saat","İşlem","Stok farkı","Birim fiyat","KDV","Tutar","Belge / Cari / Açıklama"].forEach((h,i)=>text(h,xs[i],325,ws[i],700,19));
   rows.slice(p*size,(p+1)*size).forEach((r,i)=>{
     const y=350+i*66;if(i%2===1)rect(45,y,1664,66,"#f4f8fc");
     const delta=Number(r.delta),isVoid=Boolean(r.voided_at);
     const vals=[date(r.created_at),(labels[r.reason]||r.reason)+(isVoid?" (Silindi)":""),(delta>0?"+":"")+qty(delta),money(r.unit_price),r.tax_rate==null?"—":"%"+qty(r.tax_rate),money(r.line_total)];
     vals.forEach((v,j)=>text(v,xs[j],y+27,ws[j],j===2?700:400,18,j===2&&!isVoid?(delta>0?"#08764e":"#b91c1c"):"#183355"));
     text([r.invoice_no?"#"+r.invoice_no:"",r.party_name,r.issued_at?String(r.issued_at).slice(0,10):""].filter(Boolean).join(" · ")||"—",xs[6],y+22,ws[6],600,17);
     if(r.note)text(r.note,xs[6],y+45,ws[6],400,16);
   });
   if(!rows.length)text("Kayıtlı hareket bulunamadı.",55,382,1600,500,22);
   rect(45,1154,1664,2,"#dce7f4");text("Dahili stok raporu • Geçmişi bulunmayan başlangıç stoğu için işlem üretilmez.",55,1191,1440,400,18);text("Sayfa "+(p+1)+" / "+pages,1520,1191,180,700,18);
   pdf.addImage(canvas.toDataURL("image/jpeg",0.86),"JPEG",0,0,297,210);
 }
 pdf.save("Stok-Hareket-Ekstresi-"+String(data.product.sku||"urun").replace(/[^a-zA-Z0-9_-]/g,"_")+".pdf");
}
