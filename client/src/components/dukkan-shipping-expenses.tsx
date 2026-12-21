import {useEffect,useState} from "react";
type Expense={invoice_id:string|number;invoice_no:string;issued_at:string;shipping_type:string;amount:string;category:string;document_status:string};
const money=(value:number)=>value.toLocaleString("tr-TR",{style:"currency",currency:"TRY"});
export function DukkanShippingExpenses({base,refresh}:{base:string;refresh:number}){
 const [rows,setRows]=useState<Expense[]>([]),[loading,setLoading]=useState(true),[error,setError]=useState("");
 useEffect(()=>{const ctl=new AbortController();setLoading(true);setError("");setRows([]);fetch(base+"/report/shipping-expenses",{credentials:"include",cache:"no-store",signal:ctl.signal}).then(async r=>{const data=await r.json();if(!r.ok)throw Error(data.error||"Nakliye giderleri alınamadı.");if(!Array.isArray(data))throw Error("Nakliye raporu geçersiz.");return data;}).then(data=>{if(!ctl.signal.aborted)setRows(data);}).catch(e=>{if(!ctl.signal.aborted)setError(e.message);}).finally(()=>{if(!ctl.signal.aborted)setLoading(false);});return()=>ctl.abort();},[base,refresh]);
 return <section className="mb-4 rounded-2xl border border-slate-200 bg-white p-4">
  <div className="flex flex-wrap justify-between gap-2"><h2 className="font-bold text-[#123d70]">Nakliye giderleri</h2><strong>{loading?"—":money(rows.reduce((sum,r)=>sum+Number(r.amount),0))}</strong></div>
  <p className="mt-2 text-xs text-slate-500">Çalışkan tarafından karşılanan satış nakliyesi · Dahili gider takibi. Resmî muhasebe için taşıyıcı gider belgesi kontrol edilmelidir. Müşteri borcuna eklenmez.</p>
  {loading?<p className="mt-3 text-sm">Yükleniyor…</p>:error?<p role="alert" className="mt-3 text-sm text-red-700">{error}</p>:rows.length===0?<p className="mt-3 text-sm text-slate-500">Kayıtlı nakliye gideri bulunamadı.</p>:<div className="mt-3 max-h-96 overflow-auto"><table className="w-full text-left text-xs"><thead className="sticky top-0 bg-slate-50"><tr>{["Fatura","Tarih","Gönderim","Tutar","Belge durumu"].map(h=><th key={h} className="p-2">{h}</th>)}</tr></thead><tbody>{rows.map(r=><tr key={r.invoice_id} className="border-t"><td className="p-2">{r.invoice_no}</td><td className="p-2">{String(r.issued_at).slice(0,10)}</td><td className="p-2">{r.shipping_type}</td><td className="p-2 whitespace-nowrap">{money(Number(r.amount))}</td><td className="p-2">{r.document_status}</td></tr>)}</tbody></table></div>}
 </section>;
}
