import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertCircle, MessageCircle, RefreshCw, Send, Settings2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {toast} from "@/hooks/use-toast";

const API="/api/admin/b2b-whatsapp-inbox";
type Conversation={contact_id:string;name:string|null;body:string;direction:string;event_at:string;last_inbound:string|null;canReply:boolean;stage:string;label:string;note:string};
type Message={id:string;direction:string;kind:string;body:string;event_at:string;status:string;error_code:string|null;product_id?:string|null};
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
  const [productPicker,setProductPicker]=useState(false);
  const [productSearch,setProductSearch]=useState("");
  const [aiBusy,setAiBusy]=useState(false);
  const [filter,setFilter]=useState("all");
  const [stage,setStage]=useState("open");
  const [label,setLabel]=useState("");
  const [note,setNote]=useState("");
  const [saving,setSaving]=useState(false);
  const [saved,setSaved]=useState("");
  const end=useRef<HTMLDivElement>(null);
  const sendingRef=useRef(false);
  const inboundSeen=useRef<Map<string,string>|null>(null);
  const [search,setSearch]=useState("");
  const [draft,setDraft]=useState("");
  const [busy,setBusy]=useState(false);
  const [checking,setChecking]=useState(false);
  const [error,setError]=useState("");
  const [checkResult,setCheckResult]=useState("");
  const connection=useQuery({queryKey:[API,"connection"],queryFn:()=>request<Connection>("/connection"),retry:false});
  const conversations=useQuery({queryKey:[API,"conversations"],queryFn:()=>request<{conversations:Conversation[]}>("/conversations"),refetchInterval:5000,retry:false});
  const messages=useQuery({queryKey:[API,"messages",selected],queryFn:()=>request<{messages:Message[]}>("/messages?contact="+encodeURIComponent(selected)),enabled:!!selected,refetchInterval:4000,retry:false});
  const products=useQuery({queryKey:[API,"products",productSearch],queryFn:()=>request<{products:{id:string;name:string;sku:string;stock:number;url:string;hasImage:boolean}[]}>("/products?q="+encodeURIComponent(productSearch)),enabled:productPicker,retry:false});
  const rows=conversations.data?.conversations||[];
  useEffect(()=>{
    if(!conversations.data)return;
    const previous=inboundSeen.current;const next=new Map<string,string>(previous||[]);let count=0;
    for(const row of conversations.data.conversations){if(row.last_inbound){const old=previous?.get(row.contact_id);if(previous&&(!old||Date.parse(row.last_inbound)>Date.parse(old)))count++;next.set(row.contact_id,row.last_inbound);}}
    inboundSeen.current=next;
    if(count)toast({title:"Yeni WhatsApp mesajı",description:count+" görüşmede yeni müşteri mesajı var."});
  },[conversations.data]);
  const active=rows.find(x=>x.contact_id===selected);
  const list=rows.filter(x=>(filter==="all"|| (filter==="reply"?x.canReply:x.stage===filter))&&(x.contact_id+" "+(x.name||"")+" "+x.body+" "+(x.label||"")).toLocaleLowerCase("tr").includes(search.toLocaleLowerCase("tr")));
  const lastMessage=messages.data?.messages[messages.data.messages.length-1]?.id;
  useEffect(()=>{end.current?.scrollIntoView({block:"nearest"});},[selected,lastMessage]);
  function selectContact(x:Conversation){setProductPicker(false);setSelected(x.contact_id);setDraft("");setError("");setSaved("");setStage(x.stage||"open");setLabel(x.label||"");setNote(x.note||"");}
  async function saveContact(){
    if(!selected||saving)return;
    setSaving(true);setError("");setSaved("");
    try{await request("/contact",{contact:selected,stage,label,note});setSaved("Müşteri bilgileri kaydedildi");void qc.invalidateQueries({queryKey:[API,"conversations"]});}
    catch(e){setError(e instanceof Error?e.message:"Kayıt hatası");}
    finally{setSaving(false);}
  }
  const canReply=!!active?.canReply&&!!active.last_inbound&&Date.now()-Date.parse(active.last_inbound)<86400000&&!!connection.data?.configured&&!conversations.isError;
  async function send(){
    if(!canReply||busy||aiBusy||sendingRef.current||!draft.trim())return;
    sendingRef.current=true;
    setBusy(true);setError("");
    try{
      await request("/reply",{contact:selected,text:draft.trim(),requestId:crypto.randomUUID()});
      setDraft("");
    }catch(e){const detail=e instanceof Error?e.message:"Gönderim sonucu belirsiz";setError(detail);toast({title:"Mesaj gönderilemedi",description:detail,variant:"destructive"});}
    finally{sendingRef.current=false;setBusy(false);void qc.invalidateQueries({queryKey:[API,"messages",selected]});void qc.invalidateQueries({queryKey:[API,"conversations"]});}
  }
  async function sendProduct(productId:string){
    if(!canReply||busy||aiBusy||sendingRef.current)return;
    sendingRef.current=true;
    setBusy(true);setError("");
    try{await request("/reply",{contact:selected,productId,requestId:crypto.randomUUID()});setProductPicker(false);}
    catch(e){const detail=e instanceof Error?e.message:"Ürün gönderilemedi";setError(detail);toast({title:"Ürün kartı gönderilemedi",description:detail,variant:"destructive"});}
    finally{sendingRef.current=false;setBusy(false);void qc.invalidateQueries({queryKey:[API,"messages",selected]});void qc.invalidateQueries({queryKey:[API,"conversations"]});}
  }
  async function aiDraft(){
    if(!canReply||busy||aiBusy)return;
    setAiBusy(true);setError("");
    try{const x=await request<{text:string;handoff:boolean}>("/ai-draft",{contact:selected});setDraft(x.text);if(x.handoff)setSaved("Yetkili yanıtı önerildi");}
    catch(e){setError(e instanceof Error?e.message:"AI taslağı oluşturulamadı");}
    finally{setAiBusy(false);}
  }
  async function check(){
    setChecking(true);setCheckResult("");setError("");
    try{const r=await request<{ok:boolean;phone:string;name:string}>("/check",{});setCheckResult("Meta erişimi doğrulandı: "+r.name+" "+r.phone);}
    catch(e){setError(e instanceof Error?e.message:"Bağlantı hatası");}
    finally{setChecking(false);}
  }
  const problem=error||[connection.error,conversations.error,messages.error].find(Boolean)?.message;
  return <section className="space-y-4 p-4 sm:p-6">
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {[["Görüşmeler",rows.length],["Yanıt süresi açık",rows.filter(x=>x.canReply).length],["Beklemede",rows.filter(x=>x.stage==="waiting").length],["Çözüldü",rows.filter(x=>x.stage==="resolved").length]].map(([label,value])=><div key={label} className="rounded-2xl border bg-background p-4 shadow-sm"><p className="text-xs font-medium text-muted-foreground">{label}</p><p className="mt-2 text-3xl font-bold tabular-nums">{conversations.isError?"—":value}</p></div>)}
    </div>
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
    <div className="grid min-h-[480px] overflow-hidden rounded-xl border bg-background md:grid-cols-[minmax(230px,300px)_minmax(0,1fr)] xl:grid-cols-[300px_minmax(0,1fr)_280px]">
      <aside className="border-b md:border-b-0 md:border-r">
        <div className="space-y-2 border-b p-3"><h2 className="font-semibold">Gelen kutusu <span className="text-xs text-muted-foreground">({rows.length})</span></h2><Input placeholder="İsim, telefon veya etiket ara" value={search} onChange={e=>setSearch(e.target.value)}/><select aria-label="Görüşme filtresi" className="w-full rounded-md border bg-background p-2 text-sm" value={filter} onChange={e=>setFilter(e.target.value)}><option value="all">Tüm görüşmeler</option><option value="open">Açık</option><option value="reply">24 saat içinde yanıtlanabilir</option><option value="waiting">Beklemede</option><option value="resolved">Çözüldü</option></select></div>
        <div className="max-h-[520px] overflow-y-auto">
          {conversations.isLoading&&<p className="p-4 text-sm">Yükleniyor...</p>}
          {!conversations.isLoading&&!list.length&&<p className="p-4 text-sm text-muted-foreground">Görüşme bulunamadı. Webhook bağlandıktan sonra gelen mesajlar burada görünür.</p>}
          {list.map(x=><button type="button" disabled={busy||saving||aiBusy} key={x.contact_id} onClick={()=>selectContact(x)} className={"block w-full border-b p-3 text-left hover:bg-muted/60 "+(selected===x.contact_id?"bg-muted":"")}><div className="truncate font-medium">{x.name||"+"+x.contact_id}</div><div className="truncate text-xs text-muted-foreground">+{x.contact_id} · {date(x.event_at)}</div><p className="mt-1 truncate text-sm">{x.direction==="out"?"Siz: ":""}{x.body}</p><div className="mt-2 flex gap-1 flex-wrap"><span className="rounded-full bg-muted px-2 py-0.5 text-[10px]">{x.stage==="resolved"?"Çözüldü":x.stage==="waiting"?"Beklemede":"Açık"}</span>{x.label&&<span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] text-amber-900">{x.label}</span>}</div></button>)}
        </div>
      </aside>
      <div className="flex min-w-0 flex-col">
        {!selected?<div className="m-auto p-8 text-center text-muted-foreground"><MessageCircle className="mx-auto mb-2 h-10 w-10"/>Yanıtlamak için bir görüşme seçin.</div>:<>
          <div className="border-b p-4"><h2 className="font-semibold">{active?.name||"+"+selected}</h2><p className="text-xs text-muted-foreground">{canReply?"24 saatlik yanıt penceresi açık":"Serbest yanıt kapalı veya bağlantı eksik"}</p></div>
          <div className="flex-1 min-h-[300px] space-y-3 overflow-y-auto bg-[#f0f3ef] dark:bg-muted/20 p-4 max-h-[560px]">
            {messages.isLoading&&<p className="text-sm">Mesajlar yükleniyor...</p>}
            {messages.data?.messages.map(m=><div key={m.id} className={"flex "+(m.direction==="out"?"justify-end":"justify-start")}><div className={"max-w-[85%] rounded-xl border px-3 py-2 "+(m.direction==="out"?"bg-emerald-50 text-emerald-950":"bg-background")}>{m.kind==="product_card"&&m.product_id&&<img src={API+"/product-image/"+encodeURIComponent(m.product_id)} alt="Ürün görseli" className="mb-2 max-h-60 w-full rounded-lg bg-white object-contain" loading="lazy" onError={e=>{e.currentTarget.style.display="none";}}/>}<p className="whitespace-pre-wrap break-words text-sm">{m.body}</p>{m.kind==="product_card"&&m.body.split("\n").some(x=>/^https:\/\/b2b\.ecalisgan\.com\/urun\//.test(x))&&<a className="mt-2 block rounded-md border border-emerald-500 px-3 py-2 text-center text-sm font-medium" href={m.body.split("\n").find(x=>/^https:\/\/b2b\.ecalisgan\.com\/urun\//.test(x))} target="_blank" rel="noreferrer">Ürünü incele</a>}<p className="mt-1 text-right text-[11px] opacity-70">{date(m.event_at)} · {statusLabel[m.status]||m.status}</p>{m.error_code&&<p className="text-xs text-red-600">{m.error_code}</p>}</div></div>)}
            <div ref={end}/>
          </div>
          <div className="space-y-2 border-t p-3">
            {!canReply&&<p className="text-xs text-muted-foreground">Müşterinin son mesajından itibaren 24 saat içinde serbest yanıt gönderilebilir. Dışında mevcut kampanya/şablon kuralları geçerlidir.</p>}
            <div className="flex flex-wrap gap-1">{["Merhaba, Çalışkan B2B’ye hoş geldiniz. Nasıl yardımcı olabiliriz?","İlgilendiğiniz ürünün adını veya kodunu paylaşabilir misiniz?","Talebinizi kontrol edip size dönüş sağlayacağız."].map((t,i)=><Button key={t} size="sm" variant="outline" disabled={!canReply||busy} onClick={()=>setDraft(t)}>{["Karşılama","Ürün bilgisi","Geri dönüş"][i]}</Button>)}</div>
            <div className="flex flex-wrap gap-2"><Button variant="outline" size="sm" disabled={!canReply||busy||aiBusy} onClick={()=>void aiDraft()}>{aiBusy?"AI hazırlanıyor...":"AI cevap hazırla"}</Button><Button variant="outline" size="sm" disabled={!canReply||busy||aiBusy} onClick={()=>setProductPicker(!productPicker)}>Ürün kartı ekle</Button></div>
            {productPicker&&<div className="rounded-xl border p-3 space-y-2"><Input value={productSearch} onChange={e=>setProductSearch(e.target.value)} placeholder="Ürün adı veya kodu"/>{products.isLoading?<p>Yükleniyor...</p>:products.isError?<p className="text-sm text-red-600">{products.error?.message}</p>:<div className="max-h-52 overflow-y-auto space-y-2">{products.data?.products.map(x=><div key={x.id} className="flex flex-wrap justify-between items-center gap-2 border-b pb-2"><div className="flex min-w-0 flex-1 items-center gap-3">{x.hasImage?<img src={API+"/product-image/"+encodeURIComponent(x.id)} alt="" className="h-14 w-14 shrink-0 rounded-lg border bg-white object-contain" loading="lazy" onError={e=>{e.currentTarget.style.visibility="hidden";}}/>:<span className="grid h-14 w-14 shrink-0 place-items-center rounded-lg border text-[10px] text-muted-foreground">Görsel yok</span>}<div className="min-w-0"><p className="text-sm font-medium">{x.name}</p><p className="text-xs text-muted-foreground">{x.sku} · {x.stock>0?"Stokta":"Stok yok"}</p><a className="text-xs underline" href={x.url} target="_blank" rel="noreferrer">Ürünü aç</a></div></div><Button size="sm" disabled={busy||!canReply||aiBusy} onClick={()=>void sendProduct(x.id)}>Kartı gönder</Button></div>)}</div>}<p className="text-xs text-muted-foreground">Görselsiz ürün kartı: ürün adı, stok durumu ve Ürünü incele bağlantı butonu gönderilir. Görsel yalnızca seçim listesinde önizleme olarak gösterilir. Fiyat için bayi girişi gerekir.</p></div>}
            <textarea className="min-h-20 w-full rounded-md border bg-background p-3 text-sm" value={draft} maxLength={4096} disabled={!canReply||busy} onChange={e=>setDraft(e.target.value)} placeholder="Mesajınızı yazın..."/>
            <div className="flex justify-end"><Button disabled={!canReply||busy||!draft.trim()} onClick={()=>void send()}><Send className="mr-2 h-4 w-4"/>{busy?"Gönderiliyor":"Gönder"}</Button></div>
          </div>
        </>}
      </div>
      <aside className="border-t bg-background p-4 md:col-span-2 xl:col-span-1 xl:border-l xl:border-t-0">
        <h2 className="font-semibold">Müşteri kartı</h2>
        {!selected?<p className="mt-3 text-sm text-muted-foreground">Bir görüşme seçerek müşteri bilgilerini düzenleyin.</p>:<div className="mt-4 space-y-3">
          <div className="rounded-xl bg-muted/50 p-3"><p className="font-semibold break-words">{active?.name||"WhatsApp müşterisi"}</p><p className="text-xs text-muted-foreground">+{selected}</p></div>
          <label className="block text-xs font-medium">Görüşme durumu<select className="mt-1 w-full rounded-md border bg-background p-2 text-sm" value={stage} onChange={e=>setStage(e.target.value)}><option value="open">Açık</option><option value="waiting">Beklemede</option><option value="resolved">Çözüldü</option></select></label>
          <label className="block text-xs font-medium">Etiket<Input className="mt-1" maxLength={60} value={label} onChange={e=>setLabel(e.target.value)} placeholder="Örn. Toptan müşteri"/></label>
          <label className="block text-xs font-medium">Dahili not<textarea className="mt-1 min-h-28 w-full rounded-md border bg-background p-2 text-sm" maxLength={2000} value={note} onChange={e=>setNote(e.target.value)} placeholder="Müşteriye gönderilmez"/></label>
          <Button className="w-full" variant="outline" disabled={saving} onClick={()=>void saveContact()}>{saving?"Kaydediliyor":"Müşteri kartını kaydet"}</Button>
          {saved&&<p role="status" className="text-xs text-emerald-600">{saved}</p>}
          <p className="text-xs text-muted-foreground">Notlar yalnızca yetkili yöneticiler içindir. Hassas bilgi eklemeyin.</p>
        </div>}
      </aside>
    </div>
    <p className="text-xs text-muted-foreground">Son 200 mesaj/görüşme. Ürün kartı ve AI taslağı desteklenir. Eski sohbetler otomatik aktarılmaz; gelen medya indirme bu sürümde yoktur.</p>
  </section>;
}
