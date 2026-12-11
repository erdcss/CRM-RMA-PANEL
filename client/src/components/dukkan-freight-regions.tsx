import {useId,useState} from "react";
import {AnimatePresence,motion,useReducedMotion} from "framer-motion";
import {Check,ChevronDown,MapPin,Search,X} from "lucide-react";
import {TURKEY_PROVINCES} from "@shared/turkey-freight-regions";
import {regionSearch,parseLegacyFreightAreas,type FreightArea} from "@shared/freight-areas";
type Option={id:number;name:string};
function RegionDrawer({label,placeholder,options,selected,onChange,disabled=false,emptyHint}:{label:string;placeholder:string;options:Option[];selected:number[];onChange:(ids:number[])=>void;disabled?:boolean;emptyHint?:string}){
 const [open,setOpen]=useState(false),[search,setSearch]=useState("");
 const reduced=useReducedMotion(),panelId=useId();
 const visible=options.filter(o=>regionSearch(o.name).includes(regionSearch(search.trim())));
 const toggle=(id:number)=>onChange(selected.includes(id)?selected.filter(x=>x!==id):[...selected,id]);
 return <div className="min-w-0">
 <span className="mb-1.5 block text-xs font-bold text-[#174777]">{label}</span>
 <div className={"rounded-xl border bg-white transition "+(open?"border-sky-400 ring-2 ring-sky-100":"border-[#dbe5f1]")}>
 <div className="flex items-start gap-1 p-2"><div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
 {selected.map(id=>{const option=options.find(o=>o.id===id);return option?<span key={id} className="inline-flex max-w-full items-center gap-1 rounded-lg border border-[#c6e0fa] bg-[#eaf4ff] px-2 py-1 text-xs font-semibold text-[#124b85]"><span className="break-words">{option.name}</span><button type="button" disabled={disabled} aria-label={option.name+" seçimini kaldır"} onClick={()=>toggle(id)} className="shrink-0 rounded p-0.5 hover:bg-blue-200 focus-visible:outline focus-visible:outline-sky-500"><X size={12}/></button></span>:null;})}
 {!selected.length&&<button type="button" disabled={disabled} className="min-h-7 flex-1 px-1 text-left text-sm text-slate-400" onClick={()=>{setOpen(v=>!v);setSearch("");}}>{placeholder}</button>}
 {selected.length>0&&<button type="button" disabled={disabled} onClick={()=>{setOpen(v=>!v);setSearch("");}} className="min-h-7 px-1 text-xs font-semibold text-[#174777] hover:underline">+ Seç</button>}
 </div><button type="button" disabled={disabled} aria-label={label+" seçim çekmecesi"} aria-expanded={open} aria-controls={panelId} onClick={()=>{setOpen(v=>!v);setSearch("");}} className="rounded-lg p-2 text-[#174777] hover:bg-sky-50"><ChevronDown size={16} className={"transition-transform duration-200 "+(open?"rotate-180":"")}/></button></div>
 <AnimatePresence initial={false}>{open&&<motion.div id={panelId} initial={{height:0,opacity:0}} animate={{height:"auto",opacity:1}} exit={{height:0,opacity:0}} transition={{duration:reduced?0:0.22,ease:"easeInOut"}} className="overflow-hidden">
 <div className="border-t border-[#e4edf7] p-2"><div className="flex items-center gap-2 rounded-lg border bg-[#f7faff] px-2"><Search size={16} className="shrink-0 text-slate-400"/><input aria-label={label+" ara"} placeholder="Ara..." value={search} disabled={disabled} onChange={e=>setSearch(e.target.value)} onKeyDown={e=>{if(e.key==="Enter")e.preventDefault();if(e.key==="Escape"){e.preventDefault();setOpen(false);}}} className="min-w-0 flex-1 bg-transparent py-2 text-sm outline-none"/></div>
 <div className="flex flex-wrap items-center justify-between gap-2 py-2 text-xs"><span className="text-slate-500">{visible.length} sonuç · {selected.length} seçili</span><div className="flex gap-2"><button type="button" disabled={disabled||!visible.length} onClick={()=>onChange([...new Set([...selected,...visible.map(o=>o.id)])])} className="font-semibold text-[#174777] hover:underline disabled:opacity-40">{search.trim()?"Sonuçları seç":"Tümünü seç"}</button><button type="button" disabled={disabled||!selected.length} onClick={()=>onChange([])} className="text-slate-500 hover:underline disabled:opacity-40">Temizle</button></div></div>
 <div className="grid max-h-56 grid-cols-1 gap-1 overflow-y-auto overscroll-contain sm:grid-cols-2" role="group" aria-label={label}>{visible.map(o=><button type="button" key={o.id} aria-pressed={selected.includes(o.id)} disabled={disabled} onClick={()=>toggle(o.id)} className={"flex items-center gap-2 rounded-lg border px-2 py-2 text-left text-xs font-medium transition "+(selected.includes(o.id)?"border-sky-300 bg-sky-50 text-[#124b85]":"border-transparent text-slate-600 hover:bg-slate-50")}><span className={"flex h-4 w-4 shrink-0 items-center justify-center rounded border "+(selected.includes(o.id)?"border-[#124b85] bg-[#124b85] text-white":"border-slate-300")}>{selected.includes(o.id)&&<Check size={12}/>}</span>{o.name}</button>)}{!visible.length&&<p className="p-3 text-xs text-slate-500">Sonuç bulunamadı.</p>}</div>
 <div className="mt-2 flex justify-end"><button type="button" onClick={()=>setOpen(false)} className="rounded-lg bg-[#123d70] px-3 py-1.5 text-xs font-bold text-white">Tamam</button></div>
 </div></motion.div>}</AnimatePresence>
 </div>{emptyHint&&!selected.length&&<p className="mt-1 text-xs text-slate-500">{emptyHint}</p>}</div>;
}
export function DukkanFreightRegions({value,legacy,onChange,disabled}:{value:FreightArea[]|undefined;legacy:string;onChange:(areas:FreightArea[])=>void;disabled?:boolean}){
 const areas=value??parseLegacyFreightAreas(legacy);
 const update=(ids:number[])=>onChange(ids.map(provinceId=>areas.find(a=>a.provinceId===provinceId)??{provinceId,districtIds:[]}));
 const legacyNotice=value===undefined&&legacy.trim()&&legacy.split(/[,;\n]+/).filter(s=>s.trim()).some(s=>!TURKEY_PROVINCES.some(p=>regionSearch(p.name)===regionSearch(s.trim())));
 return <section className="space-y-3 rounded-2xl border border-[#dbe8f6] bg-[#f5f9ff] p-3 sm:p-4"><div className="flex items-center gap-2"><MapPin size={18} className="text-[#124b85]"/><h3 className="text-sm font-bold text-[#123d70]">Hizmet bölgeleri</h3></div>
 {legacyNotice&&<div className="rounded-lg border border-amber-200 bg-amber-50 p-2 text-xs text-amber-900">Eski bölge kaydı: {legacy}. İl veya ilçe seçimini değiştirirseniz eski metin yeni seçimlerle değiştirilir. Diğer alanları kaydederken eski kayıt korunur.</div>}
 <RegionDrawer label="Çalıştığı iller" placeholder="Türkiye illerinden seçin..." options={TURKEY_PROVINCES} selected={areas.map(a=>a.provinceId)} onChange={update} disabled={disabled}/>
 <AnimatePresence initial={false}>{areas.map(a=>{const p=TURKEY_PROVINCES.find(p=>p.id===a.provinceId);return p?<motion.div key={a.provinceId} initial={{height:0,opacity:0}} animate={{height:"auto",opacity:1}} exit={{height:0,opacity:0}} className="overflow-hidden"><div className="rounded-xl border border-[#dbe8f6] bg-white/70 p-3"><RegionDrawer label={p.name+" · Çalıştığı ilçeler"} placeholder="İlçe seçin..." options={p.districts} selected={a.districtIds} onChange={districtIds=>onChange(areas.map(item=>item.provinceId===a.provinceId?{...item,districtIds}:item))} disabled={disabled} emptyHint="İlçe seçilmezse il geneli olarak kaydedilir."/></div></motion.div>:null;})}</AnimatePresence>
 <p className="text-xs text-slate-500">Birden fazla il ve ilçe seçebilirsiniz. İl kaldırıldığında bağlı ilçeleri de kaldırılır.</p></section>;
}
