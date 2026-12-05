import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertCircle, MessageCircle, RefreshCw, Send, Settings2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

const API="/api/admin/b2b-whatsapp-inbox";
type Conversation={contact_id:string;name:string|null;body:string;direction:string;event_at:string;last_inbound:string|null;canReply:boolean};
type Message={id:string;direction:string;kind:string;body:string;event_at:string;status:string;error_code:string|null};
type Connection={configured:boolean;missing:string[];postgres:boolean;phoneId:string;version:string;webhookPath:string};
const statusLabel:Record<string,string>={received:"Alındı",sending:"Gönderim sürüyor",accepted:"API kabul etti",sent:"Gönderildi",delivered:"Teslim edildi",read:"Okundu",failed:"Hata",unknown:"Sonuç belirsiz"};
async function request<T>(path:string,body?:unknown):Promise<T>{
  const r=await fetch(API+path,{credentials:"include",cache:"no-store",...(body?{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)}:{})});
  const data=await r.json().catch(()=>({}));
  if(!r.ok)throw Error(data.error||"İşlem başarısız");
  return data as T;
}
const date=(v:string)=>new Date(v).toLocaleString("tr-TR",{dateStyle:"short",timeStyle:"short"});
export default function AdminWhatsAppInbox(){
  const qc=useQueryClient();
  const [selected,setSelected]=useState("");
  const [search,setSearch]=useState("");
  const [draft,setDraft]=useState("");
  const [busy,setBusy]=useState(false);
  const [checking,setChecking]=useState(false);
  const [error,setError]=useState("");
  const [checkResult,setCheckResult]=useState("");
  const connection=useQuery({queryKey:[API,"connection"],queryFn:()=>request<Connection>("/connection"),retry:false});
  const conversations=useQuery({queryKey:[API,"conversations"],queryFn:()=>request<{conversations:Conversation[]}>("/conversations"),refetchInterval:5000,retry:false});
  const messages=useQuery({queryKey:[API,"messages",selected],queryFn:()=>request<{messages:Message[]}>("/messages?contact="+encodeURIComponent(selected)),enabled:!!selected,refetchInterval:4000,retry:false});
  const rows=conversations.data?.conversations||[];
  const active=rows.find(x=>x.contact_id===selected);
  const list=rows.filter(x=>(x.contact_id+" "+(x.name||"")+" "+x.body).toLocaleLowerCase("tr").includes(search.toLocaleLowerCase("tr")));
  const canReply=!!active?.canReply&&!!active.last_inbound&&Date.now()-Date.parse(active.last_inbound)<86400000&&!!connection.data?.configured&&!conversations.isError;
  async function send(){
    if(!canReply||busy||!draft.trim())return;
    if(!window.confirm("Bu mesaj seçili müşteriye WhatsApp üzerinden gönderilecek. Onaylıyor musunuz?"))return;
    setBusy(true);setError("");
    try{
      await request("/reply",{contact:selected,text:draft.trim(),requestId:crypto.randomUUID()});
      setDraft("");
    }catch(e){setError(e instanceof Error?e.message:"Gönderim sonucu belirsiz");}
    finally{setBusy(false);void qc.invalidateQueries({queryKey:[API,"messages",selected]});void qc.invalidateQueries({queryKey:[API,"conversations"]});}
  }
  async function check(){
    setChecking(true);setCheckResult("");setError("");
    try{const r=await request<{ok:boolean;phone:string;name:string}>("/check",{});setCheckResult("Meta erişimi doğrulandı: "+r.name+" "+r.phone);}
    catch(e){setError(e instanceof Error?e.message:"Bağlantı hatası");}
    finally{setChecking(false);}
  }
  const problem=error||[connection.error,conversations.error,messages.error].find(Boolean)?.message;
  return <section className="space-y-4 p-4 sm:p-6">
    <div className="rounded-xl border bg-background p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 font-semibold"><Settings2 className="h-5 w-5"/> Meta bağlantısı</h2>
        <div className="flex gap-2"><Button variant="outline" size="sm" onClick={()=>void qc.invalidateQueries({queryKey:[API]})}><RefreshCw className="mr-2 h-4 w-4"/>Yenile</Button><Button size="sm" variant="outline" disabled={checking||!connection.data?.phoneId} onClick={()=>void check()}> {checking?"Kontrol ediliyor":"API bağlantısını kontrol et"}</Button></div>
      </div>
      <p className="mt-2 text-sm text-muted-foreground">{connection.isLoading?"Yükleniyor":connection.data?.configured?"Sunucu ayarları mevcut. Gerçek bağlantı için API kontrolünü yapın.":"Sunucu ayarları tamamlanmadı."}</p>
      {connection.data&&<div className="mt-2 space-y-1 text-xs break-all"><p>Phone Number ID: {connection.data.phoneId||"Tanımlanmadı"} · {connection.data.version} · PostgreSQL: {connection.data.postgres?"Mevcut":"Yok"}</p><p>Webhook: {connection.data.webhookPath}</p>{!!connection.data.missing.length&&<p>Eksik: {connection.data.missing.join(", ")}</p>}</div>}
      {checkResult&&<p className="mt-2 text-sm text-emerald-600">{checkResult}</p>}
      <p className="mt-2 text-xs text-muted-foreground">Token ve App Secret sadece sunucu ortam değişkenlerinde saklanır. Webhook aboneliği ayrıca Meta'dan açılmalıdır.</p>
    </div>
    {problem&&<div role="alert" className="flex gap-2 rounded-lg border border-red-300 p-3 text-sm text-red-600"><AlertCircle className="h-5 w-5 shrink-0"/>{problem}</div>}
    <div className="grid min-h-[480px] overflow-hidden rounded-xl border bg-background md:grid-cols-[320px_minmax(0,1fr)]">
      <aside className="border-b md:border-b-0 md:border-r">
        <div className="space-y-2 border-b p-3"><h2 className="font-semibold">Gelen kutusu <span className="text-xs text-muted-foreground">({rows.length})</span></h2><Input placeholder="İsim veya mesaj ara" value={search} onChange={e=>setSearch(e.target.value)}/></div>
        <div className="max-h-[520px] overflow-y-auto">
          {conversations.isLoading&&<p className="p-4 text-sm">Yükleniyor...</p>}
          {!conversations.isLoading&&!list.length&&<p className="p-4 text-sm text-muted-foreground">Görüşme bulunamadı. Webhook bağlandıktan sonra gelen mesajlar burada görünür.</p>}
          {list.map(x=><button type="button" disabled={busy} key={x.contact_id} onClick={()=>{setSelected(x.contact_id);setDraft("");setError("");}} className={"block w-full border-b p-3 text-left hover:bg-muted/60 "+(selected===x.contact_id?"bg-muted":"")}><div className="truncate font-medium">{x.name||"+"+x.contact_id}</div><div className="truncate text-xs text-muted-foreground">+{x.contact_id} · {date(x.event_at)}</div><p className="mt-1 truncate text-sm">{x.direction==="out"?"Siz: ":""}{x.body}</p></button>)}
        </div>
      </aside>
      <div className="flex min-w-0 flex-col">
        {!selected?<div className="m-auto p-8 text-center text-muted-foreground"><MessageCircle className="mx-auto mb-2 h-10 w-10"/>Yanıtlamak için bir görüşme seçin.</div>:<>
          <div className="border-b p-4"><h2 className="font-semibold">{active?.name||"+"+selected}</h2><p className="text-xs text-muted-foreground">{canReply?"24 saatlik yanıt penceresi açık":"Serbest yanıt kapalı veya bağlantı eksik"}</p></div>
          <div className="flex-1 space-y-3 overflow-y-auto bg-muted/20 p-4 max-h-[520px]">
            {messages.isLoading&&<p className="text-sm">Mesajlar yükleniyor...</p>}
            {messages.data?.messages.map(m=><div key={m.id} className={"flex "+(m.direction==="out"?"justify-end":"justify-start")}><div className={"max-w-[85%] rounded-xl border px-3 py-2 "+(m.direction==="out"?"bg-emerald-50 text-emerald-950":"bg-background")}><p className="whitespace-pre-wrap break-words text-sm">{m.body}</p><p className="mt-1 text-right text-[11px] opacity-70">{date(m.event_at)} · {statusLabel[m.status]||m.status}</p>{m.error_code&&<p className="text-xs text-red-600">{m.error_code}</p>}</div></div>)}
          </div>
          <div className="space-y-2 border-t p-3">
            {!canReply&&<p className="text-xs text-muted-foreground">Müşterinin son mesajından itibaren 24 saat içinde serbest yanıt gönderilebilir. Dışında mevcut kampanya/şablon kuralları geçerlidir.</p>}
            <textarea className="min-h-20 w-full rounded-md border bg-background p-3 text-sm" value={draft} maxLength={4096} disabled={!canReply||busy} onChange={e=>setDraft(e.target.value)} placeholder="Mesajınızı yazın..."/>
            <div className="flex justify-end"><Button disabled={!canReply||busy||!draft.trim()} onClick={()=>void send()}><Send className="mr-2 h-4 w-4"/>{busy?"Gönderiliyor":"Gönder"}</Button></div>
          </div>
        </>}
      </div>
    </div>
    <p className="text-xs text-muted-foreground">İlk sürüm: metin yanıtı, gelen medya türlerinin metin göstergesi ve son 200 mesaj/görüşme. Eski sohbetler otomatik aktarılmaz; yapay zekâ ve medya indirme henüz etkin değildir.</p>
  </section>;
}
