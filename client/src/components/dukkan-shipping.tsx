import {useEffect,useMemo,useState} from "react";
import * as Dialog from "@radix-ui/react-dialog";
import {useBranding} from "@/hooks/use-branding";
import {Barcode,Printer,Truck,X,Download} from "lucide-react";

const standard=["Kargo","Ambar","Nakliye"];
const ADD="__custom__";
const field="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm text-[#142b4e] outline-none focus:border-sky-400 focus:ring-2 focus:ring-sky-100";
export function DukkanShippingType({base,value,onChange,disabled,packageCount,onPackageCountChange}:{base:string;value:string;onChange:(s:string)=>void;disabled?:boolean;packageCount?:string;onPackageCountChange?:(s:string)=>void}){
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
    {value&&onPackageCountChange&&<label className="mt-3 block max-w-xs text-xs font-bold">Toplam Koli Miktarı<input type="number" min={1} max={999999} step={1} inputMode="numeric" placeholder="Koli adedi" className={field+" mt-1"} value={packageCount||""} onChange={e=>onPackageCountChange(e.target.value)} disabled={disabled}/></label>}
    <p className="mt-2 text-xs text-slate-500">Gönderim tipi ve koli miktarı faturaya kaydedilir. Barkod etiketi kayıtlı fatura numarasıyla hazırlanır.</p>
  </div>;
}
type Contact={name:string;address:string;phone:string;contact:string};
export type ShippingLabelData={invoiceNo:string;shippingType:string;packageCount?:number|null;storeName?:string;companyEmail?:string;receiverRegion?:{city:string;district:string};freightName?:string;freightPhone?:string;sender:Contact;receiver:Contact};
type Label=ShippingLabelData;
// Code 39 numeric subset: narrow/wide widths, alternating black/white.
const patterns:Record<string,string>={"0":"nnnwwnwnn","1":"wnnwnnnnw","2":"nnwwnnnnw","3":"wnwwnnnnn","4":"nnnwwnnnw","5":"wnnwwnnnn","6":"nnwwwnnnn","7":"nnnwnnwnw","8":"wnnwnnwnn","9":"nnwwnnwnn","*":"nwnnwnwnn"};
export function shippingBarcode(value:string){
  if(!/^\d{1,18}$/.test(value))throw Error("Barkod için sayısal fatura numarası gerekli.");
  let x=10;const bars:{x:number;w:number}[]=[];
  for(const ch of "*"+value+"*"){patterns[ch].split("").forEach((width,i)=>{const w=width==="w"?3:1;if(i%2===0)bars.push({x,w});x+=w;});x++;}
  return {width:x+10,bars};
}
const PAPER_WIDTH=100, PAPER_HEIGHT=150;
type ThermalLogo={canvas:HTMLCanvasElement;preview:string};
/** Use the published B2B brand asset, not a second or hard-coded logo.
 * Prepare it in printer dots and monochrome so coloured marks stay visible.
 */
async function loadThermalLogo(sources:string[],signal:AbortSignal):Promise<ThermalLogo|null>{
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
        const sw=x1-x0+1,sh=y1-y0+1,scale=Math.min(510/sw,53/sh);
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
  if(label.packageCount!=null&&(!Number.isInteger(label.packageCount)||label.packageCount<1||label.packageCount>999999))throw Error("Geçerli toplam koli miktarı girin.");
  // GC420t: 8 dots/mm (203 dpi). The 94 x 141 mm printable inset
  // is exactly 752 x 1128 dots, avoiding a 305-to-203 dpi resample.
  const canvas=document.createElement("canvas");canvas.width=1128;canvas.height=752;
  const ctx=canvas.getContext("2d");if(!ctx)throw Error("Etiket çizimi açılamadı.");
  ctx.fillStyle="#fff";ctx.fillRect(0,0,canvas.width,canvas.height);ctx.fillStyle="#000";
  ctx.scale(canvas.width/1800,canvas.height/1200);
  const text=(v:string,x:number,y:number,size:number,bold=false,maxWidth?:number)=>{
    ctx.font=(bold?"700 ":"400 ")+size+"px Arial, sans-serif";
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
  // Header is separate from the freight contact on the right.
  if(logo){
    ctx.save();ctx.setTransform(1,0,0,1,0,0);
    ctx.drawImage(logo.canvas,30,5);
    ctx.restore();
    text("SEVKİYAT ETİKETİ",48,124,32,true,850);
  }else{
    text("ÇALIŞKAN B2B",48,60,44,true,850);
    text("SEVKİYAT ETİKETİ",48,118,32,true,850);
  }
  ctx.textAlign="right";
  const freightName=label.freightName?.trim()||"",freightPhone=label.freightPhone?.trim()||"";
  if(freightName||freightPhone){
    text("Gönderim: "+label.shippingType,1752,39,32,true,780);
    if(freightName)text("Ambar: "+freightName,1752,81,35,true,780);
    if(freightPhone)text("Tel: "+freightPhone,1752,119,32,true,780);
  }else text("Gönderim: "+label.shippingType,1752,94,34,true,780);
  ctx.textAlign="left";
  ctx.strokeStyle="#000";ctx.lineWidth=5;
  const card=(title:string,person:Contact,x:number)=>{
    const y=138,w=840,h=660,pad=32,limit=w-2*pad;
    ctx.strokeRect(x,y,w,h);
    text(title,x+pad,y+60,32,true);
    const fields=[{value:person.name,bold:true},{value:person.contact,bold:true},{value:person.address,bold:true},{value:person.phone?"Tel: "+person.phone:"",bold:true}].filter(v=>v.value);
    let plan:{lines:string[];size:number;bold:boolean}[]=[];
    for(let base=42;base>=26;base--){
      plan=fields.map(f=>{const size=f.bold?base+5:base;ctx.font=(f.bold?"700 ":"400 ")+size+"px Arial, sans-serif";return {lines:wrap(f.value,limit),size,bold:f.bold};});
      const height=plan.reduce((sum,f)=>sum+f.lines.length*Math.ceil(f.size*1.25)+12,0);
      if(height<=h-110)break;
      if(base===26)throw Error("Firma bilgileri etikete sığmıyor. Adres veya firma adını kısaltın.");
    }
    let yy=y+105;
    for(const f of plan){for(const line of f.lines){text(line,x+pad,yy+f.size,f.size,f.bold);yy+=Math.ceil(f.size*1.25);}yy+=12;}
  };
  card("GÖNDEREN FİRMA",label.sender,48);card("ALICI FİRMA",label.receiver,912);
  const barcode=shippingBarcode(label.invoiceNo);
  // Barcode modules are integer printer dots, not scaled canvas coordinates.
  ctx.save();ctx.setTransform(1,0,0,1,0,0);
  const module=Math.floor((canvas.width-72)/barcode.width),left=Math.floor((canvas.width-barcode.width*module)/2);
  if(module<2)throw Error("Barkod etikete sığmıyor.");
  for(const bar of barcode.bars)ctx.fillRect(left+bar.x*module,530,bar.w*module,132);
  ctx.restore();
  ctx.textAlign="center";text(label.invoiceNo,900,1100,44,true);
  if(label.packageCount)text("TOPLAM KOLİ: "+label.packageCount,900,1168,45,true);
  // Threshold anti-aliased artwork before printing: no gray pixels to dither.
  const data=ctx.getImageData(0,0,canvas.width,canvas.height);
  for(let i=0;i<data.data.length;i+=4){const black=data.data[i]<190?0:255;data.data[i]=data.data[i+1]=data.data[i+2]=black;data.data[i+3]=255;}
  ctx.putImageData(data,0,0);
  const rotated=document.createElement("canvas");rotated.width=752;rotated.height=1128;
  const out=rotated.getContext("2d");if(!out)throw Error("Etiket döndürülemedi.");
  out.imageSmoothingEnabled=false;
  out.translate(rotated.width,0);out.rotate(Math.PI/2);out.drawImage(canvas,0,0);
  return rotated;
}
async function downloadLabel(label:Label,logo:ThermalLogo|null){
  const canvas=labelCanvas(label,logo),width=PAPER_WIDTH,height=PAPER_HEIGHT;
  const {jsPDF}=await import("jspdf");
  const pdf=new jsPDF({orientation:"portrait",unit:"mm",format:[width,height],compress:true});
  pdf.addImage(canvas.toDataURL("image/png"),"PNG",3,4.5,94,141);
  if(pdf.getNumberOfPages()!==1)throw Error("Etiket tek sayfa oluşturulamadı.");
  pdf.save("Sevkiyat-"+label.invoiceNo+"-150x100.pdf");
}
type DesktopLabelBridge={printShippingLabel:(png:string)=>Promise<{ok:boolean;error?:string}>};
async function printLabel(label:Label,logo:ThermalLogo|null){
  const canvas=labelCanvas(label,logo),png=canvas.toDataURL("image/png");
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
    return;
  }
  // Browser fallback: a single fixed-position image, no in-flow content
  // that can create a second page. Leave a 3 mm / 4.5 mm safety inset.
  const frame=document.createElement("iframe");
  frame.style.cssText="position:fixed;left:-10000px;top:0;width:100mm;height:150mm;border:0";
  frame.setAttribute("title","Sevkiyat etiketi");
  const html='<!doctype html><html lang="tr"><head><meta charset="utf-8"><title>Sevkiyat etiketi</title><style>@page{size:100mm 150mm;margin:0}html,body{margin:0!important;padding:0!important;width:100%;height:100%;overflow:hidden!important;background:#fff}img{display:block;position:fixed;left:3mm;top:4.5mm;width:94mm;height:141mm;object-fit:contain;image-rendering:pixelated;break-inside:avoid;page-break-inside:avoid}</style></head><body><img alt="Sevkiyat etiketi" src="'+png+'"></body></html>';
  await new Promise<void>((resolve,reject)=>{
    frame.onload=async()=>{try{
      const w=frame.contentWindow;if(!w)throw Error("Yazdırma açılamadı");
      const img=frame.contentDocument?.querySelector("img");if(!img)throw Error("Etiket görseli yüklenemedi");await img.decode();
      w.addEventListener("afterprint",()=>frame.remove(),{once:true});
      w.focus();w.print();resolve();
    }catch(e){frame.remove();reject(e);}};
    frame.srcdoc=html;document.body.appendChild(frame);
  });
}
export function DukkanShippingLabelDialog({base,invoiceId,onClose,mode="label"}:{base:string;invoiceId:string;onClose:()=>void;mode?:"label"|"freight"}){
  const [label,setLabel]=useState<Label|null>(null),[error,setError]=useState("");
  const freightDocument=mode==="freight";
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
  useEffect(()=>{let active=true;setLabel(null);setError("");fetch(base+"/invoices/"+encodeURIComponent(invoiceId)+"/shipping-label",{credentials:"include",cache:"no-store"}).then(async r=>{const data=await r.json();if(!r.ok)throw Error(data.error||"Etiket yüklenemedi.");if(active)setLabel(data);}).catch(e=>{if(active)setError(e.message);});return()=>{active=false;};},[base,invoiceId]);
  const exportFreight=async(print:boolean)=>{
    if(!label||documentBusy)return;
    if(!label.packageCount||!Number.isInteger(label.packageCount)||label.packageCount>999999||label.packageCount<1||!label.receiver.address.trim()||!label.freightName?.trim()||!dispatchDate){setPrintError("Ambar adı, sevk adresi, sevk tarihi ve toplam koli miktarını tamamlayın.");return;}
    const win=print?window.open("","_blank"):null;setDocumentBusy(true);setPrintError("");
    try{const m=await import("@/lib/dukkan-freight-receipt");await m.exportFreightReceipt(label,dispatchDate,print,win);}catch(e){win?.close();setPrintError((e as Error).message);}finally{setDocumentBusy(false);}
  };
  const barcode=useMemo(()=>{try{return label?shippingBarcode(label.invoiceNo):null;}catch{return null;}},[label?.invoiceNo]);
  const update=(side:"sender"|"receiver",key:keyof Contact,value:string)=>setLabel(old=>old?{...old,[side]:{...old[side],[key]:value}}:old);
  return <Dialog.Root open onOpenChange={v=>{if(!v)onClose();}}><Dialog.Portal>
    <Dialog.Overlay className="fixed inset-0 z-[110] bg-slate-950/55"/>
    <Dialog.Content className="fixed left-1/2 top-1/2 z-[111] flex max-h-[92dvh] w-[calc(100%_-_1.5rem)] max-w-[720px] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-2xl border bg-white text-[#142b4e] shadow-2xl">
      <div className="flex items-center justify-between gap-2 bg-[#122a51] p-4 text-white"><div><Dialog.Title className="flex items-center gap-2 text-lg font-black"><Barcode size={22}/> {freightDocument?"Ambar Gönderim Belgesi":"Barkod Etiketi"}</Dialog.Title><Dialog.Description className="text-xs text-slate-200">{freightDocument?"Tek sayfa · İki nüsha · Ambar fişi":"150 × 100 mm · Yatay gönderim etiketi"}</Dialog.Description></div><Dialog.Close asChild><button type="button" aria-label="Kapat"><X size={22}/></button></Dialog.Close></div>
      <div className="min-h-0 flex-1 overflow-y-auto p-4">{error?<p role="alert" className="text-red-700">{error}</p>:!label?<p>Etiket hazırlanıyor...</p>:<>
        <p className="mb-3 text-sm font-bold">{label.shippingType} · Fatura {label.invoiceNo}</p>
        <p className="mb-3 text-xs text-slate-600">{freightDocument?"Firmada kalacak ve nakliye şirketinde kalacak nüshalar":"100 mm rulo genişliği × 150 mm ilerleme · 203 DPI · Tek sayfa · Siyah-beyaz"}</p>
        {!freightDocument&&<div className="mb-3 flex items-start justify-between gap-3 rounded-xl border bg-white p-3" aria-label="Etiket üst alanı ön izlemesi">
          <div className="min-w-0 flex-1 text-black">
            {logoLoading?<p className="text-xs text-slate-500">Logo yükleniyor...</p>:logo?<img src={logo.preview} alt="Çalışkan B2B" className="h-10 max-w-full object-contain object-left"/>:<strong className="text-sm">ÇALIŞKAN B2B</strong>}
            <p className="mt-1 text-xs font-bold">SEVKİYAT ETİKETİ</p>
          </div>
          <div className="min-w-0 max-w-[48%] break-words text-right text-xs font-bold text-black">
            <p>Gönderim: {label.shippingType}</p>
            {label.freightName?.trim()&&<p>Ambar: {label.freightName}</p>}
            {label.freightPhone?.trim()&&<p>Tel: {label.freightPhone}</p>}
          </div>
        </div>}
        {!freightDocument&&!logoLoading&&!logo&&<p className="mb-3 text-xs text-amber-800">Logo yüklenemedi; etikette ÇALIŞKAN B2B yazısı kullanılacak.</p>}
        <div className="grid gap-3 sm:grid-cols-2">{(["sender","receiver"] as const).map(side=><section key={side} className="space-y-2 rounded-xl border p-3"><h3 className="font-bold">{side==="sender"?"Gönderen firma":"Alıcı firma"}</h3>{(["name","contact","address","phone"] as const).map(key=><label key={key} className="block text-xs font-semibold">{{name:"Firma adı",contact:"Yetkili kişi",address:"Adres",phone:"Telefon"}[key]}{key==="address"?<textarea className={field} rows={3} maxLength={250} value={label[side][key]||""} onChange={e=>update(side,key,e.target.value)}/>:<input className={field} maxLength={key==="name"?140:key==="phone"?45:80} value={label[side][key]||""} onChange={e=>update(side,key,e.target.value)}/>}</label>)}</section>)}</div>
        <section className="mt-3 rounded-xl border border-slate-200 bg-slate-50 p-3">
          <h3 className="mb-2 flex items-center gap-2 text-sm font-bold"><Truck size={16}/> Ambar bilgileri</h3>
          <div className="grid gap-2 sm:grid-cols-2">
            <label className="block text-xs font-semibold">Ambar adı<input className={field+" mt-1"} maxLength={100} placeholder="Ambar / nakliye firması" value={label.freightName||""} onChange={e=>setLabel(old=>old?{...old,freightName:e.target.value}:old)}/></label>
            <label className="block text-xs font-semibold">İletişim numarası<input type="tel" className={field+" mt-1"} maxLength={45} placeholder="Ambar telefon numarası" value={label.freightPhone||""} onChange={e=>setLabel(old=>old?{...old,freightPhone:e.target.value}:old)}/></label>
          </div>
          <p className="mt-2 text-xs text-slate-500">Bu bilgiler etiketin sağ üst köşesinde yazdırılır. B2B ambar siparişlerinde kayıtlı bilgiler otomatik gelir; boş alanlar baskıya eklenmez.</p>
        </section>
        <div className="mt-3 grid gap-2 rounded-xl border p-3 sm:grid-cols-2"><label className="block text-xs font-bold">Toplam Koli Miktarı<input type="number" step={1} min={1} max={999999} className={field+" mt-1"} value={label.packageCount??""} onChange={e=>setLabel(old=>old?{...old,packageCount:e.target.value?Number(e.target.value):null}:old)}/></label>{freightDocument&&<label className="block text-xs font-bold">Sevk Tarihi<input type="date" className={field+" mt-1"} value={dispatchDate} onChange={e=>setDispatchDate(e.target.value)}/></label>}{freightDocument&&(["city","district"] as const).map(k=><label key={k} className="block text-xs font-bold">{k==="city"?"İl":"İlçe"}<input className={field+" mt-1"} value={label.receiverRegion?.[k]||""} onChange={e=>setLabel(old=>old?{...old,receiverRegion:{city:old.receiverRegion?.city||"",district:old.receiverRegion?.district||"",[k]:e.target.value}}:old)}/></label>)}</div>
        {!freightDocument&&barcode&&<div className="mt-4 rounded-xl border bg-white p-3 text-center"><svg viewBox={"0 0 "+barcode.width+" 70"} className="mx-auto h-20 w-full max-w-[350px]" preserveAspectRatio="none" aria-label="Fatura barkodu">{barcode.bars.map(b=><rect key={b.x} x={b.x} y={0} width={b.w} height={70} fill="#000"/>)}</svg><p className="font-mono text-sm">{label.invoiceNo}</p>{label.packageCount!=null&&<p className="mt-1 text-sm font-black text-black">TOPLAM KOLİ: {label.packageCount}</p>}</div>}
        {(!label.sender.address||!label.receiver.address||!label.sender.phone||!label.receiver.phone)&&<p className="mt-3 rounded-lg bg-amber-50 p-2 text-xs text-amber-900">Eksik adres veya telefon bilgilerini yazdırmadan önce tamamlayın.</p>}
        {!freightDocument&&<div className="mt-3 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700"><strong>Zebra GC420t baskı ayarları</strong><p className="mt-1">Kağıt: 100 × 150 mm, dikey. Ölçek: %100 (gerçek boyut). Etiket aralığı: Gap/Web. Ribonsuz etiketlerde Doğrudan Termal; ribonlu etiketlerde Termal Aktarım seçin. Yazıcı uyarı veriyorsa etiket/ribon ve sensör kalibrasyonunu kontrol edin.</p></div>}
        {printError&&<p role="alert" className="mt-3 text-sm text-red-700">{printError}</p>}
        {freightDocument&&<p className="mt-2 text-xs text-slate-600">Teslim edilen gerçek koli sayısını ve ambar bilgilerini kontrol edin. Belgeyi yazdırmak siparişi otomatik sevk etmez.</p>}
        <p className="mt-3 text-xs text-slate-500">Bu ekrandaki düzeltmeler yalnızca hazırlanan çıktıya yansır. Kalıcı koli miktarı için faturayı düzenleyin.</p>
      </>}</div>
      <div className="flex justify-end gap-2 border-t p-3"><Dialog.Close asChild><button type="button" className="rounded-xl border px-4 py-2 text-sm">Kapat</button></Dialog.Close>{freightDocument?<><button type="button" disabled={documentBusy||!label} onClick={()=>void exportFreight(true)} className="flex items-center gap-2 rounded-xl bg-[#123d70] px-4 py-2 text-sm font-bold text-white disabled:opacity-40"><Printer size={17}/> Yazdır</button><button type="button" disabled={documentBusy||!label} onClick={()=>void exportFreight(false)} className="flex items-center gap-2 rounded-xl border px-4 py-2 text-sm font-bold disabled:opacity-40"><Download size={17}/> PDF İndir</button></>:<><button type="button" disabled={logoLoading||printBusy||!label||!barcode||!label.sender.name.trim()||!label.receiver.name.trim()} onClick={async()=>{if(!label)return;setPrintBusy(true);setPrintError("");try{await printLabel(label,logo);}catch(e){setPrintError((e as Error).message);}finally{setPrintBusy(false);}}} className="flex items-center gap-2 rounded-xl bg-[#123d70] px-4 py-2 text-sm font-bold text-white disabled:opacity-40"><Printer size={17}/>{printBusy?"Yazdırılıyor...":"Yazdır"}</button><button type="button" disabled={logoLoading||pdfBusy||!label||!barcode||!label.sender.name.trim()||!label.receiver.name.trim()} onClick={async()=>{if(!label)return;setPdfBusy(true);setPrintError("");try{await downloadLabel(label,logo);}catch(e){setPrintError((e as Error).message);}finally{setPdfBusy(false);}}} className="flex items-center gap-2 rounded-xl border px-4 py-2 text-sm font-bold disabled:opacity-40"><Download size={17}/>{pdfBusy?"Hazırlanıyor...":"Tek Sayfa PDF"}</button></>}</div>
    </Dialog.Content>
  </Dialog.Portal></Dialog.Root>;
}
