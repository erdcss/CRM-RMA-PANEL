import {useEffect,useState} from "react";
import * as Dialog from "@radix-ui/react-dialog";
import {Mail,Send,Truck,X,Save,RefreshCw,FileText,CheckCircle2,AlertCircle} from "lucide-react";
type Kind="invoice"|"shipment";
type Template={kind:Kind;subject:string;body:string};
type Delivery={recipient:string;status:string;created_at?:string;finished_at?:string};
type Preview={kind:Kind;provider:string;recipients:string[];subject:string;text:string;token:string;history:Delivery[];invoiceNo:string;customer:string};
const button="inline-flex items-center justify-center gap-2 rounded-xl bg-[#122a51] px-4 py-2.5 text-sm font-bold text-white disabled:opacity-40";
const outline="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm font-bold text-[#174777] disabled:opacity-40";
const field="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-sky-400";
const label=(kind:Kind)=>kind==="invoice"?"Satış Faturası":"Sevk Edildi";
const supported=(provider:string)=>["gmail_api","resend"].includes(provider);
const providerName=(v:string)=>v==="gmail_api"?"Gmail API":v==="resend"?"Resend":"Tanımlı PDF destekli servis yok";
async function request(path:string,method="GET",body?:unknown){
 const r=await fetch(path,{method,credentials:"include",cache:"no-store",...(body===undefined?{}:{headers:{"Content-Type":"application/json"},body:JSON.stringify(body)})});const data=await r.json().catch(()=>({}));if(!r.ok)throw Error(data.error||"E-posta işlemi tamamlanamadı.");return data;
}
export function DukkanInvoiceMailDialog({base,invoiceId,kind,onClose}:{base:string;invoiceId:string;kind:Kind;onClose:()=>void}){
 const path=base+"/invoices/"+encodeURIComponent(invoiceId)+"/mail/"+kind;
 const [preview,setPreview]=useState<Preview|null>(null),[busy,setBusy]=useState(false),[loading,setLoading]=useState(true),[error,setError]=useState(""),[results,setResults]=useState<Delivery[]|null>(null);
 const [requestKey]=useState(()=>globalThis.crypto.randomUUID());
 useEffect(()=>{let alive=true;setLoading(true);request(path).then(v=>{if(alive)setPreview(v);}).catch(e=>{if(alive)setError(e.message);}).finally(()=>{if(alive)setLoading(false);});return()=>{alive=false;};},[path]);
 const send=async()=>{if(!preview||busy||results||!preview.recipients.length||!supported(preview.provider))return;setBusy(true);setError("");try{const result=await request(path,"POST",{confirmed:true,token:preview.token,requestKey});setResults(result.results);}catch(e){setError((e as Error).message);}finally{setBusy(false);}};
 return <Dialog.Root open onOpenChange={v=>{if(!v&&!busy)onClose();}}><Dialog.Portal><Dialog.Overlay className="fixed inset-0 z-[120] bg-[#081b32]/60"/><Dialog.Content onEscapeKeyDown={e=>{if(busy)e.preventDefault();}} onPointerDownOutside={e=>{if(busy)e.preventDefault();}} className="fixed left-1/2 top-1/2 z-[121] flex max-h-[90dvh] w-[calc(100%-24px)] max-w-[650px] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-2xl bg-white text-[#142b4e] shadow-2xl">
 <header className="flex items-center justify-between bg-[#122a51] p-5 text-white"><div><Dialog.Title className="flex items-center gap-2 font-bold">{kind==="invoice"?<Mail size={20}/>:<Truck size={20}/>} {kind==="invoice"?"Faturayı Mail Gönder":"Sevk Edildi Bildirimi"}</Dialog.Title><Dialog.Description className="mt-1 text-xs text-slate-200">Alıcıları ve mesajı kontrol edip gönderimi onaylayın.</Dialog.Description></div><Dialog.Close asChild><button type="button" disabled={busy} aria-label="Kapat"><X/></button></Dialog.Close></header>
 <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-5">{loading&&<p className="text-sm text-slate-500">Gönderim önizlemesi hazırlanıyor...</p>}
 {preview&&<><div className="rounded-xl border bg-slate-50 p-3 text-sm"><strong>{preview.customer}</strong><p className="mt-1 text-xs text-slate-500">Fatura: {preview.invoiceNo}</p><p className="mt-2 font-bold">Alıcı adresleri</p>{preview.recipients.length?preview.recipients.map(e=><div key={e} className="break-all text-sm">{e}</div>):<p className="text-red-700">Cari kartında e-posta adresi yok.</p>}</div>
 <div className="rounded-xl border p-3"><p className="text-xs font-bold text-slate-500">KONU</p><p className="mt-1 break-words font-bold">{preview.subject}</p><div className="mt-3 whitespace-pre-wrap break-words border-t pt-3 text-sm leading-6">{preview.text}</div>{kind==="invoice"&&<p className="mt-3 flex items-center gap-2 rounded-lg bg-sky-50 p-2 text-xs font-bold text-sky-800"><FileText size={16}/> Satış faturası PDF eki</p>}</div>
 {!supported(preview.provider)&&<p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800">E-posta servisi hazır değil. Ayarlar &gt; Mail bölümüne bakın.</p>}
 {preview.history.length>0&&<div className="rounded-xl border p-3 text-xs"><strong>Önceki gönderimler</strong>{preview.history.map((h,i)=><div key={i} className="mt-1 flex flex-wrap justify-between gap-1"><span className="break-all">{h.recipient}</span><span>{h.status==="sent"?"Servise iletildi":h.status==="failed"?"Başarısız / doğrulanamadı":"Gönderim bekliyor"} · {h.created_at?new Date(h.created_at).toLocaleString("tr-TR"):""}</span></div>)}</div>}
 </>}
 {error&&<p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
 {results&&<div role="status" className="rounded-xl border p-3">{results.map(r=><p key={r.recipient} className={"flex items-center gap-2 break-all text-sm "+(r.status==="sent"?"text-emerald-700":"text-red-700")}>{r.status==="sent"?<CheckCircle2 size={16}/>:<AlertCircle size={16}/>} {r.recipient} · {r.status==="sent"?"Mail servisine iletildi":"Gönderim doğrulanamadı"}</p>)}</div>}
 </div><footer className="flex shrink-0 flex-wrap justify-end gap-2 border-t bg-slate-50 p-4"><button type="button" className={outline} disabled={busy} onClick={onClose}>{results?"Kapat":"Vazgeç"}</button>{!results&&<button type="button" className={button} disabled={busy||loading||!preview?.recipients.length||!supported(preview.provider)} onClick={()=>void send()}><Send size={16}/> {busy?"Gönderiliyor...":"Onayla ve Gönder"}</button>}</footer>
 </Dialog.Content></Dialog.Portal></Dialog.Root>;
}
export function DukkanMailSettings({base}:{base:string}){
 const [templates,setTemplates]=useState<Template[]>([]),[variables,setVariables]=useState<string[]>([]),[provider,setProvider]=useState(""),[busy,setBusy]=useState<Kind|"load"|null>("load"),[error,setError]=useState(""),[notice,setNotice]=useState("");
 const load=async()=>{const v=await request(base+"/mail/templates");setTemplates(v.templates);setVariables(v.variables);setProvider(v.provider);};
 useEffect(()=>{setBusy("load");setError("");void load().catch(e=>setError(e.message)).finally(()=>setBusy(null));},[base]);
 const edit=(kind:Kind,patch:Partial<Template>)=>setTemplates(old=>old.map(t=>t.kind===kind?{...t,...patch}:t));
 const save=async(t:Template,reset=false)=>{if(busy)return;if(reset&&!window.confirm("Bu şablon varsayılan metne döndürülsün mü?"))return;setBusy(t.kind);setError("");setNotice("");try{await request(base+"/mail/templates/"+t.kind,reset?"DELETE":"PUT",reset?undefined:{subject:t.subject,body:t.body});if(reset)await load();setNotice(label(t.kind)+" şablonu "+(reset?"sıfırlandı.":"kaydedildi."));}catch(e){setError((e as Error).message);}finally{setBusy(null);}};
 return <section className="mb-5 space-y-4 rounded-[24px] border border-[#e6edf6] bg-white p-5 sm:p-6">
 <div className="flex items-center gap-3"><span className="rounded-xl bg-sky-50 p-3 text-[#174777]"><Mail size={23}/></span><div><h2 className="font-black text-lg">Mail ve Bildirim Şablonları</h2><p className="text-xs text-slate-500">Manuel satış faturası ve sevk bildirimlerini yönetin.</p></div></div>
 <div className="rounded-xl border bg-slate-50 p-4 text-sm"><strong>E-posta servisi: {providerName(provider)}</strong><p className="mt-1 text-xs text-slate-500">{supported(provider)?"Servis yapılandırması mevcut. Gerçek teslimat gönderim sırasında doğrulanır.":"Gmail API veya Resend yapılandırması gereklidir."} Gönderim yalnızca onayla yapılır.</p></div>
 <div className="rounded-xl bg-sky-50 p-3 text-xs text-[#174777]"><strong>Şablon değişkenleri</strong><div className="mt-2 flex flex-wrap gap-2">{variables.map(v=><code key={v} className="rounded border bg-white px-2 py-1">{'{{'+v+'}}'}</code>)}</div></div>
 {templates.map(t=><article key={t.kind} className="rounded-2xl border p-4"><h3 className="mb-3 flex items-center gap-2 font-bold">{t.kind==="invoice"?<FileText size={18}/>:<Truck size={18}/>} {label(t.kind)} E-postası</h3><label className="block text-xs font-bold">Konu<input className={field+" mt-1"} maxLength={240} value={t.subject} onChange={e=>edit(t.kind,{subject:e.target.value})}/></label><label className="mt-3 block text-xs font-bold">Mesaj<textarea className={field+" mt-1 min-h-48 resize-y"} maxLength={6000} value={t.body} onChange={e=>edit(t.kind,{body:e.target.value})}/></label><p className="mt-2 text-xs text-slate-500">{t.kind==="invoice"?"Fatura PDF olarak otomatik eklenir.":"Sevk bilgileri cari hesabın kayıtlı adreslerine gönderilir."}</p><div className="mt-3 flex flex-wrap justify-end gap-2"><button type="button" className={outline} disabled={!!busy} onClick={()=>void save(t,true)}><RefreshCw size={15}/> Varsayılana Dön</button><button type="button" className={button} disabled={!!busy||!t.subject.trim()||!t.body.trim()} onClick={()=>void save(t)}><Save size={15}/> Kaydet</button></div></article>)}
 {busy==="load"&&<p className="text-sm text-slate-500">Şablonlar yükleniyor...</p>}{error&&<p role="alert" className="text-sm text-red-700">{error}</p>}{notice&&<p role="status" className="text-sm text-emerald-700">{notice}</p>}
 </section>;
}
