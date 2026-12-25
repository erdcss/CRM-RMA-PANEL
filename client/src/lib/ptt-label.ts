import JsBarcode from "jsbarcode";
export type PttLabel={barcode:string;environment:string;orderNumber:string;reference:string;parcelNo:number;parcelCount:number;recipient:string;phone:string;city:string;district:string;address:string;weightGrams:number;desi:number;codAmount:number;sender:{name:string;address:string;city:string;district:string;phone:string}|null};
const esc=(v:unknown)=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]!));
function label(p:PttLabel){
 const svg=document.createElementNS("http://www.w3.org/2000/svg","svg");
 JsBarcode(svg,p.barcode,{format:"CODE128",width:2,height:80,displayValue:false,margin:10});
 return `<section>${p.environment==="production"?"":'<p class="test">TEST GÖNDERİSİ — KARGOYA VERMEYİN</p>'}
<header><b>PTT KARGO</b><span>Koli ${p.parcelNo}/${p.parcelCount}</span></header>
${p.sender?`<div class="sender"><small>GÖNDERİCİ</small>${esc(p.sender.name)} · ${esc(p.sender.phone)}<br>${esc(p.sender.address)} ${esc(p.sender.district)}/${esc(p.sender.city)}</div>`:""}
<div class="to"><small>ALICI</small><strong>${esc(p.recipient)}</strong><br>${esc(p.phone)}<p>${esc(p.address)}</p><strong>${esc(p.district)} / ${esc(p.city)}</strong></div>
<div class="meta"><span>${esc(p.orderNumber||p.reference)}</span><span>${(p.weightGrams/1000).toLocaleString("tr-TR")} kg</span><span>${p.desi.toLocaleString("tr-TR")} desi</span></div>
${p.codAmount>0?`<div class="cod">KAPIDA ÖDEME: ${p.codAmount.toLocaleString("tr-TR",{minimumFractionDigits:2})} TL</div>`:""}
<div class="code">${svg.outerHTML}<b>${esc(p.barcode)}</b></div></section>`;
}
export function pttLabelDocument(rows:PttLabel[]){
 return `<!doctype html><html lang="tr"><head><meta charset="utf-8"><title>PTT Kargo Etiketi</title><style>
@page{size:100mm 150mm;margin:0}*{box-sizing:border-box}body{margin:0;font:12px/1.35 Arial,sans-serif;color:#000}
section{width:100mm;height:149mm;padding:5mm;display:flex;flex-direction:column;gap:3mm;overflow:hidden;break-after:page}section:last-child{break-after:auto}
header,.meta{display:flex;justify-content:space-between;gap:3mm}header{font-size:16px;border-bottom:2px solid;padding-bottom:2mm}small{display:block;font-size:9px;font-weight:bold}
.sender{font-size:10px}.to{border:2px solid;padding:3mm;font-size:14px;flex:1;overflow-wrap:anywhere}.to p{margin:2mm 0}.cod,.test{border:2px solid;text-align:center;font-weight:bold;padding:2mm;margin:0}
.code{text-align:center;font-size:17px;letter-spacing:2px}.code svg{display:block;width:100%;height:24mm}</style></head><body>${rows.map(label).join("")}</body></html>`;
}
export function printPttLabels(rows:PttLabel[]){
 const frame=document.createElement("iframe");
 frame.setAttribute("aria-hidden","true");frame.style.cssText="position:fixed;width:0;height:0;border:0;right:0;bottom:0";
 frame.srcdoc=pttLabelDocument(rows);
 frame.onload=()=>{const w=frame.contentWindow;if(!w)return;w.onafterprint=()=>setTimeout(()=>frame.remove(),500);w.focus();w.print();};
 document.body.appendChild(frame);
}
