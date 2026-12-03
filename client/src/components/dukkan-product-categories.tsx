import {DukkanWebCategorySettings} from "./dukkan-web-category-settings";
import {FolderOpen, Search, ChevronRight, Package} from "lucide-react";
import {useMemo,useState} from "react";
import {normalizeProductSearch} from "@/lib/dukkan-product-toolbar";
type Row={category?:string|null;archived_at?:string|null;deleted_at?:string|null;stock?:string|number|null;publish_b2b?:boolean|null};
export const categoryKey=(value:unknown)=>String(value??"").normalize("NFKC").trim().replace(/\s+/g," ").toLocaleLowerCase("tr-TR");
export function groupDukkanCategories(rows:Row[]){
 const groups=new Map<string,{key:string;name:string;count:number;available:number;published:number}>();
 for(const row of rows){
   if(row.archived_at||row.deleted_at)continue;
   const key=categoryKey(row.category),name=String(row.category??"").trim().replace(/\s+/g," ")||"Kategorisiz";
   const group=groups.get(key)||{key,name,count:0,available:0,published:0};
   group.count++;if(Number(row.stock)>0)group.available++;if(row.publish_b2b)group.published++;
   groups.set(key,group);
 }
 return [...groups.values()].sort((a,b)=>a.key===""?1:b.key===""?-1:a.name.localeCompare(b.name,"tr-TR",{numeric:true,sensitivity:"base"}));
}
export function DukkanProductCategories({rows,onSelect,onAll,loading,canPublishWeb}:{rows:Row[];onSelect:(key:string,name:string)=>void;onAll:()=>void;loading:boolean;canPublishWeb?:boolean}){
 const [search,setSearch]=useState("");
 const groups=useMemo(()=>groupDukkanCategories(rows),[rows]);
 const filtered=groups.filter(g=>normalizeProductSearch(g.name).includes(normalizeProductSearch(search)));
 return <section className="rounded-[24px] border border-[#e6edf6] bg-white p-5 shadow-sm sm:p-6" aria-label="Ürün kategorileri">
  <div className="flex flex-wrap items-start justify-between gap-3"><div><p className="text-[10px] font-extrabold uppercase tracking-widest text-[#277ab5]">ÜRÜN YÖNETİMİ</p><h2 className="mt-1 text-xl font-black text-[#122b4f]">Kategoriler</h2><p className="mt-1 text-xs text-slate-500">Aktif ürünlerin kayıtlı kategorileri · {groups.filter(g=>g.key!=="").length} kategori · {groups.reduce((n,g)=>n+g.count,0).toLocaleString("tr-TR")} ürün</p></div><button type="button" onClick={onAll} className="flex items-center gap-2 rounded-xl border border-sky-200 bg-sky-50 px-4 py-2.5 text-xs font-bold text-[#174777]"><Package size={16}/> Tüm Ürünler</button></div>
  {canPublishWeb&&!loading&&<DukkanWebCategorySettings groups={groups}/>}
  <label className="relative my-5 block"><Search size={18} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"/><input type="search" aria-label="Kategori ara" placeholder="Kategori ara..." value={search} onChange={e=>setSearch(e.target.value)} className="w-full rounded-xl border border-[#dbe5f0] py-3 pl-10 pr-3 text-sm outline-none focus:border-sky-400"/></label>
  {loading?<p className="py-8 text-center text-sm text-slate-500">Kategoriler yükleniyor...</p>:filtered.length?<div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{filtered.map(g=><button key={g.key} type="button" onClick={()=>onSelect(g.key,g.name)} className="group flex min-w-0 items-start gap-3 rounded-2xl border border-[#dce7f4] bg-[#f8fbff] p-4 text-left transition hover:border-sky-400 hover:bg-white hover:shadow-md"><span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-[#e6f1ff] text-[#18578f]"><FolderOpen size={22}/></span><span className="min-w-0 flex-1"><strong className="block break-words text-sm text-[#122b4f]">{g.name}</strong><span className="mt-1 block text-xs text-slate-500">{g.count.toLocaleString("tr-TR")} ürün</span><span className="mt-3 block text-[11px] text-[#27634c]">{g.available} stokta · {g.published} B2B yayında</span></span><ChevronRight size={16} className="mt-2 shrink-0 text-slate-400 group-hover:text-sky-600"/></button>)}</div>:<p className="rounded-xl bg-slate-50 p-8 text-center text-sm text-slate-500">Kategori bulunamadı.</p>}
 </section>;
}
