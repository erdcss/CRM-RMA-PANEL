import { useState } from "react";
import { useQuery,useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import {useCaliskanConfirm} from "@/components/caliskan-confirm";
import { Input } from "@/components/ui/input";
import { Building2, ExternalLink, RefreshCw, ShieldCheck } from "lucide-react";
import {WhatsAppTemplateEditor,type EditableTemplate} from "@/components/whatsapp-template-editor";
const API="/api/admin/b2b-whatsapp-inbox";
async function request<T>(path:string,body?:unknown):Promise<T>{
  const r=await fetch(API+path,{credentials:"include",cache:"no-store",...(body?{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)}:{})});
  const data=await r.json().catch(()=>({}));
  if(!r.ok)throw Error(data.error||"İşlem başarısız");return data as T;
}
type Profile={about:string;address:string;description:string;email:string;websites:string[];vertical:string;hasPhoto:boolean};
const categories:Record<string,string>={OTHER:"Diğer",RETAIL:"Perakende / alışveriş",AUTO:"Otomotiv",BEAUTY:"Güzellik",APPAREL:"Giyim",EDU:"Eğitim",ENTERTAIN:"Eğlence",EVENT_PLAN:"Etkinlik",FINANCE:"Finans",GROCERY:"Market",GOVT:"Kamu",HOTEL:"Otel",HEALTH:"Sağlık",NONPROFIT:"Sivil toplum",PROF_SERVICES:"Profesyonel hizmetler",TRAVEL:"Seyahat",RESTAURANT:"Restoran"};
const fields=[["about","Hakkında",139],["description","İşletme açıklaması",512],["address","Adres",256],["email","E-posta",128]] as const;
export function WhatsAppProfile(){
  const qc=useQueryClient();
  const q=useQuery({queryKey:[API,"profile"],queryFn:()=>request<{profile:Profile}>("/profile"),retry:false});
  const [draft,setDraft]=useState<Profile|null>(null);
  const [busy,setBusy]=useState(false);
  const {confirm,confirmation}=useCaliskanConfirm();
  const [notice,setNotice]=useState("");
  const [error,setError]=useState("");
  const data=draft||q.data?.profile;
  async function save(){
    if(!draft||!q.data||busy)return;
    const patch:Record<string,unknown>={};
    for(const key of ["about","description","address","email","vertical"] as const)if(draft[key]!==q.data.profile[key])patch[key]=draft[key];
    const websites=draft.websites.map(x=>x.trim()).filter(Boolean);
    if(JSON.stringify(websites)!==JSON.stringify(q.data.profile.websites))patch.websites=websites;
    if(!Object.keys(patch).length){setNotice("Değişiklik yok");return;}
    if(!await confirm("Değişiklikler müşterilerin görebildiği gerçek WhatsApp işletme profiline uygulanacak.","İşletme profili","Kaydet"))return;
    setBusy(true);setError("");setNotice("");
    try{await request("/profile",patch);const result=await q.refetch();setDraft(null);setNotice(result.isError?"Meta güncellemeyi kabul etti. Yeniden okuma başarısız.":"Profil Meta tarafından güncellendi.");}
    catch(e){setError(e instanceof Error?e.message:"Güncelleme hatası");}
    finally{setBusy(false);}
  }
  return <section className="p-4 sm:p-6 space-y-4">{confirmation}
    <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-xl font-bold">İşletme profili</h2><p className="text-sm text-muted-foreground">Meta'daki gerçek işletme bilgilerini yönetin.</p></div><Button variant="outline" disabled={busy} onClick={()=>{setDraft(null);setNotice("");setError("");void qc.invalidateQueries({queryKey:[API,"profile"]});}}><RefreshCw className="mr-2 h-4 w-4"/>Meta'dan yenile</Button></div>
    {(error||q.error)&&<p role="alert" className="rounded-xl border border-red-300 p-3 text-sm text-red-600 break-words">{error||q.error?.message}</p>}
    {notice&&<p role="status" className="rounded-xl border p-3 text-sm text-emerald-600">{notice}</p>}
    {q.isLoading&&<p>Profil yükleniyor...</p>}
    {data&&<div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
      <div className="rounded-2xl border bg-background p-5 space-y-4 shadow-sm">
        {fields.map(([key,label,max])=><label key={key} className="block text-sm font-medium">{label}<textarea className="mt-1 w-full rounded-lg border bg-background p-3 text-sm" rows={key==="description"?4:2} maxLength={max} disabled={busy} value={data[key]} onChange={e=>setDraft({...data,[key]:e.target.value})}/><span className="block text-right text-xs text-muted-foreground">{data[key].length}/{max}</span></label>)}
        <label className="block text-sm font-medium">Kategori<select className="mt-1 w-full rounded-lg border bg-background p-3" value={data.vertical} disabled={busy} onChange={e=>setDraft({...data,vertical:e.target.value})}>{!categories[data.vertical]&&<option value={data.vertical}>{data.vertical}</option>}{Object.entries(categories).map(([v,n])=><option key={v} value={v}>{n}</option>)}</select></label>
        {[0,1].map(i=><label key={i} className="block text-sm font-medium">Web sitesi {i+1}<Input className="mt-1" maxLength={256} placeholder="https://" value={data.websites[i]||""} disabled={busy} onChange={e=>{const a=[data.websites[0]||"",data.websites[1]||""];a[i]=e.target.value;setDraft({...data,websites:a});}}/></label>)}
        <Button disabled={!draft||busy||q.isError} onClick={()=>void save()}>{busy?"Kaydediliyor":"Meta profilini kaydet"}</Button>
      </div>
      <aside className="space-y-4"><div className="rounded-2xl border bg-background p-5 shadow-sm"><div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-emerald-100 text-emerald-800"><Building2 className="h-8 w-8"/></div><h3 className="mt-3 text-center font-bold">Profil önizlemesi</h3><p className="mt-2 text-center text-sm text-muted-foreground">{data.about||"Hakkında bilgisi yok"}</p><div className="mt-4 border-t pt-4 space-y-3 text-sm break-words"><p>{data.description||"Açıklama yok"}</p><p>{categories[data.vertical]||data.vertical}</p><p>{data.address}</p><p>{data.email}</p>{data.websites.filter(Boolean).map(v=><p key={v}>{v}</p>)}</div></div><div className="rounded-2xl border bg-background p-4 text-sm"><ShieldCheck className="mb-2 h-5 w-5"/><p>Fotoğraf ve görünen işletme adı şu aşamada Meta üzerinden düzenlenir. {data.hasPhoto?"Meta'da profil fotoğrafı kayıtlı.":"Meta'da fotoğraf bilgisi yok."}</p><a className="mt-3 inline-flex items-center gap-1 underline" href="https://business.facebook.com/wa/manage/phone-numbers" target="_blank" rel="noreferrer">WhatsApp Manager <ExternalLink className="h-3 w-3"/></a></div></aside>
    </div>}
  </section>;
}
type Template=EditableTemplate&{editReason:string};
const statuses:Record<string,string>={APPROVED:"Onaylı",PENDING:"İncelemede",REJECTED:"Reddedildi",PAUSED:"Duraklatıldı",DISABLED:"Kapatıldı",IN_APPEAL:"İtirazda"};
const templateCategories:Record<string,string>={MARKETING:"Pazarlama",UTILITY:"Bilgilendirme",AUTHENTICATION:"Doğrulama"};
export function WhatsAppTemplates(){
  const [filter,setFilter]=useState("");
  const [editing,setEditing]=useState<Template|"new"|null>(null);
  const [notice,setNotice]=useState("");
  const q=useQuery({queryKey:[API,"templates"],queryFn:()=>request<{templates:Template[];hasMore:boolean}>("/templates"),retry:false});
  const list=q.data?.templates||[];
  const rows=list.filter(x=>(x.name+" "+x.status+" "+x.category+" "+x.language).toLowerCase().includes(filter.toLowerCase()));
  return <section className="p-4 sm:p-6 space-y-4"><div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-xl font-bold">Mesaj şablonları</h2><p className="text-sm text-muted-foreground">Meta'dan alınan gerçek onay durumları · İlk 100 kayıt</p></div><div className="flex flex-wrap gap-2"><Button onClick={()=>{setNotice("");setEditing("new");}}>Yeni şablon</Button><Button variant="outline" disabled={q.isFetching} onClick={()=>void q.refetch()}><RefreshCw className="mr-2 h-4 w-4"/>Yenile</Button><a className="inline-flex items-center gap-1 rounded-md border bg-background px-3 text-sm" href="https://business.facebook.com/wa/manage/message-templates" target="_blank" rel="noreferrer">Meta'da yönet <ExternalLink className="h-3 w-3"/></a></div></div>
    {notice&&<p role="status" className="rounded-xl border p-3 text-sm text-emerald-600">{notice}</p>}
    {editing&&<WhatsAppTemplateEditor key={editing==="new"?"new":editing.id} template={editing==="new"?null:editing} onClose={()=>setEditing(null)} onSaved={message=>{setEditing(null);setNotice(message);void q.refetch();}} submit={request}/>}
    <div className="grid grid-cols-3 gap-3">{[["Listelenen",list.length],["Onaylı",list.filter(x=>x.status==="APPROVED").length],["Diğer",list.filter(x=>x.status!=="APPROVED").length]].map(([n,v])=><div key={n} className="rounded-xl border bg-background p-4"><p className="text-xs text-muted-foreground">{n}</p><p className="text-2xl font-bold">{q.isError?"—":v}</p></div>)}</div>
    <div className="rounded-2xl border bg-background overflow-hidden"><div className="p-4"><Input placeholder="Şablon, kategori veya durum ara" value={filter} onChange={e=>setFilter(e.target.value)}/></div>{q.isError?<p role="alert" className="p-4 text-sm text-red-600 break-words">{q.error?.message}</p>:q.isLoading?<p className="p-4">Yükleniyor...</p>:<div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead className="bg-muted/50"><tr>{["Şablon","Durum","Kategori","Dil",""].map(x=><th key={x} className="p-3">{x}</th>)}</tr></thead><tbody>{rows.map(x=><tr key={x.id} className="border-t"><td className="p-3 font-medium">{x.name}</td><td className="p-3"><span className={"rounded-full px-2 py-1 text-xs "+(x.status==="APPROVED"?"bg-emerald-100 text-emerald-900":"bg-muted")}>{statuses[x.status]||x.status}</span></td><td className="p-3">{templateCategories[x.category]||x.category}</td><td className="p-3">{x.language}</td><td className="p-3 text-right">{x.form?<Button size="sm" variant="outline" onClick={()=>{setNotice("");setEditing(x);}}>Düzenle</Button>:<span className="text-xs text-muted-foreground">{x.editReason}</span>}</td></tr>)}</tbody></table>{!rows.length&&<p className="p-6 text-sm text-muted-foreground">Şablon bulunamadı.</p>}</div>}</div>{q.data?.hasMore&&<p className="text-xs">Meta'da daha fazla şablon var. Tam liste için WhatsApp Manager kullanın.</p>}<p className="text-xs text-muted-foreground">Yeni ve düzenlenen şablonlar Meta incelemesine gider; onaylanınca Toplu mesaj sekmesinde kullanılabilir. Bu sayfadan müşteriye mesaj gönderilmez.</p>
  </section>;
}
