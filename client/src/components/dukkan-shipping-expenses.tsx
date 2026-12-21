import {useEffect,useState} from "react";
type Expense={invoice_id:string|number;invoice_no:string;issued_at:string;shipping_type:string;amount:string;category:string;document_status:string;document_id?:string|number|null;document_no?:string;document_date?:string;supplier_name?:string;gross_margin:string|null;margin_after_shipping:string|null};
const money=(value:number)=>value.toLocaleString("tr-TR",{style:"currency",currency:"TRY"});
const input="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm";
function ExpenseEvidence({base,row,onSaved}:{base:string;row:Expense;onSaved:()=>void}){
 const [open,setOpen]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState("");
 const [documentNo,setNo]=useState(""),[documentDate,setDate]=useState(""),[supplierName,setSupplier]=useState(""),[file,setFile]=useState<File|null>(null);
 const path=base+"/invoices/"+encodeURIComponent(String(row.invoice_id))+"/shipping-expense-document";
 const save=async()=>{
  if(!file||file.size>5*1024*1024||!documentNo.trim()||!documentDate||!supplierName.trim()){setError("Belge numarası, tarihi, taşıyıcı firma ve en fazla 5 MB PDF gereklidir.");return;}
  setBusy(true);setError("");
  try{
   const pdf=await new Promise<string>((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result).split(",")[1]||"");reader.onerror=()=>reject(Error("PDF okunamadı."));reader.readAsDataURL(file);});
   const r=await fetch(path,{method:"POST",credentials:"include",headers:{"Content-Type":"application/json"},body:JSON.stringify({documentNo,documentDate,supplierName,pdf})});
   if(!r.ok){const data=await r.json().catch(()=>({}));throw Error(data.error||"Belge kaydedilemedi.");}
   setOpen(false);setFile(null);onSaved();
  }catch(e){setError((e as Error).message);}finally{setBusy(false);}
 };
 return <div className="min-w-[180px]"><p>{row.document_status}</p>
  {row.document_id&&<a href={path+"/"+encodeURIComponent(String(row.document_id))} className="mt-1 block font-semibold text-sky-800 underline" download>{row.document_no||"PDF belgesini indir"}</a>}
  <button type="button" className="mt-1 rounded-lg border bg-white px-2 py-1 font-semibold text-[#123d70]" onClick={()=>setOpen(v=>!v)} disabled={busy}>{open?"Vazgeç":"Gider belgesi ekle"}</button>
  {open&&<div className="mt-2 grid gap-2 rounded-lg border p-2"><label>Belge numarası<input className={input} value={documentNo} maxLength={100} onChange={e=>setNo(e.target.value)}/></label><label>Belge tarihi<input type="date" className={input} value={documentDate} onChange={e=>setDate(e.target.value)}/></label><label>Taşıyıcı firma<input className={input} value={supplierName} maxLength={200} onChange={e=>setSupplier(e.target.value)}/></label><label>Gider belgesi (PDF)<input type="file" accept="application/pdf,.pdf" className="block w-full text-xs" onChange={e=>setFile(e.target.files?.[0]||null)}/></label><button type="button" className="rounded-lg bg-[#123d70] p-2 text-white disabled:opacity-50" onClick={()=>void save()} disabled={busy}>{busy?"Kaydediliyor…":"Belgeyi ilişkilendir"}</button>{error&&<p role="alert" className="text-red-700">{error}</p>}</div>}
 </div>;
}
export function DukkanShippingExpenses({base,refresh}:{base:string;refresh:number}){
 const [rows,setRows]=useState<Expense[]>([]),[loading,setLoading]=useState(true),[error,setError]=useState(""),[revision,setRevision]=useState(0);
 useEffect(()=>{const ctl=new AbortController();setLoading(true);setError("");setRows([]);fetch(base+"/report/shipping-expenses",{credentials:"include",cache:"no-store",signal:ctl.signal}).then(async r=>{const data=await r.json();if(!r.ok)throw Error(data.error||"Nakliye giderleri alınamadı.");if(!Array.isArray(data))throw Error("Nakliye raporu geçersiz.");return data;}).then(data=>{if(!ctl.signal.aborted)setRows(data);}).catch(e=>{if(!ctl.signal.aborted)setError(e.message);}).finally(()=>{if(!ctl.signal.aborted)setLoading(false);});return()=>ctl.abort();},[base,refresh,revision]);
 return <section className="mb-4 rounded-2xl border border-slate-200 bg-white p-4">
  <div className="flex flex-wrap justify-between gap-2"><h2 className="font-bold text-[#123d70]">Nakliye giderleri</h2><strong>{loading?"—":money(rows.reduce((sum,r)=>sum+Number(r.amount),0))}</strong></div>
  <p className="mt-2 text-xs text-slate-500">Çalışkan tarafından karşılanan satış nakliyesi · Dahili gider takibi. Resmî muhasebe için taşıyıcının gider belgesini ilişkilendirin ve muhasebecinize doğrulatın. Müşteri borcuna eklenmez. Kâr göstergesi kayıt anındaki ürün kartı maliyetine göre hesaplanır; maliyeti bilinmeyen geçmiş faturalar için gösterilmez. Resmî mali kâr değildir.</p>
  {loading?<p className="mt-3 text-sm">Yükleniyor…</p>:error?<p role="alert" className="mt-3 text-sm text-red-700">{error}</p>:rows.length===0?<p className="mt-3 text-sm text-slate-500">Kayıtlı nakliye gideri bulunamadı.</p>:<div className="mt-3 max-h-96 overflow-auto"><table className="w-full text-left text-xs"><thead className="sticky top-0 bg-slate-50"><tr>{["Fatura","Tarih","Gönderim","Tutar","Nakliye öncesi kâr*","Nakliye sonrası kâr*","Belge durumu"].map(h=><th key={h} className="p-2">{h}</th>)}</tr></thead><tbody>{rows.map(r=><tr key={r.invoice_id} className="border-t"><td className="p-2">{r.invoice_no}</td><td className="p-2">{String(r.issued_at).slice(0,10)}</td><td className="p-2">{r.shipping_type}</td><td className="p-2 whitespace-nowrap">{money(Number(r.amount))}</td><td className="p-2 whitespace-nowrap">{r.gross_margin==null?"Bilinmiyor":money(Number(r.gross_margin))}</td><td className="p-2 whitespace-nowrap">{r.margin_after_shipping==null?"Bilinmiyor":money(Number(r.margin_after_shipping))}</td><td className="p-2"><ExpenseEvidence base={base} row={r} onSaved={()=>setRevision(v=>v+1)}/></td></tr>)}</tbody></table></div>}
 </section>;
}
