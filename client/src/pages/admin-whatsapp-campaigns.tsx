import {loadB2BHomepageCategories,findB2BCategoryCard,b2bCategoryHref,b2bSubcategoryHref,type B2BHomepageCategories} from "@/lib/b2b-categories";
import {fileToCompressedDataUrl} from "@/lib/compress-image";
import {useEffect,useState} from "react";
import {AlertCircle,CheckCircle2,ClipboardCopy,Loader2,Megaphone,RefreshCw,Send,XCircle} from "lucide-react";
import {Button} from "@/components/ui/button";
import {useCaliskanConfirm} from "@/components/caliskan-confirm";
import {Input} from "@/components/ui/input";
import AdminWhatsAppInbox from "./admin-whatsapp-inbox";
import WhatsAppAutomations from "./admin-whatsapp-automations";
import {WhatsAppProfile,WhatsAppTemplates} from "./admin-whatsapp-workspace";
import WhatsAppCustomers from "./admin-whatsapp-customers";

type Campaign={
  id:number;title:string;template_name:string;language:string;segment:string;
  status:string;created_at:string;recipients:number;accepted:number;delivered:number;read:number;failed:number;
  errors?:{count:number;reason:string}[];
};
type Overview={
  connected:boolean;readyForWelcome:boolean;missing:string[];welcomeTemplate?:string;
  audience:{total:number;pending:number;approved:number};
  welcome:Array<{status:string;count:number}>;campaigns:Campaign[];
};
const API="/api/admin/b2b-whatsapp-marketing";
async function request<T>(path:string,method="GET",body?:unknown):Promise<T>{
  const response=await fetch(API+path,{
    method,credentials:"include",cache:"no-store",
    headers:body?{"Content-Type":"application/json"}:{},
    body:body?JSON.stringify(body):undefined
  });
  const data=await response.json().catch(()=>({}));
  if(!response.ok)throw Error(data.error||"İşlem gerçekleştirilemedi");
  return data as T;
}
const names:Record<string,string>={
  draft:"Taslak",running:"Gönderiliyor",completed:"Tamamlandı",cancelled:"İptal",
  pending:"Sırada",accepted:"API kabul etti",sent:"Gönderildi",
  delivered:"Teslim edildi",read:"Okundu",failed:"Hata",expired:"Süresi doldu",skipped:"Atlandı"
};
const segments:Record<string,string>={all:"Tüm izinli firmalar",pending:"Başvurusu bekleyenler",approved:"Onaylanan firmalar",selected:"Seçilen firmalar"};

type Health={status:string;problems:{entity:string;code:number|null;description:string;solution:string}[]};
function MetaHealth(){
  const [health,setHealth]=useState<Health|null>(null);
  const [error,setError]=useState("");
  useEffect(()=>{request<Health>("/health").then(setHealth).catch(e=>setError(e instanceof Error?e.message:"Meta durumu alınamadı."));},[]);
  if(error)return <p className="text-xs text-muted-foreground">{error}</p>;
  if(!health)return null;
  const label:Record<string,string>={AVAILABLE:"Gönderime açık",LIMITED:"Sınırlı",BLOCKED:"Engelli"};
  return <div className="rounded-xl border p-4 text-xs">
    <div>Meta gönderim durumu: <b>{label[health.status]||"Bilinmiyor"}</b></div>
    {health.problems.map((p,i)=><p key={i} className="mt-2 text-destructive">{p.entity}{p.code?" · "+p.code:""}: {p.description}{p.solution?" "+p.solution:""}</p>)}
  </div>;
}
function CampaignPanel(){
  const [data,setData]=useState<Overview|null>(null);
  const [loading,setLoading]=useState(true);
  const [busy,setBusy]=useState(false);
  const {confirm,confirmation}=useCaliskanConfirm();
  const [error,setError]=useState("");
  const [success,setSuccess]=useState("");
  const [title,setTitle]=useState("");
  const [templateName,setTemplateName]=useState("");
  const [approvedTemplates,setApprovedTemplates]=useState<{name:string;language:string;category:string;sendable:boolean;reason?:string;welcomeEligible:boolean;body:string;count:number;image:boolean;slots:{label:string;max:number}[]}[]>([]);
  const [welcomeDraft,setWelcomeDraft]=useState("");
  const [values,setValues]=useState<string[]>([]);
  const [activeSlot,setActiveSlot]=useState(0);
  const [imageData,setImageData]=useState("");
  const [imageProductId,setImageProductId]=useState("");
  const [imageBusy,setImageBusy]=useState(false);
  const [tree,setTree]=useState<B2BHomepageCategories|null>(null);
  const [category,setCategory]=useState("");
  const [subcategory,setSubcategory]=useState("");
  const [productSearch,setProductSearch]=useState("");
  const [products,setProducts]=useState<{id:string;name:string;sku:string;url:string;hasImage:boolean}[]>([]);
  const [catalogError,setCatalogError]=useState("");
  const [productLoading,setProductLoading]=useState(false);
  const [templateError,setTemplateError]=useState("");
  const [templateLoading,setTemplateLoading]=useState(false);
  const [language,setLanguage]=useState("tr");
  const [segment,setSegment]=useState("all");
  const selectedTemplate=approvedTemplates.find(x=>x.sendable&&x.name===templateName&&x.language===language);
  const templateWarning=!selectedTemplate?"":selectedTemplate.name==="hello_world"?"hello_world Meta'nın örnek şablonudur; gerçek işletme numarasından gönderimi Meta reddedebilir.":selectedTemplate.category==="UTILITY"?"Bu bir bilgilendirme (Utility) şablonudur. Metnin seçtiğiniz hedef kitlenin tamamı için doğru olduğundan emin olun.":"";
  useEffect(()=>{void loadB2BHomepageCategories().then(setTree).catch(()=>setCatalogError("Kategoriler alınamadı."));},[]);
  useEffect(()=>{let live=true;const timer=window.setTimeout(()=>{setProductLoading(true);void fetch("/api/admin/b2b-whatsapp-inbox/products?q="+encodeURIComponent(productSearch),{credentials:"include",cache:"no-store"}).then(async r=>{const d=await r.json();if(!r.ok)throw Error(d.error||"Ürünler alınamadı.");if(live)setProducts(d.products||[]);}).catch(e=>{if(live)setCatalogError(e.message);}).finally(()=>{if(live)setProductLoading(false);});},250);return()=>{live=false;window.clearTimeout(timer);};},[productSearch]);
  const insert=(text:string)=>setValues(old=>old.map((v,i)=>i===activeSlot?[v,text].filter(Boolean).join(" ").slice(0,selectedTemplate?.slots[i]?.max??700):v));
  async function saveWelcome(){
    if(!welcomeDraft||busy)return;
    if(!await confirm("Seçilen onaylı tanıtım şablonu, otomasyon açıksa sıradaki izinli başvurulara gönderilebilir.","Tanıtım şablonunu kaydet","Onayla"))return;
    setBusy(true);setError("");setSuccess("");
    try{await request("/welcome-template","PUT",{name:welcomeDraft});setSuccess("Tanıtım şablonu kaydedildi.");await reload();}catch(e){setError(e instanceof Error?e.message:"Şablon kaydedilemedi");}finally{setBusy(false);}
  }
  async function uploadImage(file?:File){
    if(!file)return;setImageBusy(true);setError("");
    try{if(!["image/jpeg","image/png","image/webp"].includes(file.type))throw Error("JPG, PNG veya WebP seçin.");const data=await fileToCompressedDataUrl(file);if(data.length>2500000)throw Error("Görsel çok büyük.");setImageData(data);setImageProductId("");}catch(e){setError(e instanceof Error?e.message:"Görsel hazırlanamadı.");}finally{setImageBusy(false);}
  }
  async function reload(){
    try{setData(await request<Overview>("/overview"));setError("");}
    catch(e){setError(e instanceof Error?e.message:"Bağlantı hatası");}
    finally{setLoading(false);}
  }
  async function loadTemplates(){
    setTemplateLoading(true);setTemplateError("");
    try{const response=await fetch(API+"/templates",{credentials:"include",cache:"no-store"});const data=await response.json();if(!response.ok)throw Error(data.error||"Şablonlar alınamadı");setApprovedTemplates(data.templates||[]);if(data.hasMore)setTemplateError("İlk 100 şablon listeleniyor.");}
    catch(e){setTemplateError(e instanceof Error?e.message:"Şablonlar alınamadı");setApprovedTemplates([]);}
    finally{setTemplateLoading(false);}
  }
  useEffect(()=>{void reload();void loadTemplates();const interval=window.setInterval(()=>{void reload();},30000);return ()=>window.clearInterval(interval);},[]);
  async function create(){
    if(busy)return;
    setBusy(true);setError("");setSuccess("");
    try{
      await request("/campaigns","POST",{title,templateName,language,segment,values,imageData,imageProductId});
      setSuccess("Kampanya taslağı kaydedildi. Meta onaylı şablon kullanılmalı.");
      setTitle("");setTemplateName("");setValues([]);setImageData("");setImageProductId("");
      await reload();
    }catch(e){setError(e instanceof Error?e.message:"Kayıt hatası");}
    finally{setBusy(false);}
  }
  async function action(id:number,type:"launch"|"cancel"){
    if(busy)return;
    if(type==="launch"&&!await confirm("Bu kampanya Meta üzerinden izinli firmalara gerçek ücretli WhatsApp şablon mesajları gönderebilir.","Toplu mesaj gönderimi","Gönderimi başlat"))return;
    setBusy(true);setError("");setSuccess("");
    try{
      const r=await request<{ok:boolean;queued?:number}>("/campaigns/"+id+"/"+type,"POST",{});
      setSuccess(type==="launch"?"Kampanya başlatıldı: "+(r.queued||0)+" izinli alıcı sıraya alındı.":"Kampanya durduruldu; daha önce gönderilen mesajlar geri alınamaz.");
      await reload();
    }catch(e){setError(e instanceof Error?e.message:"İşlem hatası");}
    finally{setBusy(false);}
  }
  const audience=data?.audience||{total:0,pending:0,approved:0};
  const welcome=data?.welcome||[];
  const welcomeCount=(statuses:string[])=>welcome.filter(x=>statuses.includes(x.status)).reduce((n,x)=>n+x.count,0);
  const example="Çalışkan B2B'ye hoş geldiniz! Başvurunuzu aldık. Toptan ürünler, fırsatlar ve kampanyalar için b2b.ecalisgan.com adresini ziyaret edebilirsiniz. Mesajları durdurmak için DUR yazın.";
  return <div className="h-full overflow-y-auto bg-muted/20">{confirmation}
    <div className="mx-auto max-w-6xl space-y-5 p-4 sm:p-7">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-black"><Megaphone className="h-7 w-7"/> WhatsApp Toplu Mesaj</h1>
          <p className="mt-2 text-sm text-muted-foreground">Başvuru sonrası tanıtım ve Meta onaylı şablonlarla toplu kampanya bildirimi.</p>
        </div>
        <Button variant="outline" onClick={()=>void reload()} disabled={loading}><RefreshCw className="mr-2 h-4 w-4"/>Yenile</Button>
      </div>
      <div className={"rounded-xl border p-4 "+(data?.readyForWelcome?"bg-emerald-50/50 border-emerald-200":"bg-amber-50/40 border-amber-200")}>
        <div className="flex items-center gap-2 font-bold">
          {data?.readyForWelcome?<CheckCircle2 className="h-5 w-5 text-emerald-700"/>:<AlertCircle className="h-5 w-5 text-amber-700"/>}
          {!data?"Bağlantı durumu kontrol ediliyor":data.readyForWelcome?"WhatsApp tanıtım yapılandırması hazır":data.connected&&!data.missing.length?"Cloud API ayarları mevcut · tanıtım şablonu seçin":"WhatsApp yapılandırması eksik"}
        </div>
        <p className="mt-2 text-sm">Meta'daki gerçek gönderici numara, kalıcı erişim anahtarı, webhook ve onaylı Marketing şablonu olmadan mesaj gönderilmez. Mevcut WhatsApp Business numarası otomatik olarak taşınmaz.</p>
        {data?.missing?.length?<p className="mt-2 break-all text-xs text-muted-foreground">Eksik sunucu ayarları: {data.missing.join(", ")}</p>:null}
      </div>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {[
          ["İzinli firmalar",audience.total],
          ["Bekleyen başvurular",audience.pending],
          ["Onaylı firmalar",audience.approved],
          ["Tanıtım mesajı gönderimi",welcomeCount(["accepted","sent","delivered","read"])]
        ].map(([label,value])=><div key={String(label)} className="rounded-xl border bg-background p-4">
          <p className="text-sm text-muted-foreground">{label}</p>
          <strong className="mt-2 block text-3xl">{value}</strong>
        </div>)}
      </div>
      <section className="rounded-xl border bg-background p-5 space-y-3">
        <h2 className="font-bold text-lg">Başvuru sonrası otomatik tanıtım</h2>
        <p className="text-sm text-muted-foreground">Yeni kayıt sırasında ayrıca WhatsApp pazarlama izni veren firmalar için, yönetici onayını beklemeden, bir defaya mahsus mesaj kuyruğu oluşturulur. Gönderim yalnızca Meta bağlantısı ve onaylı tanıtım şablonu hazırsa gerçekleşir. 72 saati geçen bekleyen tanıtımlar otomatik düşer.</p>
        <div className="grid gap-2 sm:grid-cols-3 text-sm">
          <div className="rounded-lg border p-3">Sırada: <strong>{welcomeCount(["pending","sending"])}</strong></div>
          <div className="rounded-lg border p-3">Teslim: <strong>{welcomeCount(["delivered","read"])}</strong></div>
          <div className="rounded-lg border p-3">Hata: <strong>{welcomeCount(["failed"])}</strong></div>
        </div>
        <div className="rounded-lg bg-muted/40 p-3">
          <p className="text-xs font-semibold mb-2">Meta'da Marketing kategorisinde onaylatılacak örnek tanıtım metni</p>
          <p className="text-sm whitespace-pre-wrap">{example}</p>
          <Button size="sm" className="mt-3" variant="outline" onClick={()=>{void navigator.clipboard.writeText(example);}}>
            <ClipboardCopy className="mr-2 h-4 w-4"/>Metni kopyala
          </Button>
          <p className="mt-2 text-xs text-muted-foreground">Aktif tanıtım şablonu: {data?.welcomeTemplate||"Seçilmedi"}. Meta onayından sonra aşağıdan seçin.</p>
          <div className="mt-3 flex flex-wrap items-center gap-2"><select aria-label="Tanıtım şablonu" className="min-w-0 flex-1 rounded-md border bg-background p-2 text-sm" value={welcomeDraft} onChange={e=>setWelcomeDraft(e.target.value)}><option value="">Onaylı Türkçe tanıtım şablonu seç</option>{approvedTemplates.filter(x=>x.welcomeEligible).map(x=><option key={x.name} value={x.name}>{x.name}</option>)}</select><Button size="sm" disabled={!welcomeDraft||busy} onClick={()=>void saveWelcome()}>Tanıtım şablonunu kaydet</Button><a className="text-sm underline" href="https://business.facebook.com/wa/manage/message-templates" target="_blank" rel="noreferrer">Meta şablonları</a></div>
          {welcomeDraft&&<p className="mt-2 whitespace-pre-wrap text-xs">{approvedTemplates.find(x=>x.name===welcomeDraft&&x.welcomeEligible)?.body}</p>}
        </div>
      </section>
      <section className="rounded-xl border bg-background p-5 space-y-4">
        <div>
          <h2 className="font-bold text-lg">Yeni WhatsApp kampanyası</h2>
          <p className="text-sm text-muted-foreground">Kampanya içeriği önce Meta WhatsApp Manager'da onaylatılmalıdır. Onaylı şablonun metin alanlarını ve varsa görsel başlığını doldurun. Ürün ve kategori bağlantıları, emojiler yalnızca izin verilen değişken alanlarına eklenir.</p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="space-y-1.5 text-sm"><span className="font-semibold">Kampanya adı</span>
            <Input value={title} onChange={e=>setTitle(e.target.value)} maxLength={120} placeholder="Kasım ayı yeni ürün fırsatları"/></label>
          <label className="space-y-1.5 text-sm"><span className="font-semibold">Meta şablon adı</span>
            <select className="h-10 w-full rounded-md border bg-background px-3" value={templateName?templateName+"|"+language:""} onChange={e=>{const [n,l]=e.target.value.split("|");setTemplateName(n||"");setLanguage(l||"tr");setValues(Array(approvedTemplates.find(x=>x.name===n&&x.language===l)?.count||0).fill(""));setActiveSlot(0);setImageData("");setImageProductId("");}}><option value="">{templateLoading?"Yükleniyor...":"Onaylı şablon seç"}</option>{approvedTemplates.map(x=><option key={x.name+"|"+x.language} value={x.name+"|"+x.language} disabled={!x.sendable}>{x.name} ({x.language}){x.sendable?"":" — "+x.reason}</option>)}</select><Button size="sm" variant="outline" type="button" disabled={templateLoading} onClick={()=>void loadTemplates()}>Şablonları yenile</Button>{templateError&&<span className="block text-xs text-muted-foreground">{templateError}</span>}{templateWarning&&<span role="note" className="block text-xs text-amber-700">{templateWarning}</span>}</label>
          <label className="space-y-1.5 text-sm"><span className="font-semibold">Şablon dili</span>
            <Input value={language} readOnly/></label>
          <label className="space-y-1.5 text-sm"><span className="font-semibold">Hedef kitle</span>
            <select className="h-10 w-full rounded-md border bg-background px-3" value={segment} onChange={e=>setSegment(e.target.value)}>
              <option value="all">Tüm izinli firmalar</option>
              <option value="pending">Başvurusu bekleyen izinli firmalar</option>
              <option value="approved">Onaylı izinli firmalar</option>
            </select>
          </label>
        </div>
        {selectedTemplate&&<div className="grid gap-4 lg:grid-cols-2">
          <div className="space-y-3 rounded-xl border p-4">
            <h3 className="font-bold">Kampanya içeriği</h3>
            {values.map((value,i)=><label key={i} className="block space-y-1 text-sm"><span>{selectedTemplate.slots[i]?.label||"Şablon alanı "+(i+1)}</span><Input value={value} onFocus={()=>setActiveSlot(i)} onChange={e=>setValues(old=>old.map((v,j)=>j===i?e.target.value:v))} maxLength={selectedTemplate.slots[i]?.max??700}/></label>)}
            {selectedTemplate.count>0?<><label className="block text-xs font-medium">Eklenecek metin alanı<select className="mt-1 w-full rounded-md border bg-background p-2" value={activeSlot} onChange={e=>setActiveSlot(Number(e.target.value))}>{values.map((_,i)=><option key={i} value={i}>{selectedTemplate.slots[i]?.label||"Alan "+(i+1)}</option>)}</select></label><div className="flex flex-wrap gap-1">{["🔥","🎁","📦","⚡","🛒","✅","⭐","💥","❄️","☕"].map(emoji=><Button key={emoji} size="sm" variant="outline" type="button" onClick={()=>insert(emoji)}>{emoji}</Button>)}</div>
            <div className="space-y-2 rounded-lg border p-3"><p className="font-semibold text-sm">Kategori / alt kategori</p><select aria-label="Ana kategori" value={category} onChange={e=>{setCategory(e.target.value);setSubcategory("");}} className="w-full rounded-md border bg-background p-2 text-sm"><option value="">Kategori seç</option>{tree?.categories.map(c=><option key={c} value={c}>{findB2BCategoryCard(tree,c)?.label||c}</option>)}</select><select aria-label="Alt kategori" value={subcategory} onChange={e=>setSubcategory(e.target.value)} className="w-full rounded-md border bg-background p-2 text-sm"><option value="">Alt kategori seç (isteğe bağlı)</option>{findB2BCategoryCard(tree??undefined,category)?.subcategories?.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select><Button size="sm" disabled={!category} onClick={()=>{const card=findB2BCategoryCard(tree??undefined,category);const child=card?.subcategories?.find(c=>c.id===subcategory);insert((child?.name||card?.label||category)+" https://b2b.ecalisgan.com"+(subcategory?b2bSubcategoryHref(category,subcategory):b2bCategoryHref(category)));}}>Bağlantıyı ekle</Button></div></>:<p className="text-xs text-muted-foreground">Bu şablonun metni sabittir. Emoji, ürün veya kategori bağlantısı eklemek için değişkenli onaylı şablon seçin.</p>}
            {(selectedTemplate.count>0||selectedTemplate.image)&&<div className="space-y-2 rounded-lg border p-3"><p className="font-semibold text-sm">Ürün seç</p><Input value={productSearch} onChange={e=>setProductSearch(e.target.value)} placeholder="Ürün adı / stok kodu"/>{catalogError&&<p className="text-xs text-red-600">{catalogError}</p>}{productLoading?<p className="text-xs">Yükleniyor...</p>:<div className="max-h-52 overflow-y-auto space-y-2">{products.map(p=><div key={p.id} className="flex flex-wrap items-center gap-2 border-b pb-2">{p.hasImage&&<img src={"/api/admin/b2b-whatsapp-inbox/product-image/"+encodeURIComponent(p.id)} className="h-12 w-12 object-contain rounded border" alt=""/>}<span className="min-w-0 flex-1 text-xs">{p.name}</span>{selectedTemplate.count>0&&<Button size="sm" variant="outline" onClick={()=>insert(p.name+" "+p.url)}>Ekle</Button>}{selectedTemplate.image&&p.hasImage&&<Button size="sm" variant="outline" onClick={()=>{setImageProductId(p.id);setImageData("");}}>Görseli seç</Button>}</div>)}</div>}</div>}
            {selectedTemplate.image&&<div className="rounded-lg border p-3 space-y-2"><p className="text-sm font-bold">Kampanya görseli</p><Input type="file" accept="image/jpeg,image/png,image/webp" disabled={imageBusy} onChange={e=>void uploadImage(e.target.files?.[0])}/>{(imageData||imageProductId)&&<Button size="sm" variant="outline" onClick={()=>{setImageData("");setImageProductId("");}}>Görseli kaldır</Button>}</div>}
          </div>
          <div className="rounded-xl border bg-emerald-50 p-4 text-slate-900"><h3 className="mb-3 text-sm font-bold">WhatsApp önizleme</h3><div className="rounded-xl bg-white p-3 shadow-sm">{selectedTemplate.image&&(imageData||imageProductId)?<img className="mb-3 max-h-60 w-full object-contain" src={imageData||"/api/admin/b2b-whatsapp-inbox/product-image/"+encodeURIComponent(imageProductId)} alt="Kampanya görseli"/>:null}<p className="whitespace-pre-wrap break-words text-sm">{selectedTemplate.body.replace(/\{\{(\d+)\}\}/g,(match,n)=>values[Number(n)-1]||match)}</p></div><p className="mt-2 text-xs">Onaylı gövde metni önizlemesi; Meta şablonunun sabit başlık, alt bilgi ve butonları da gönderimde korunur.</p></div>
        </div>}
        <Button disabled={busy||imageBusy||title.trim().length<3||!selectedTemplate||values.some(v=>!v.trim())||Boolean(selectedTemplate?.image&&!imageData&&!imageProductId)} onClick={()=>void create()}>
          {busy?<Loader2 className="mr-2 h-4 w-4 animate-spin"/>:<Megaphone className="mr-2 h-4 w-4"/>}Kampanya taslağı oluştur
        </Button>
      </section>
      {error?<p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</p>:null}
      {success?<p role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{success}</p>:null}
      <section className="rounded-xl border bg-background p-5 space-y-3">
        <MetaHealth/>
        <h2 className="font-bold text-lg">Kampanya geçmişi</h2>
        {loading?<p className="text-sm text-muted-foreground">Yükleniyor…</p>:null}
        {data?.campaigns?.length===0?<p className="text-sm text-muted-foreground">Henüz bir kampanya oluşturulmadı.</p>:null}
        <div className="space-y-3">
          {(data?.campaigns||[]).map(c=><div key={c.id} className="rounded-xl border p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="font-bold">{c.title}</div>
                <p className="text-xs text-muted-foreground">#{c.id} · {c.template_name} · {segments[c.segment]||c.segment} · {new Date(c.created_at).toLocaleString("tr-TR")}</p>
              </div>
              <span className="rounded-md border px-2 py-1 text-xs font-bold">{names[c.status]||c.status}</span>
            </div>
            <div className="mt-3 grid grid-cols-2 gap-2 text-xs sm:grid-cols-5">
              <div>Hedef: <b>{c.recipients}</b></div><div>API kabul: <b>{c.accepted}</b></div>
              <div>Teslim: <b>{c.delivered}</b></div><div>Okundu: <b>{c.read}</b></div><div>Hata: <b>{c.failed}</b></div>
            </div>
            {c.errors?.length?<ul className="mt-3 space-y-1 text-xs text-destructive">{c.errors.map(e=><li key={e.reason}>{e.count} alıcı · {e.reason}</li>)}</ul>:null}
            {["draft","running"].includes(c.status)?<div className="mt-3 flex flex-wrap gap-2">
              {c.status==="draft"?<Button size="sm" disabled={busy||!data?.connected} onClick={()=>void action(c.id,"launch")}>
                <Send className="mr-2 h-4 w-4"/> Gönderimi başlat
              </Button>:null}
              <Button size="sm" variant="outline" disabled={busy} onClick={()=>void action(c.id,"cancel")}>
                <XCircle className="mr-2 h-4 w-4"/> İptal et
              </Button>
            </div>:null}
          </div>)}
        </div>
      </section>
      <p className="text-xs text-muted-foreground">Mesajlar yalnızca açık WhatsApp pazarlama onayı bulunan kayıtlı firmalara gönderilir. WhatsApp Business Platform şablon mesajları için Meta ücretleri uygulanabilir; API kabulü teslimat garantisi değildir.</p>
    </div>
  </div>;
}
export default function AdminWhatsAppCampaigns(){
  const [tab,setTab]=useState<"inbox"|"customers"|"campaigns"|"profile"|"templates"|"automations">("inbox");
  const tabs=[["inbox","Gelen kutusu"],["customers","Müşteriler"],["campaigns","Toplu mesaj"],["templates","Mesaj şablonları"],["profile","Profil ayarları"],["automations","Otomasyonlar"]] as const;
  return <div className="h-full overflow-y-auto bg-muted/20"><header className="border-b bg-background p-4 sm:px-7"><div className="flex flex-wrap items-center justify-between gap-3"><div><div className="mb-2 text-xs font-semibold tracking-widest text-emerald-700 dark:text-emerald-400">ÇALIŞKAN B2B / İLETİŞİM</div><h1 className="text-2xl sm:text-3xl font-black tracking-tight">WhatsApp Merkezi</h1><p className="mt-1 text-sm text-muted-foreground">Müşteri görüşmeleri, kampanyalar ve işletme yönetimi</p></div><span className="rounded-full border px-3 py-1 text-xs font-medium">WhatsApp Cloud API</span></div><nav className="mt-5 flex flex-wrap gap-2" aria-label="WhatsApp merkezi sekmeleri">{tabs.map(([id,label])=><Button key={id} variant={tab===id?"default":"outline"} onClick={()=>setTab(id)}>{label}</Button>)}</nav></header>{tab==="inbox"?<AdminWhatsAppInbox/>:tab==="customers"?<WhatsAppCustomers onDraft={()=>setTab("campaigns")}/>:tab==="campaigns"?<CampaignPanel/>:tab==="templates"?<WhatsAppTemplates/>:tab==="automations"?<WhatsAppAutomations/>:<WhatsAppProfile/>}</div>;
}
