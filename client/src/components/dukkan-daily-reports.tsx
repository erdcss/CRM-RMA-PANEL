import {useEffect,useState} from "react";
import {CalendarDays,ChevronLeft,ChevronRight,RefreshCw} from "lucide-react";
type Entry={id:string;party_name:string;debit:number|string;credit:number|string;description:string;local_time:string};
type Daily={date:string;total:number;debit:number|string;credit:number|string;net:number|string;entries:Entry[];page:number;pageSize:number};
const today=()=>new Intl.DateTimeFormat("sv-SE",{timeZone:"Europe/Istanbul",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
const step=(day:string,n:number)=>{const d=new Date(day+"T12:00:00Z");d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10);};
const money=(n:number|string)=>Number(n).toLocaleString("tr-TR",{style:"currency",currency:"TRY"});
const label=(d:string)=>new Date(d+"T12:00:00Z").toLocaleDateString("tr-TR",{timeZone:"Europe/Istanbul",weekday:"long",day:"numeric",month:"long",year:"numeric"});
const button="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-[#235780] hover:bg-slate-50 disabled:opacity-40";
const desc=(s:string)=>s.replace(/^sale_return(?=\s|$)/,"Satış İadesi").replace(/^purchase_return(?=\s|$)/,"Alış İadesi").replace(/^sale(?=\s|$)/,"Satış").replace(/^purchase(?=\s|$)/,"Alış");
export function DukkanDailyReports({base,storeName,refresh}:{base:string;storeName:string;refresh:number}){
 // null means follow today's Istanbul date automatically, even after midnight.
 const [selected,setSelected]=useState<string|null>(null);
 const [currentDay,setCurrentDay]=useState(today);
 const [page,setPage]=useState(1),[reload,setReload]=useState(0);
 const [data,setData]=useState<Daily|null>(null),[loading,setLoading]=useState(true),[error,setError]=useState("");
 const date=selected||currentDay;
 const select=(v:string|null)=>{setSelected(v);setPage(1);setError("");};
 useEffect(()=>{const timer=window.setInterval(()=>{const day=today();setCurrentDay(old=>old===day?old:day);setReload(v=>v+1);},30000);return()=>window.clearInterval(timer);},[]);
 useEffect(()=>{if(selected===null)setPage(1);},[currentDay,selected]);
 useEffect(()=>{
  const ctl=new AbortController();setLoading(true);setError("");
  fetch(base+"/report/daily-cari?date="+encodeURIComponent(date)+"&page="+page,{credentials:"include",cache:"no-store",signal:ctl.signal}).then(async r=>{const j=await r.json();if(!r.ok)throw Error(j.error||"Günlük rapor alınamadı.");return j as Daily;}).then(j=>{
   if(ctl.signal.aborted)return;
   if(page>Math.max(1,Math.ceil(j.total/j.pageSize))){setPage(Math.max(1,Math.ceil(j.total/j.pageSize)));return;}
   setData(j);
  }).catch(e=>{if(!ctl.signal.aborted)setError(e.message);}).finally(()=>{if(!ctl.signal.aborted)setLoading(false);});
  return()=>ctl.abort();
 },[base,date,page,refresh,reload]);
 const shown=data?.date===date&&data.page===page?data:null;
 const last=Math.max(1,Math.ceil((shown?.total||0)/(shown?.pageSize||100)));
 return <section className="mb-5 rounded-[22px] border border-[#e2eaf5] bg-white p-4 shadow-sm sm:p-5" aria-label="Günlük cari hareket raporu">
  <div className="mb-4 flex flex-wrap items-center justify-between gap-3"><div><p className="text-[10px] font-bold uppercase tracking-wider text-sky-700">Yönetim Modülü</p><h2 className="mt-1 flex items-center gap-2 text-lg font-black text-[#142b4e]"><CalendarDays size={20}/> Günlük Raporlar</h2><p className="mt-1 text-xs text-slate-500">{storeName} · {label(date)} · {shown?shown.total+" kayıt":"—"}</p></div>
  <div className="flex flex-wrap items-center gap-2">
   <button type="button" className={button} onClick={()=>select(step(date,-1))} aria-label="Önceki gün"><ChevronLeft size={17}/></button>
   <input type="date" aria-label="Rapor tarihi" max={currentDay} value={date} onChange={e=>{if(e.target.value&&e.target.value<=currentDay)select(e.target.value===currentDay?null:e.target.value);}} className="rounded-xl border border-slate-200 px-3 py-2 text-sm font-semibold text-[#142b4e]"/>
   <button type="button" className={button} disabled={date>=currentDay} onClick={()=>{const next=step(date,1);select(next===currentDay?null:next);}} aria-label="Sonraki gün"><ChevronRight size={17}/></button>
   <button type="button" className={button} onClick={()=>{select(null);setReload(v=>v+1);}}>Bugün</button>
   <button type="button" className={button} disabled={loading} onClick={()=>setReload(v=>v+1)}><RefreshCw size={15}/> Yenile</button>
  </div></div>
  <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
  {([["Günlük borç",shown?money(shown.debit):"—"],["Günlük alacak",shown?money(shown.credit):"—"],["Günlük net hareket",shown?money(shown.net):"—"],["İşlem adedi",shown?String(shown.total):"—"]] as const).map(([name,value])=><div key={name} className="rounded-2xl border border-[#e0e9f5] bg-[#f8fbff] p-3"><p className="text-xs font-semibold text-slate-500">{name}</p><p className="mt-2 break-all text-lg font-black tabular-nums text-[#142b4e]">{value}</p></div>)}
  </div>
  {error?<p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>:!shown?<p role="status" className="p-5 text-sm text-slate-500">Günlük rapor yükleniyor...</p>:shown.entries.length===0?<p className="rounded-xl bg-slate-50 p-5 text-sm text-slate-500">Seçilen günde cari hareket bulunmuyor.</p>:<div className="overflow-x-auto rounded-2xl border border-[#e8eef7]"><table className="w-full min-w-[690px] text-left text-xs"><thead className="bg-[#eef4fc] text-[#45617f]"><tr>{["Saat","Cari","Borç","Alacak","Açıklama"].map(h=><th key={h} className="px-4 py-3">{h}</th>)}</tr></thead><tbody>{shown.entries.map(e=><tr key={e.id} className="border-t border-[#e8eef7] hover:bg-[#f8fbff]"><td className="whitespace-nowrap px-4 py-3.5 tabular-nums">{e.local_time}</td><td className="px-4 py-3.5 font-semibold">{e.party_name}</td><td className="whitespace-nowrap px-4 py-3.5 tabular-nums">{money(e.debit)}</td><td className="whitespace-nowrap px-4 py-3.5 tabular-nums">{money(e.credit)}</td><td className="px-4 py-3.5">{desc(e.description)}</td></tr>)}</tbody></table></div>}
  {shown&&last>1&&<div className="mt-3 flex items-center justify-end gap-2 text-xs"><button className={button} type="button" disabled={loading||page<=1} onClick={()=>setPage(v=>v-1)}><ChevronLeft size={16}/> Önceki</button><span>{page} / {last}</span><button className={button} type="button" disabled={loading||page>=last} onClick={()=>setPage(v=>v+1)}>Sonraki <ChevronRight size={16}/></button></div>}
  <p className="mt-3 text-xs text-slate-500">Türkiye saati (00:00–23:59). Cari kayıt tarihine göre günlük hareketler; net hareket toplam cari bakiye veya kâr değildir. Geçmiş tarihler kayıtlar üzerinden yeniden hesaplanır.</p>
 </section>;
}
