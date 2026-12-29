import {useEffect,useState} from "react";
import {Activity,ArrowDownCircle,ArrowUpCircle,ChevronLeft,ChevronRight,RefreshCw,FileDown,FileText,Wallet,Clock3} from "lucide-react";
type Event={id:string;kind:string;at:string;title:string;detail:string;amount:string|number|null;quantity:string|number|null};
type Result={entries:Event[];total:number;page:number};
const names:Record<string,string>={sale:"Satış",purchase:"Alış",sale_return:"Satış İadesi",purchase_return:"Alış İadesi",collection:"Tahsilat",payment:"Ödeme",bank:"Banka Hareketi",cheque:"Çek",promissory:"Senet",order:"Sipariş",cari:"Cari Hareket",b2b_sale:"B2B Satış",b2b_collection:"B2B Tahsilat",invoice_revision:"Fatura Düzeltmesi"};
const fmt=(v:string|number)=>Number(v).toLocaleString("tr-TR",{maximumFractionDigits:3});
export function DukkanTodayActivity({base,refresh}:{base:string;refresh:number}){
 const [pdfBusy,setPdfBusy]=useState(false),[pdfError,setPdfError]=useState("");
 const [data,setData]=useState<Result|null>(null),[page,setPage]=useState(1),[reload,setReload]=useState(0),[error,setError]=useState(""),[loading,setLoading]=useState(true);
 useEffect(()=>{setPage(1);setData(null);},[base]);
 useEffect(()=>{
   const ctl=new AbortController();setLoading(true);setError("");
   fetch(base+"/report/today?page="+page,{credentials:"include",cache:"no-store",signal:ctl.signal}).then(async r=>{const j=await r.json();if(!r.ok)throw Error(j.error||"Bugünkü işlemler alınamadı.");return j as Result;}).then(j=>{if(!ctl.signal.aborted)setData(j);}).catch(e=>{if(!ctl.signal.aborted)setError(e.message);}).finally(()=>{if(!ctl.signal.aborted)setLoading(false);});
   return()=>ctl.abort();
 },[base,page,refresh,reload]);
 useEffect(()=>{const t=window.setInterval(()=>setReload(x=>x+1),30000);return()=>window.clearInterval(t);},[]);
 const downloadPdf=async()=>{
  if(pdfBusy)return;setPdfBusy(true);setPdfError("");
  try{
   const r=await fetch(base+"/report/today-pdf-data",{credentials:"include",cache:"no-store"}),report=await r.json().catch(()=>({}));
   if(!r.ok)throw Error(report.error||"Günlük PDF hazırlanamadı.");
   const [{renderDailyOperationsPdf},{registerInvoiceFonts},{loadB2BPrintLogo}]=await Promise.all([import("@shared/dukkan-daily-operations-pdf"),import("@/lib/dukkan-vector-pdf"),import("@/lib/dukkan-b2b-print-logo")]);
   const canvas=await loadB2BPrintLogo(),logo=canvas?{data:canvas.toDataURL("image/png"),width:canvas.width,height:canvas.height}:undefined;
   const pdf=await renderDailyOperationsPdf(report,registerInvoiceFonts,logo);
   pdf.save("Caliskan-Gunluk-Islemler-"+new Intl.DateTimeFormat("sv-SE",{timeZone:"Europe/Istanbul"}).format(new Date(report.generatedAt))+".pdf");
  }catch(e){setPdfError((e as Error).message);}finally{setPdfBusy(false);}
 };
 return <section className="mb-5 min-w-0 rounded-[22px] border border-[#e2eaf5] bg-white p-4 shadow-sm sm:p-5" aria-label="Bugünkü işlemler">
   <div className="mb-4 flex flex-wrap items-center justify-between gap-2"><div><h2 className="flex items-center gap-2 text-base font-black text-[#122b4f]"><Activity size={19}/> Bugünkü İşlemler</h2><p className="mt-1 text-xs text-slate-500">{new Date().toLocaleDateString("tr-TR",{timeZone:"Europe/Istanbul",day:"numeric",month:"long",year:"numeric"})} · Türkiye saati · {data?.total??0} işlem</p></div>
    <div className="flex flex-wrap gap-2"><button type="button" disabled={pdfBusy} onClick={()=>void downloadPdf()} className="flex items-center gap-2 rounded-xl bg-[#122a51] px-3 py-2 text-xs font-semibold text-white disabled:opacity-50"><FileDown size={15}/> {pdfBusy?"Hazırlanıyor...":"PDF Al"}</button><button type="button" disabled={loading} onClick={()=>setReload(x=>x+1)} className="flex items-center gap-2 rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-[#235780] disabled:opacity-50"><RefreshCw size={15}/> Yenile</button></div></div>
   {pdfError&&<p role="alert" className="mb-3 rounded-xl bg-red-50 p-3 text-xs text-red-700">{pdfError}</p>}
   {error?<p role="alert" className="rounded-xl bg-red-50 p-3 text-xs text-red-700">{error}</p>:loading&&!data?<p role="status" className="p-4 text-sm text-slate-500">İşlemler yükleniyor...</p>:!data?.entries.length?<p className="rounded-xl bg-slate-50 p-4 text-sm text-slate-500">Bugün henüz kayıtlı işlem yok.</p>:
   <div className="flex min-w-0 flex-nowrap gap-3 overflow-x-auto pb-3" tabIndex={0} aria-label="İşlem kartları, yatay kaydırılabilir">{data.entries.map(item=>{
    const Icon=["purchase","collection","b2b_collection"].includes(item.kind)?ArrowDownCircle:["sale","b2b_sale","payment"].includes(item.kind)?ArrowUpCircle:["bank","cari","cheque","promissory"].includes(item.kind)?Wallet:FileText;
    const detail=item.detail==="edit"?"Düzenlendi":item.detail==="delete"?"Silindi":item.detail;
    return <article key={item.id} className="w-[218px] shrink-0 rounded-2xl border border-[#dce7f4] bg-[#f8fbff] p-3.5"><div className="flex items-center gap-2"><span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-[#e4efff] text-[#1b5b95]"><Icon size={17}/></span><strong className="text-xs text-[#16395e]">{names[item.kind]||item.kind}</strong></div><p className="mt-3 break-words text-sm font-bold text-[#142b4e]">{item.title}</p><p className="mt-1 break-words text-[11px] text-slate-500">{detail}</p>{item.amount!=null&&<p className="mt-2 text-base font-black tabular-nums">{Number(item.amount).toLocaleString("tr-TR",{style:"currency",currency:"TRY"})}</p>}{item.quantity!=null&&<p className="mt-2 text-sm font-bold">{fmt(item.quantity)} adet</p>}<p className="mt-2 flex items-center gap-1 text-[11px] text-slate-500"><Clock3 size={12}/>{new Date(item.at).toLocaleTimeString("tr-TR",{timeZone:"Europe/Istanbul",hour:"2-digit",minute:"2-digit"})}</p></article>;
   })}</div>}
   {data&&data.total>100&&<div className="mt-2 flex items-center justify-end gap-2 text-xs"><button type="button" aria-label="Önceki işlemler" disabled={loading||page===1} onClick={()=>setPage(p=>p-1)} className="rounded-lg border p-2 disabled:opacity-40"><ChevronLeft size={15}/></button><span>{page} / {Math.ceil(data.total/100)}</span><button type="button" aria-label="Sonraki işlemler" disabled={loading||page*100>=data.total} onClick={()=>setPage(p=>p+1)} className="rounded-lg border p-2 disabled:opacity-40"><ChevronRight size={15}/></button></div>}
 </section>;
}
