import {isShippingCostType} from "@shared/dukkan-shipping-cost";
import {jsPDF} from "jspdf";
import JsBarcode from "jsbarcode";
import {exportFreightReceipt} from "@/lib/dukkan-freight-receipt";
import {useEffect,useMemo,useState} from "react";
import * as Dialog from "@radix-ui/react-dialog";
import {useBranding} from "@/hooks/use-branding";
import {Barcode,Printer,Truck,X,Download} from "lucide-react";
import {DukkanFreightPicker} from "./dukkan-logistics";

const standard=["Kargo","Ambar","Nakliye"];
const ADD="__custom__";
const field="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm text-[#142b4e] outline-none focus:border-sky-400 focus:ring-2 focus:ring-sky-100";
export function DukkanShippingType({base,value,onChange,disabled,packageCount,onPackageCountChange,freightCompanyId,onFreightCompanyChange,freightCompanyName,shippingCost,carrierName,onCarrierChange}:{base:string;value:string;onChange:(s:string)=>void;disabled?:boolean;packageCount?:string;onPackageCountChange?:(s:string)=>void;freightCompanyId?:string;onFreightCompanyChange?:(s:string)=>void;freightCompanyName?:string;carrierName?:string;onCarrierChange?:(value:string)=>void;shippingCost?:{payer:string;amount:string;onChange:(payer:string,amount:string)=>void;required?:boolean}}){
  const [custom,setCustom]=useState(false),[draft,setDraft]=useState(""),[options,setOptions]=useState<string[]>([]);
  useEffect(()=>{let active=true;setOptions([]);fetch(base+"/shipping-types",{credentials:"include",cache:"no-store"}).then(r=>r.ok?r.json():[]).then(r=>{if(active&&Array.isArray(r))setOptions(r.filter(v=>typeof v==="string"&&!standard.includes(v)));}).catch(()=>{});return()=>{active=false;};},[base]);
  const extras=[...new Set([...options,...(value&&!standard.includes(value)?[value]:[])])];
  return <div className="mt-4 rounded-2xl border border-[#dbe8f6] bg-[#f5f9ff] p-4">
    <div className="mb-2 flex items-center gap-2 text-sm font-bold text-[#123d70]"><Truck size={18}/> Gönderim Tipi</div>
    <div className="flex flex-wrap items-start gap-2">
      <select aria-label="Gönderim tipi" disabled={disabled} className={field+" sm:max-w-xs"} value={custom?ADD:value} onChange={e=>{if(e.target.value===ADD){setCustom(true);setDraft("");}else{setCustom(false);onChange(e.target.value);}}}>
        <option value="">Gönderim tipi seçin (isteğe bağlı)</option>
        {standard.map(v=><option key={v} value={v}>{v}</option>)}
        <option value={ADD}>+ Seçenek Ekle</option>
        {extras.length>0&&<optgroup label="Özel gönderim tipleri">{extras.map(v=><option key={v} value={v}>{v}</option>)}</optgroup>}
      </select>
      {custom&&<div className="flex min-w-0 flex-1 flex-wrap gap-2"><input aria-label="Yeni gönderim tipi" maxLength={80} className={field+" flex-1"} placeholder="Özel gönderim tipi" value={draft} onChange={e=>setDraft(e.target.value)} onKeyDown={e=>{if(e.key==="Enter")e.preventDefault();}}/><button type="button" disabled={disabled||!draft.trim()||draft.trim()===ADD} className="rounded-xl bg-[#123d70] px-4 py-2 text-sm font-bold text-white disabled:opacity-40" onClick={()=>{const v=draft.trim();setOptions(old=>[...new Set([...old,v])]);onChange(v);setCustom(false);}}>Ekle</button><button type="button" className="text-sm text-slate-600" onClick={()=>setCustom(false)}>Vazgeç</button></div>}
    </div>
    {value.trim().toLocaleLowerCase("tr-TR")==="ambar"&&onFreightCompanyChange&&<DukkanFreightPicker base={base} value={freightCompanyId||""} savedName={freightCompanyName} onChange={onFreightCompanyChange} disabled={disabled}/>}
    {value&&onPackageCountChange&&<label className="mt-3 block max-w-xs text-xs font-bold">Toplam Koli Miktarı<input type="number" min={1} max={999999} step={1} inputMode="numeric" placeholder="Koli adedi" className={field+" mt-1"} value={packageCount||""} onChange={e=>onPackageCountChange(e.target.value)} disabled={disabled}/></label>}
    {shippingCost&&isShippingCostType(value)&&onCarrierChange&&!(value.trim().toLocaleLowerCase("tr-TR")==="ambar"&&onFreightCompanyChange)&&<label className="mt-3 block max-w-sm text-xs font-bold">Taşıyıcı firma<input className={field+" mt-1"} value={carrierName||""} maxLength={200} disabled={disabled} onChange={e=>onCarrierChange(e.target.value)}/></label>}
    {shippingCost&&isShippingCostType(value)&&<div className="mt-3 grid gap-3 sm:grid-cols-2">
      <label className="block text-xs font-bold">Nakliye ücretini kim karşılıyor?
        <select aria-label="Nakliye ücretini kim karşılıyor?" className={field+" mt-1"} value={shippingCost.payer} required={shippingCost.required} disabled={disabled} onChange={e=>shippingCost.onChange(e.target.value,e.target.value==="company"?shippingCost.amount:"")}>
          <option value="">Karşılayan tarafı seçin</option><option value="buyer">Alıcı karşılıyor</option><option value="company">Çalışkan karşılıyor</option>
        </select>
      </label>
      {shippingCost.payer==="company"&&<label className="block text-xs font-bold">Nakliye tutarı (TL)
        <input aria-label="Nakliye tutarı (TL)" type="text" inputMode="decimal" maxLength={12} required className={field+" mt-1"} placeholder="0,00" value={shippingCost.amount} disabled={disabled} onChange={e=>{const v=e.target.value;if(/^\d{0,9}(?:[.,]\d{0,2})?$/.test(v))shippingCost.onChange("company",v);}}/>
        <span className="mt-1 block font-normal text-slate-500">Müşterinin fatura toplamına ve cari borcuna eklenmez.</span>
      </label>}
    </div>}
    <p className="mt-2 text-xs text-slate-500">Gönderim tipi ve koli miktarı faturaya kaydedilir. Barkod etiketi kayıtlı fatura numarasıyla hazırlanır.</p>
  </div>;
}
type Contact={name:string;address:string;phone:string;contact:string};
export type ShippingLabelData={invoiceNo:string;shippingType:string;packageCount?:number|null;storeName?:string;companyEmail?:string;receiverRegion?:{city:string;district:string};freightName?:string;freightPhone?:string;sender:Contact;receiver:Contact};
type Label=ShippingLabelData;
// Code 39 numeric subset: narrow/wide widths, alternating black/white.
const patterns:Record<string,string>={"0":"nnnwwnwnn","1":"wnnwnnnnw","2":"nnwwnnnnw","3":"wnwwnnnnn","4":"nnnwwnnnw","5":"wnnwwnnnn","6":"nnwwwnnnn","7":"nnnwnnwnw","8":"wnnwnnwnn","9":"nnwwnnwnn","*":"nwnnwnwnn"};
export function shippingBarcode(value:string){
  // Order numbers contain letters and are too long for Code 39; invoices keep their numeric barcode.
  if(/^CLK-[0-9A-Z-]{1,32}$/.test(value)){
    const target:{encodings?:{data:string}[]}={};JsBarcode(target,value,{format:"CODE128"});
    const bits=(target.encodings||[]).map(e=>e.data).join("");if(!bits)throw Error("Sipariş barkodu çizilemedi.");
    return {width:bits.length+20,bars:[...bits.matchAll(/1+/g)].map(m=>({x:10+m.index!,w:m[0].length}))};
  }
  if(!/^\d{1,18}$/.test(value))throw Error("Barkod için sayısal fatura numarası gerekli.");
  let x=10;const bars:{x:number;w:number}[]=[];
  for(const ch of "*"+value+"*"){patterns[ch].split("").forEach((width,i)=>{const w=width==="w"?3:1;if(i%2===0)bars.push({x,w});x+=w;});x++;}
  return {width:x+10,bars};
}
const PAPER_WIDTH=100, PAPER_HEIGHT=150;
export type ThermalLogo={canvas:HTMLCanvasElement;preview:string};
/** Use the published B2B brand asset, not a second or hard-coded logo.
 * Prepare it in printer dots and monochrome so coloured marks stay visible.
 */
export async function loadThermalLogo(sources:string[],signal:AbortSignal):Promise<ThermalLogo|null>{
  for(const source of sources){
    if(signal.aborted)return null;
    try{
      const url=new URL(source,window.location.origin);
      if(url.origin!==window.location.origin)continue;
      const response=await fetch(url.toString(),{credentials:"include",signal});
      if(!response.ok||!response.headers.get("content-type")?.startsWith("image/"))continue;
      const blob=await response.blob(),objectUrl=URL.createObjectURL(blob);
      try{
        const img=new Image();img.src=objectUrl;await img.decode();
        if(!img.naturalWidth||!img.naturalHeight)continue;
        // Bound decoding work and preserve the original aspect ratio.
        const factor=Math.min(1,768/img.naturalWidth,768/img.naturalHeight);
        const raster=document.createElement("canvas");
        raster.width=Math.max(1,Math.round(img.naturalWidth*factor));raster.height=Math.max(1,Math.round(img.naturalHeight*factor));
        const rc=raster.getContext("2d");if(!rc)continue;
        rc.drawImage(img,0,0,raster.width,raster.height);
        const data=rc.getImageData(0,0,raster.width,raster.height);
        let visible=0,light=0,transparent=0;
        for(let i=0;i<data.data.length;i+=4){
          const a=data.data[i+3];if(a<32){transparent++;continue;}
          visible++;if(Math.min(data.data[i],data.data[i+1],data.data[i+2])>230)light++;
        }
        // White artwork on transparency needs a dark silhouette on white paper.
        const invertLight=transparent>raster.width*raster.height*0.1&&visible>0&&light/visible>0.85;
        let x0=raster.width,y0=raster.height,x1=-1,y1=-1;
        for(let y=0;y<raster.height;y++)for(let x=0;x<raster.width;x++){
          const i=(y*raster.width+x)*4,a=data.data[i+3];
          const min=Math.min(data.data[i],data.data[i+1],data.data[i+2]);
          const dark=a>=80&&(invertLight||min<225);
          const tone=dark?0:255;data.data[i]=data.data[i+1]=data.data[i+2]=tone;data.data[i+3]=255;
          if(dark){x0=Math.min(x0,x);y0=Math.min(y0,y);x1=Math.max(x1,x);y1=Math.max(y1,y);}
        }
        if(x1<x0||y1<y0)continue;
        rc.putImageData(data,0,0);
        const sw=x1-x0+1,sh=y1-y0+1,scale=Math.min(350/sw,82/sh);
        const canvas=document.createElement("canvas");
        canvas.width=Math.max(1,Math.round(sw*scale));canvas.height=Math.max(1,Math.round(sh*scale));
        const ctx=canvas.getContext("2d");if(!ctx)continue;
        ctx.fillStyle="#fff";ctx.fillRect(0,0,canvas.width,canvas.height);
        ctx.drawImage(raster,x0,y0,sw,sh,0,0,canvas.width,canvas.height);
        return {canvas,preview:canvas.toDataURL("image/png")};
      }finally{URL.revokeObjectURL(objectUrl);}
    }catch{if(signal.aborted)return null;}
  }
  return null;
}
function labelCanvas(label:Label,logo:ThermalLogo|null){
  if(!label.shippingType.trim())throw Error("Gönderim tipini seçin.");
  if(label.packageCount!=null&&(!Number.isInteger(label.packageCount)||label.packageCount<1||label.packageCount>999999))throw Error("Geçerli toplam koli miktarı girin.");
  // Native 203 DPI portrait artwork: 94 x 141 mm printable inset on 100 x 150 mm stock.
  // All geometry and barcode modules are integer printer dots. No 90-degree rotation.
  const canvas=document.createElement("canvas");canvas.width=752;canvas.height=1128;
  const ctx=canvas.getContext("2d");if(!ctx)throw Error("Etiket çizimi açılamadı.");
  ctx.fillStyle="#fff";ctx.fillRect(0,0,752,1128);
  const ink="#000",paper="#fff";
  const text=(v:string,x:number,y:number,size:number,bold=true,maxWidth?:number,align:CanvasTextAlign="left",color=ink)=>{
    ctx.fillStyle=color;ctx.font=(bold?"700 ":"400 ")+size+"px Arial, sans-serif";ctx.textAlign=align;
    if(maxWidth)ctx.fillText(v,x,y,maxWidth);else ctx.fillText(v,x,y);
  };
  const wrap=(value:string,maxWidth:number)=>{
    const lines:string[]=[];
    for(const paragraph of String(value||"").split(/\r?\n/)){
      let line="";
      for(const word of paragraph.split(/\s+/).filter(Boolean)){
        const next=line?line+" "+word:word;
        if(ctx.measureText(next).width<=maxWidth){line=next;continue;}
        if(line)lines.push(line);line="";
        for(const ch of word){if(line&&ctx.measureText(line+ch).width>maxWidth){lines.push(line);line="";}line+=ch;}
      }
      if(line)lines.push(line);
    }
    return lines;
  };
  const rule=(x1:number,y1:number,x2:number,y2:number,width=4)=>{
    ctx.strokeStyle=ink;ctx.lineWidth=width;ctx.beginPath();ctx.moveTo(x1,y1);ctx.lineTo(x2,y2);ctx.stroke();
  };
  const rounded=(x:number,y:number,w:number,h:number,r=12,width=4)=>{
    ctx.strokeStyle=ink;ctx.lineWidth=width;ctx.beginPath();ctx.roundRect(x,y,w,h,r);ctx.stroke();
  };
  // Center the published logo above the title, as in the approved design.
  if(logo)ctx.drawImage(logo.canvas,Math.round((752-logo.canvas.width)/2),Math.round((90-logo.canvas.height)/2)+3);
  else text("ÇALIŞKAN B2B",376,68,52,true,690,"center");
  text("SEVKİYAT ETİKETİ",376,142,47,true,698,"center");
  rule(18,158,734,158,5);
  // Full-width stacked contact panels. Text shrinks only when needed; no address truncation.
  const card=(title:string,person:Contact,y:number,h:number,receiver:boolean)=>{
    const x=18,w=716,pad=18,limit=w-pad*2,tabH=40;
    rounded(x,y+24,w,h-24,12,4);
    ctx.fillStyle=ink;ctx.beginPath();ctx.moveTo(x,y+12);ctx.quadraticCurveTo(x,y,x+12,y);
    ctx.lineTo(x+304,y);ctx.quadraticCurveTo(x+314,y,x+320,y+10);ctx.lineTo(x+345,y+tabH);
    ctx.lineTo(x,y+tabH);ctx.closePath();ctx.fill();
    text(title,x+pad,y+29,26,true,305,"left",paper);
    const fields=[
      {value:person.name,size:receiver?37:30,bold:true},
      {value:person.contact,size:receiver?30:26,bold:true},
      {value:person.address,size:26,bold:true},
      {value:person.phone?"Tel: "+person.phone:"",size:28,bold:true}
    ].filter(f=>f.value.trim());
    let plan:{lines:string[];size:number;bold:boolean;lineHeight:number}[]=[];
    const available=h-tabH-24;
    for(let shrink=0;shrink<=14;shrink++){
      plan=fields.map(f=>{
        const size=Math.max(16,f.size-shrink);
        ctx.font=(f.bold?"700 ":"400 ")+size+"px Arial, sans-serif";
        return {lines:wrap(f.value,limit),size,bold:f.bold,lineHeight:Math.ceil(size*1.14)};
      });
      const height=plan.reduce((sum,f)=>sum+f.lines.length*f.lineHeight,0)+Math.max(0,plan.length-1)*5;
      if(height<=available)break;
      if(shrink===14)throw Error("Firma bilgileri etikete sığmıyor. Adres veya firma adını kısaltın.");
    }
    let top=y+tabH+12;
    for(const f of plan){for(const line of f.lines){text(line,x+pad,top+f.size,f.size,f.bold,limit);top+=f.lineHeight;}top+=5;}
  };
  card("GÖNDEREN FİRMA",label.sender,177,226,false);
  card("ALICI FİRMA",label.receiver,420,260,true);
  // Freight contact sits below both address panels in the approved two-column row.
  const freightName=label.freightName?.trim()||"",freightPhone=label.freightPhone?.trim()||"";
  rounded(18,696,716,91,11,4);
  if(freightName||freightPhone){
    rule(330,707,330,776,3);
    text("Gönderim: "+label.shippingType,33,749,29,true,282);
    if(freightName)text("Ambar: "+freightName,345,freightPhone?729:749,26,true,372);
    if(freightPhone)text("Tel: "+freightPhone,345,freightName?763:749,25,true,372);
  }else text("Gönderim: "+label.shippingType,376,751,30,true,676,"center");
  // Compact Code 39 barcode, generated from the real invoice number.
  // Retain a minimum two-dot narrow element and ten-module quiet zones.
  const barcode=shippingBarcode(label.invoiceNo);
  const module=Math.min(2,Math.floor((752-36)/barcode.width));
  if(module<2)throw Error("Barkod etikete sığmıyor.");
  const left=Math.floor((752-barcode.width*module)/2);
  ctx.fillStyle=ink;
  for(const bar of barcode.bars)ctx.fillRect(left+bar.x*module,808,bar.w*module,74);
  text(label.invoiceNo,376,916,30,true,696,"center");
  rounded(18,939,716,152,16,5);
  text("TOPLAM KOLİ: "+(label.packageCount??"—"),376,1038,72,true,676,"center");
  rule(18,1108,734,1108,3);
  // Binarize anti-aliased artwork for sharp thermal output.
  const data=ctx.getImageData(0,0,canvas.width,canvas.height);
  for(let i=0;i<data.data.length;i+=4){const black=data.data[i]<190?0:255;data.data[i]=data.data[i+1]=data.data[i+2]=black;data.data[i+3]=255;}
  ctx.putImageData(data,0,0);
  return canvas;
}
export function renderShippingLabel(label:Label,logo:ThermalLogo|null):jsPDF{
  const canvas=labelCanvas(label,logo),width=PAPER_WIDTH,height=PAPER_HEIGHT;
  const pdf=new jsPDF({orientation:"portrait",unit:"mm",format:[width,height],compress:true});
  pdf.addImage(canvas.toDataURL("image/png"),"PNG",3,4.5,94,141);
  if(pdf.getNumberOfPages()!==1)throw Error("Etiket tek sayfa oluşturulamadı.");
  return pdf;
}
async function downloadLabel(label:Label,logo:ThermalLogo|null){
  renderShippingLabel(label,logo).save("Sevkiyat-"+label.invoiceNo+"-100x150.pdf");
}
type DesktopLabelBridge={printShippingLabel:(png:string)=>Promise<{ok:boolean;error?:string}>};
async function printLabel(label:Label,logo:ThermalLogo|null){
  await printLabelCanvas(labelCanvas(label,logo));
}
/** Shared by every 100 x 150 mm label, so all of them print at the same size. */
export async function printLabelCanvas(canvas:HTMLCanvasElement,extra:HTMLCanvasElement[]=[]){
  const png=canvas.toDataURL("image/png");
  const desktop=(window as Window&{caliskanDukkan?:DesktopLabelBridge}).caliskanDukkan;
  if(desktop?.printShippingLabel){
    let result=await desktop.printShippingLabel(png);
    // Installed older desktop builds accept only the legacy PNG dimensions.
    if(!result.ok&&result.error==="Etiket ölçüsü geçersiz."){
      const legacy=document.createElement("canvas");legacy.width=1200;legacy.height=1800;
      const ctx=legacy.getContext("2d");if(!ctx)throw Error("Etiket uyumluluk çizimi açılamadı.");
      ctx.imageSmoothingEnabled=false;ctx.drawImage(canvas,0,0,legacy.width,legacy.height);
      result=await desktop.printShippingLabel(legacy.toDataURL("image/png"));
    }
    if(!result.ok&&result.error!=="cancelled")throw Error(result.error||"Yazdırma tamamlanamadı.");
    if(result.ok&&extra.length)await printLabelCanvas(extra[0],extra.slice(1));
    return;
  }
  // Browser fallback: a single fixed-position image, no in-flow content
  // that can create a second page. Leave a 3 mm / 4.5 mm safety inset.
  const frame=document.createElement("iframe");
  frame.style.cssText="position:fixed;left:-10000px;top:0;width:100mm;height:150mm;border:0";
  frame.setAttribute("title","Sevkiyat etiketi");
  const html=extra.length?'<!doctype html><html lang="tr"><head><meta charset="utf-8"><title>Sevkiyat etiketleri</title><style>@page{size:100mm 150mm;margin:0}html,body{margin:0!important;padding:0!important;background:#fff}div{position:relative;width:100mm;height:149.5mm;overflow:hidden;break-after:page}div:last-child{break-after:auto}img{display:block;position:absolute;left:3mm;top:4.5mm;width:94mm;height:141mm;image-rendering:pixelated}</style></head><body>'+[png,...extra.map(c=>c.toDataURL("image/png"))].map(src=>'<div><img alt="Sevkiyat etiketi" src="'+src+'"></div>').join("")+'</body></html>'
    :'<!doctype html><html lang="tr"><head><meta charset="utf-8"><title>Sevkiyat etiketi</title><style>@page{size:100mm 150mm;margin:0}html,body{margin:0!important;padding:0!important;width:100%;height:100%;overflow:hidden!important;background:#fff}img{display:block;position:fixed;left:3mm;top:4.5mm;width:94mm;height:141mm;object-fit:contain;image-rendering:pixelated;break-inside:avoid;page-break-inside:avoid}</style></head><body><img alt="Sevkiyat etiketi" src="'+png+'"></body></html>';
  await new Promise<void>((resolve,reject)=>{
    frame.onload=async()=>{try{
      const w=frame.contentWindow;if(!w)throw Error("Yazdırma açılamadı");
      const images=Array.from(frame.contentDocument?.querySelectorAll("img")||[]);if(!images.length)throw Error("Etiket görseli yüklenemedi");await Promise.all(images.map(img=>img.decode()));
      w.addEventListener("afterprint",()=>frame.remove(),{once:true});
      w.focus();w.print();resolve();
    }catch(e){frame.remove();reject(e);}};
    frame.srcdoc=html;document.body.appendChild(frame);
  });
}
/** source "b2b-orders" prints for a freight order that has no invoice yet; invoiceId is then the order id. */
export function DukkanShippingLabelDialog({base,invoiceId,onClose,mode="label",source="invoices"}:{base:string;invoiceId:string;onClose:()=>void;mode?:"label"|"freight";source?:"invoices"|"b2b-orders"}){
  const [label,setLabel]=useState<Label|null>(null),[error,setError]=useState("");
  const freightDocument=mode==="freight";
  const forOrder=Boolean(label?.invoiceNo.startsWith("CLK-"));
  const cargoDocument=freightDocument&&label?.shippingType.trim().toLocaleLowerCase("tr-TR")==="kargo";
  const [dispatchDate,setDispatchDate]=useState(()=>new Intl.DateTimeFormat("sv-SE",{timeZone:"Europe/Istanbul",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date()));
  const [documentBusy,setDocumentBusy]=useState(false);
  const {data:branding}=useBranding();
  const logoUrl=branding?.b2b_logo||"";
  const [logo,setLogo]=useState<ThermalLogo|null>(null),[logoLoading,setLogoLoading]=useState(true);
  useEffect(()=>{
    const ctl=new AbortController();setLogoLoading(true);setLogo(null);
    const timeout=window.setTimeout(()=>{ctl.abort();setLogoLoading(false);},8000);
    const sources=Array.from(new Set([logoUrl,"/api/public/branding-asset/b2b_logo","/api/public/branding-asset/b2b_mobile_logo"].filter(Boolean)));
    void loadThermalLogo(sources,ctl.signal).then(result=>{
      if(!ctl.signal.aborted){setLogo(result);setLogoLoading(false);}
    }).finally(()=>window.clearTimeout(timeout));
    return()=>{ctl.abort();window.clearTimeout(timeout);};
  },[logoUrl]);
  const [printError,setPrintError]=useState(""),[pdfBusy,setPdfBusy]=useState(false),[printBusy,setPrintBusy]=useState(false);
  useEffect(()=>{let active=true;setLabel(null);setError("");const load=async(kind:string,id:string)=>{const r=await fetch(base+"/"+kind+"/"+encodeURIComponent(id)+"/shipping-label",{credentials:"include",cache:"no-store"}),data=await r.json();if(!r.ok)throw Error(data.error||"Etiket yüklenemedi.");return data;};load(source,invoiceId).then(data=>data.invoiceId?load("invoices",data.invoiceId):data).then(data=>{if(active)setLabel({...data,shippingType:String(data.shippingType||"")||(freightDocument?"Ambar":""),packageCount:data.packageCount==null?null:Number(data.packageCount)});}).catch(e=>{if(active)setError(e.message);});return()=>{active=false;};},[base,invoiceId,freightDocument,source]);
  const exportFreight=async(print:boolean)=>{
    if(!label||documentBusy)return;
    if(!label.packageCount||!Number.isInteger(label.packageCount)||label.packageCount>999999||label.packageCount<1){setPrintError("Geçerli toplam koli miktarını girin (1–999999).");return;}
    if(!cargoDocument&&(!label.shippingType.trim()||!label.receiver.address.trim()||!label.freightName?.trim()||!dispatchDate)){setPrintError("Gönderim tipi, ambar adı, sevk adresi, sevk tarihi ve toplam koli miktarını tamamlayın.");return;}
    const win=print?window.open("","_blank"):null;setDocumentBusy(true);setPrintError("");
    try{await exportFreightReceipt(label,dispatchDate,print,win);}catch(e){win?.close();setPrintError((e as Error).message);}finally{setDocumentBusy(false);}
  };
  const barcode=useMemo(()=>{try{return label?shippingBarcode(label.invoiceNo):null;}catch{return null;}},[label?.invoiceNo]);
  const preview=useMemo(()=>{
    if(!label||freightDocument||logoLoading)return null;
    try{return {src:labelCanvas(label,logo).toDataURL("image/png"),error:""};}
    catch(e){return {src:"",error:(e as Error).message};}
  },[label,logo,logoLoading,freightDocument]);
  const update=(side:"sender"|"receiver",key:keyof Contact,value:string)=>setLabel(old=>old?{...old,[side]:{...old[side],[key]:value}}:old);
  return <Dialog.Root open onOpenChange={v=>{if(!v)onClose();}}><Dialog.Portal>
    <Dialog.Overlay className="fixed inset-0 z-[110] bg-slate-950/55"/>
    <Dialog.Content className="fixed left-1/2 top-1/2 z-[111] flex max-h-[92dvh] w-[calc(100%_-_1.5rem)] max-w-[720px] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-2xl border bg-white text-[#142b4e] shadow-2xl">
      <div className="flex items-center justify-between gap-2 bg-[#122a51] p-4 text-white"><div><Dialog.Title className="flex items-center gap-2 text-lg font-black"><Barcode size={22}/> {freightDocument?"Ambar Gönderim Belgesi":"Barkod Etiketi"}</Dialog.Title><Dialog.Description className="text-xs text-slate-200">{freightDocument?"Tek sayfa · İki nüsha · Ambar fişi":"100 × 150 mm · Dikey gönderim etiketi"}</Dialog.Description></div><Dialog.Close asChild><button type="button" aria-label="Kapat"><X size={22}/></button></Dialog.Close></div>
      <div className="min-h-0 flex-1 overflow-y-auto p-4">{error?<p role="alert" className="text-red-700">{error}</p>:!label?<p>Etiket hazırlanıyor...</p>:<>
        <p className="mb-3 text-sm font-bold">{forOrder?"Sipariş":"Fatura"} {label.invoiceNo}</p>
        <label className="mb-3 block text-xs font-bold">Gönderim Tipi<input className={field+" mt-1"} maxLength={80} list="dukkan-print-shipping-types" value={label.shippingType} placeholder="Kargo, Ambar, Nakliye..." onChange={e=>{setPrintError("");setLabel(old=>old?{...old,shippingType:e.target.value}:old);}}/><datalist id="dukkan-print-shipping-types">{standard.map(v=><option key={v} value={v}/>)}</datalist></label>
        {cargoDocument&&<p className="mb-3 rounded-lg bg-sky-50 p-2 text-xs text-sky-800">Kargo gönderiminde yalnızca toplam koli miktarı zorunludur. Diğer alanları boş bırakabilirsiniz.</p>}
        {!label.shippingType.trim()&&<p className="mb-3 text-xs text-amber-800">Faturada gönderim tipi kayıtlı değil. Baskı için bu ekrandan seçebilirsiniz.</p>}
        <p className="mb-3 text-xs text-slate-600">{freightDocument?"Firmada kalacak ve nakliye şirketinde kalacak nüshalar":"100 mm rulo genişliği × 150 mm ilerleme · 203 DPI · Tek sayfa · Siyah-beyaz"}</p>
        {!freightDocument&&!logoLoading&&!logo&&<p className="mb-3 text-xs text-amber-800">Logo yüklenemedi; etikette ÇALIŞKAN B2B yazısı kullanılacak.</p>}
        <div className="grid gap-3 sm:grid-cols-2">{(["sender","receiver"] as const).map(side=><section key={side} className="space-y-2 rounded-xl border p-3"><h3 className="font-bold">{side==="sender"?"Gönderen firma":"Alıcı firma"}</h3>{(["name","contact","address","phone"] as const).map(key=><label key={key} className="block text-xs font-semibold">{{name:"Firma adı",contact:"Yetkili kişi",address:"Adres",phone:"Telefon"}[key]}{key==="address"?<textarea className={field} rows={3} maxLength={250} value={label[side][key]||""} onChange={e=>update(side,key,e.target.value)}/>:<input className={field} maxLength={key==="name"?140:key==="phone"?45:80} value={label[side][key]||""} onChange={e=>update(side,key,e.target.value)}/>}</label>)}</section>)}</div>
        <section className="mt-3 rounded-xl border border-slate-200 bg-slate-50 p-3">
          <h3 className="mb-2 flex items-center gap-2 text-sm font-bold"><Truck size={16}/> {cargoDocument?"Kargo / nakliye bilgileri (isteğe bağlı)":"Ambar bilgileri"}</h3>
          <div className="grid gap-2 sm:grid-cols-2">
            <label className="block text-xs font-semibold">{cargoDocument?"Kargo firması (isteğe bağlı)":"Ambar adı"}<input className={field+" mt-1"} maxLength={100} placeholder="Ambar / nakliye firması" value={label.freightName||""} onChange={e=>setLabel(old=>old?{...old,freightName:e.target.value}:old)}/></label>
            <label className="block text-xs font-semibold">İletişim numarası<input type="tel" className={field+" mt-1"} maxLength={45} placeholder="Ambar telefon numarası" value={label.freightPhone||""} onChange={e=>setLabel(old=>old?{...old,freightPhone:e.target.value}:old)}/></label>
          </div>
          <p className="mt-2 text-xs text-slate-500">Bu bilgiler etiketin gönderim bölümünde yazdırılır. B2B ambar siparişlerinde kayıtlı bilgiler otomatik gelir; boş alanlar baskıya eklenmez.</p>
        </section>
        <div className="mt-3 grid gap-2 rounded-xl border p-3 sm:grid-cols-2"><label className="block text-xs font-bold">Toplam Koli Miktarı{freightDocument?" *":""}<input type="number" step={1} min={1} max={999999} className={field+" mt-1"} value={label.packageCount??""} onChange={e=>setLabel(old=>old?{...old,packageCount:e.target.value?Number(e.target.value):null}:old)}/></label>{freightDocument&&<label className="block text-xs font-bold">Sevk Tarihi{cargoDocument?" (isteğe bağlı)":""}<input type="date" className={field+" mt-1"} value={dispatchDate} onChange={e=>setDispatchDate(e.target.value)}/></label>}{freightDocument&&(["city","district"] as const).map(k=><label key={k} className="block text-xs font-bold">{k==="city"?"İl":"İlçe"}<input className={field+" mt-1"} value={label.receiverRegion?.[k]||""} onChange={e=>setLabel(old=>old?{...old,receiverRegion:{city:old.receiverRegion?.city||"",district:old.receiverRegion?.district||"",[k]:e.target.value}}:old)}/></label>)}</div>
        {!freightDocument&&<section className="mt-4 rounded-xl border bg-slate-50 p-3">
          <h3 className="mb-2 text-sm font-bold">Etiket ön izlemesi · 100 × 150 mm</h3>
          {logoLoading?<p className="text-sm text-slate-500">Logo yükleniyor...</p>:preview?.error?<p role="alert" className="text-sm text-red-700">{preview.error}</p>:preview?.src?<img src={preview.src} alt="Yazdırılacak sevkiyat etiketi" className="mx-auto block w-full max-w-[376px] border border-slate-300 bg-white" style={{imageRendering:"pixelated"}}/>:null}
        </section>}
        {!cargoDocument&&(!label.sender.address||!label.receiver.address||!label.sender.phone||!label.receiver.phone)&&<p className="mt-3 rounded-lg bg-amber-50 p-2 text-xs text-amber-900">Eksik adres veya telefon bilgilerini yazdırmadan önce tamamlayın.</p>}
        {!freightDocument&&<div className="mt-3 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700"><strong>Zebra GC420t baskı ayarları</strong><p className="mt-1">Kağıt: 100 × 150 mm, dikey. Ölçek: %100 (gerçek boyut). Etiket aralığı: Gap/Web. Ribonsuz etiketlerde Doğrudan Termal; ribonlu etiketlerde Termal Aktarım seçin. Yazıcı uyarı veriyorsa etiket/ribon ve sensör kalibrasyonunu kontrol edin.</p></div>}
        {printError&&<p role="alert" className="mt-3 text-sm text-red-700">{printError}</p>}
        {freightDocument&&<p className="mt-2 text-xs text-slate-600">{cargoDocument?"Teslim edilen gerçek koli sayısını kontrol edin.":"Teslim edilen gerçek koli sayısını ve ambar bilgilerini kontrol edin."} Belgeyi yazdırmak siparişi otomatik sevk etmez.</p>}
        <p className="mt-3 text-xs text-slate-500">Bu ekrandaki düzeltmeler yalnızca hazırlanan çıktıya yansır. {forOrder?"Koli miktarı siparişten gelir; farklı paketlediyseniz yazdırmadan önce düzeltin.":"Kalıcı koli miktarı için faturayı düzenleyin."}</p>
      </>}</div>
      <div className="flex justify-end gap-2 border-t p-3"><Dialog.Close asChild><button type="button" className="rounded-xl border px-4 py-2 text-sm">Kapat</button></Dialog.Close>{freightDocument?<><button type="button" disabled={documentBusy||!label} onClick={()=>void exportFreight(true)} className="flex items-center gap-2 rounded-xl bg-[#123d70] px-4 py-2 text-sm font-bold text-white disabled:opacity-40"><Printer size={17}/> Yazdır</button><button type="button" disabled={documentBusy||!label} onClick={()=>void exportFreight(false)} className="flex items-center gap-2 rounded-xl border px-4 py-2 text-sm font-bold disabled:opacity-40"><Download size={17}/> PDF İndir</button></>:<><button type="button" disabled={logoLoading||printBusy||!label||!barcode||!!preview?.error||!label.sender.name.trim()||!label.receiver.name.trim()} onClick={async()=>{if(!label)return;setPrintBusy(true);setPrintError("");try{await printLabel(label,logo);}catch(e){setPrintError((e as Error).message);}finally{setPrintBusy(false);}}} className="flex items-center gap-2 rounded-xl bg-[#123d70] px-4 py-2 text-sm font-bold text-white disabled:opacity-40"><Printer size={17}/>{printBusy?"Yazdırılıyor...":"Yazdır"}</button><button type="button" disabled={logoLoading||pdfBusy||!label||!barcode||!!preview?.error||!label.sender.name.trim()||!label.receiver.name.trim()} onClick={async()=>{if(!label)return;setPdfBusy(true);setPrintError("");try{await downloadLabel(label,logo);}catch(e){setPrintError((e as Error).message);}finally{setPdfBusy(false);}}} className="flex items-center gap-2 rounded-xl border px-4 py-2 text-sm font-bold disabled:opacity-40"><Download size={17}/>{pdfBusy?"Hazırlanıyor...":"Tek Sayfa PDF"}</button></>}</div>
    </Dialog.Content>
  </Dialog.Portal></Dialog.Root>;
}
