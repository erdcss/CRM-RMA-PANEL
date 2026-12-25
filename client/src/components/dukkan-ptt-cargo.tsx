import {useCallback,useEffect,useMemo,useState,type ReactNode} from "react";
import {Ban,Package,Plus,Printer,RefreshCw,RotateCcw,Save,Search,Settings2,Truck} from "lucide-react";
import {TURKEY_PROVINCES} from "@shared/turkey-freight-regions";
import {regionSearch} from "@shared/freight-areas";
import {printPttLabels,type PttLabel} from "@/lib/ptt-label";

type Sender={name:string;address:string;city:string;district:string;phone:string;email:string;postalCode:string};
type Settings={configured:boolean;encryptionReady:boolean;environment?:"test"|"production";codReady?:boolean;remaining?:number;customerId?:string;rangeStart?:string;rangeEnd?:string;nextBarcode?:string;postalCheque?:string;paymentCode?:string;sender?:Sender|null};
type Tracking={found:boolean;message:string;deliveredTo:string;movements:Array<{action:string;center:string;date:string}>};
type Shipment=PttLabel&{id:string;orderId:string|null;status:"pending"|"created"|"failed"|"unknown"|"cancelled";message:string;tracking:Tracking|null;trackedAt:string|null;createdAt:string;trackingUrl:string};
type Order={id:string;orderNumber:string;company:string;recipient:string;phone:string;email:string;city:string;district:string;address:string;createdAt:string;shipments:number};
const field="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm font-normal outline-none focus:border-sky-400 disabled:bg-slate-50";
const button="inline-flex items-center justify-center gap-2 rounded-xl bg-[#122a51] px-4 py-2.5 text-sm font-bold text-white disabled:opacity-40";
const outline="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#dbe5f1] bg-white px-2.5 py-2 text-xs font-semibold text-[#174777] hover:bg-sky-50 disabled:opacity-40";
const states:Record<Shipment["status"],[string,string]>={
 created:["PTT'ye kaydedildi","bg-emerald-50 text-emerald-700"],failed:["Hata","bg-red-50 text-red-700"],unknown:["Doğrulanamadı","bg-amber-50 text-amber-800"],
 pending:["Gönderiliyor","bg-sky-50 text-sky-700"],cancelled:["İptal","bg-slate-100 text-slate-500"]
};
async function request(path:string,method="GET",body?:unknown){
 const r=await fetch(path,{method,credentials:"include",cache:"no-store",...(body===undefined?{}:{headers:{"Content-Type":"application/json"},body:JSON.stringify(body)})});
 const data=await r.json().catch(()=>({}));if(!r.ok)throw Error(data.error||"PTT işlemi tamamlanamadı.");return data;
}
const newKey=()=>crypto.randomUUID();
const number=(v:string)=>Number(v.replace(",","."));
function Field({label,hint,wide,children}:{label:string;hint?:string;wide?:boolean;children:ReactNode}){return <label className={"block text-xs font-bold "+(wide?"sm:col-span-2":"")}>{label}{children}{hint&&<span className="mt-1 block font-normal text-slate-500">{hint}</span>}</label>;}
function Region({city,district,onChange}:{city:string;district:string;onChange:(city:string,district:string)=>void}){
 const same=(a:string,b:string)=>regionSearch(a.trim())===regionSearch(b.trim());
 const province=TURKEY_PROVINCES.find(p=>same(p.name,city)),town=province?.districts.find(x=>same(x.name,district));
 // Keep an address value that is not in the list visible instead of silently dropping it.
 return <><Field label="İl"><select required className={field} value={province?.name??city} onChange={e=>onChange(e.target.value,"")}><option value="">İl seçin</option>{city&&!province&&<option value={city}>{city}</option>}{TURKEY_PROVINCES.map(p=><option key={p.id}>{p.name}</option>)}</select></Field>
 <Field label="İlçe"><select required className={field} value={town?.name??district} disabled={!city} onChange={e=>onChange(province?.name??city,e.target.value)}><option value="">İlçe seçin</option>{district&&!town&&<option value={district}>{district}</option>}{province?.districts.map(x=><option key={x.id}>{x.name}</option>)}</select></Field></>;
}

const emptySender:Sender={name:"",address:"",city:"",district:"",phone:"",email:"",postalCode:""};
function SettingsForm({base,settings,onSaved}:{base:string;settings:Settings;onSaved:()=>Promise<void>}){
 const initial=()=>({environment:settings.environment??"test",customerId:settings.customerId??"",password:"",rangeStart:settings.rangeStart??"",rangeEnd:settings.rangeEnd??"",nextBarcode:settings.nextBarcode??"",postalCheque:settings.postalCheque??"",paymentCode:settings.paymentCode??"",sender:settings.sender??emptySender});
 const [form,setForm]=useState(initial),[busy,setBusy]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState("");
 const put=(patch:Partial<ReturnType<typeof initial>>)=>setForm(old=>({...old,...patch}));
 const sender=(patch:Partial<Sender>)=>setForm(old=>({...old,sender:{...old.sender,...patch}}));
 const run=async(work:()=>Promise<string>)=>{if(busy)return;setBusy(true);setError("");setNotice("");try{setNotice(await work());}catch(e){setError((e as Error).message);}finally{setBusy(false);}};
 const save=()=>{
  if(form.environment==="production"&&settings.environment!=="production"&&!window.confirm("Canlı ortama geçiyorsunuz. Bundan sonra oluşturulan gönderiler gerçek PTT gönderisi olur. Devam edilsin mi?"))return;
  void run(async()=>{await request(base+"/settings","PUT",{...form,password:form.password||undefined,nextBarcode:form.nextBarcode||undefined,sender:form.sender.name.trim()?form.sender:null});put({password:""});await onSaved();return "PTT ayarları kaydedildi.";});
 };
 return <form className="space-y-5" autoComplete="off" onSubmit={e=>{e.preventDefault();save();}}>
  {!settings.encryptionReady&&<p role="alert" className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">Şifreyi güvenle saklamak için sunucuda PAYMENT_SETTINGS_ENCRYPTION_KEY tanımlı olmalı. Tanımlanana kadar ayarlar kaydedilemez.</p>}
  <fieldset className="rounded-2xl border bg-slate-50 p-4"><legend className="px-1 text-sm font-black">PTT hesap bilgileri</legend><div className="grid gap-3 sm:grid-cols-2">
   <Field label="Çalışma ortamı" hint="Test ortamında gerçek gönderi oluşmaz."><select className={field} value={form.environment} onChange={e=>put({environment:e.target.value as "test"|"production"})}><option value="test">Test</option><option value="production">Canlı</option></select></Field>
   <Field label="Müşteri numarası"><input required className={field} inputMode="numeric" pattern="[0-9]{9,10}" title="9 veya 10 haneli müşteri numarası" value={form.customerId} onChange={e=>put({customerId:e.target.value.trim()})}/></Field>
   <Field label="Web servis şifresi" hint={settings.configured?"Şifre kayıtlı. Değiştirmeyecekseniz boş bırakın.":"PTT'nin entegrasyon mailindeki şifre."}><input required={!settings.configured} type="password" autoComplete="new-password" className={field} value={form.password} onChange={e=>put({password:e.target.value})}/></Field>
   <Field label="Taşıma ücreti ödeme şekli" hint="PTT sözleşmenize göre seçin."><select className={field} value={form.paymentCode} onChange={e=>put({paymentCode:e.target.value})}><option value="">Belirtme</option><option value="MH">Mahsup (cari)</option><option value="N">Nakit</option><option value="UA">Ücreti alıcıdan</option></select></Field>
   <Field label="Posta Çeki hesap no" hint="Yalnız kapıda ödemeli gönderi için gerekir."><input className={field} inputMode="numeric" pattern="[0-9]{0,8}" value={form.postalCheque} onChange={e=>put({postalCheque:e.target.value.trim()})}/></Field>
  </div></fieldset>
  <fieldset className="rounded-2xl border bg-slate-50 p-4"><legend className="px-1 text-sm font-black">Barkod aralığı</legend><div className="grid gap-3 sm:grid-cols-3">
   {([["rangeStart","Başlangıç","PTT'nin yazdığı gibi, sondaki X ile girebilirsiniz."],["rangeEnd","Bitiş",""],["nextBarcode","Sıradaki barkod","Boşsa aralığın başından başlar."]] as const).map(([key,label,hint])=><Field key={key} label={label} hint={hint}><input required={key!=="nextBarcode"} className={field+" tabular-nums"} pattern="[0-9]{12}[xX]?" title="12 haneli barkod numarası" value={form[key]} onChange={e=>put({[key]:e.target.value.replace(/\s/g,"")})}/></Field>)}
  </div></fieldset>
  <fieldset className="rounded-2xl border bg-slate-50 p-4"><legend className="px-1 text-sm font-black">Gönderici bilgileri</legend><p className="mb-3 text-xs text-slate-500">Etikette ve PTT kaydında görünür. Firma adı boşsa PTT'de kayıtlı hesap sahibi kullanılır.</p><div className="grid gap-3 sm:grid-cols-2">
   <Field label="Firma adı"><input className={field} maxLength={100} value={form.sender.name} onChange={e=>sender({name:e.target.value})}/></Field>
   {form.sender.name.trim()&&<><Field label="Telefon"><input required className={field} inputMode="tel" maxLength={20} value={form.sender.phone} onChange={e=>sender({phone:e.target.value})}/></Field>
   <Field label="Adres" wide><input required className={field} maxLength={255} value={form.sender.address} onChange={e=>sender({address:e.target.value})}/></Field>
   <Region city={form.sender.city} district={form.sender.district} onChange={(city,district)=>sender({city,district})}/>
   <Field label="E-posta"><input type="email" className={field} maxLength={100} value={form.sender.email} onChange={e=>sender({email:e.target.value})}/></Field>
   <Field label="Posta kodu"><input className={field} maxLength={10} value={form.sender.postalCode} onChange={e=>sender({postalCode:e.target.value})}/></Field></>}
  </div></fieldset>
  {error&&<p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}{notice&&<p role="status" className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}
  <div className="flex flex-wrap gap-2"><button className={button} disabled={busy||!settings.encryptionReady}><Save size={16}/> {busy?"Bekleyin...":"Ayarları kaydet"}</button>
  {settings.configured&&<button type="button" className={outline+" px-4 text-sm"} disabled={busy} onClick={()=>void run(async()=>{const r=await request(base+"/settings/test","POST");return (r.environment==="production"?"Canlı":"Test")+" ortamından yanıt geldi. PTT'nin mesajı: "+r.message;})}><RefreshCw size={15}/> Kayıtlı ayarlarla PTT'yi sorgula</button>}</div>
 </form>;
}

const emptyForm={orderId:"",orderNumber:"",existing:0,recipient:"",phone:"",email:"",city:"",district:"",address:"",parcels:"1",weight:"",desi:"",cod:""};
function NewShipment({base,settings,isAdmin,onCreated}:{base:string;settings:Settings;isAdmin:boolean;onCreated:(rows:Shipment[])=>void}){
 const [form,setForm]=useState({...emptyForm}),[key,setKey]=useState(newKey),[orders,setOrders]=useState<Order[]>([]),[query,setQuery]=useState(""),[busy,setBusy]=useState(false),[error,setError]=useState(""),[ordersError,setOrdersError]=useState("");
 const put=(patch:Partial<typeof emptyForm>)=>setForm(old=>({...old,...patch}));
 useEffect(()=>{if(!isAdmin)return;let alive=true;const timer=setTimeout(()=>{request(base+"/orders?q="+encodeURIComponent(query)).then(r=>{if(alive){setOrders(r);setOrdersError("");}}).catch(e=>{if(alive)setOrdersError(e.message);});},query?300:0);return()=>{alive=false;clearTimeout(timer);};},[base,query,isAdmin]);
 const pick=(o:Order)=>{setForm({...emptyForm,orderId:o.id,orderNumber:o.orderNumber,existing:o.shipments,recipient:o.recipient,phone:o.phone,email:o.email,city:o.city,district:o.district,address:o.address});setKey(newKey());setError("");};
 const submit=async()=>{
  if(busy)return;
  if(form.existing&&!window.confirm(form.orderNumber+" siparişi için zaten "+form.existing+" PTT gönderisi var. Ek gönderi oluşturulsun mu?"))return;
  setBusy(true);setError("");
  try{
   const rows=await request(base+"/shipments","POST",{requestKey:key,orderId:form.orderId||undefined,allowExtra:form.existing>0,recipient:form.recipient,phone:form.phone,email:form.email,city:form.city,district:form.district,address:form.address,parcels:Number(form.parcels),weightGrams:Math.round(number(form.weight)*1000),desi:number(form.desi),codAmount:form.cod?number(form.cod):0});
   setForm({...emptyForm});setKey(newKey());onCreated(rows);
  }catch(e){setError((e as Error).message);}finally{setBusy(false);}
 };
 return <div className={"grid gap-5 "+(isAdmin?"xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]":"")}>
  {isAdmin&&<div className="min-w-0"><h3 className="mb-2 text-sm font-black">Kargo bekleyen B2B siparişleri</h3><div className="flex items-center gap-2"><Search size={17}/><input aria-label="Sipariş ara" className={field+" mt-0"} placeholder="Sipariş no, firma veya alıcı ara..." value={query} onChange={e=>setQuery(e.target.value)}/></div>
   {ordersError&&<p role="alert" className="mt-2 text-xs text-red-700">{ordersError}</p>}
   <div className="mt-2 max-h-[520px] space-y-2 overflow-y-auto">{orders.map(o=><button type="button" key={o.id} disabled={busy} aria-pressed={form.orderId===o.id} onClick={()=>pick(o)} className={"block w-full rounded-xl border p-3 text-left text-xs "+(form.orderId===o.id?"border-sky-500 bg-sky-50":"border-[#e4edf7] hover:bg-slate-50")}><span className="flex justify-between gap-2 font-bold"><span className="break-all">{o.orderNumber||"Sipariş"}</span><span className="shrink-0 font-normal text-slate-500">{new Date(o.createdAt).toLocaleDateString("tr-TR")}</span></span><span className="mt-1 block">{o.company||o.recipient}</span><span className="block text-slate-500">{[o.district,o.city].filter(Boolean).join(" / ")}</span>{o.shipments>0&&<span className="mt-1 inline-block rounded-full bg-emerald-50 px-2 py-0.5 font-semibold text-emerald-700">{o.shipments} PTT gönderisi var</span>}</button>)}{!orders.length&&!ordersError&&<p className="rounded-xl border p-5 text-center text-xs text-slate-500">Ödemesi onaylı kargo siparişi bulunamadı.</p>}</div></div>}
  <form className="min-w-0 rounded-2xl border bg-slate-50 p-4" onSubmit={e=>{e.preventDefault();void submit();}}>
   <div className="mb-3 flex items-center justify-between gap-2"><h3 className="text-sm font-black">{form.orderId?"Sipariş "+form.orderNumber:"Elle gönderi girişi"}</h3>{form.orderId&&<button type="button" className={outline} onClick={()=>{setForm({...emptyForm});setKey(newKey());}}>Seçimi kaldır</button>}</div>
   <div className="grid gap-3 sm:grid-cols-2">
    <Field label="Alıcı"><input required minLength={5} maxLength={100} className={field} value={form.recipient} onChange={e=>put({recipient:e.target.value})}/></Field>
    <Field label="Telefon"><input required inputMode="tel" className={field} value={form.phone} onChange={e=>put({phone:e.target.value})}/></Field>
    <Region city={form.city} district={form.district} onChange={(city,district)=>put({city,district})}/>
    <Field label="Adres" wide><textarea required minLength={5} maxLength={255} rows={2} className={field} value={form.address} onChange={e=>put({address:e.target.value})}/></Field>
    <Field label="Koli sayısı" hint="Her koli için ayrı barkod oluşur."><input required type="number" min={1} max={20} className={field} value={form.parcels} onChange={e=>put({parcels:e.target.value})}/></Field>
    <Field label="E-posta"><input type="email" className={field} value={form.email} onChange={e=>put({email:e.target.value})}/></Field>
    <Field label="Koli başına ağırlık (kg)"><input required inputMode="decimal" pattern="[0-9]+([.,][0-9]{1,3})?" title="Örnek: 2,5" className={field} value={form.weight} onChange={e=>put({weight:e.target.value})}/></Field>
    <Field label="Koli başına desi" hint="En × boy × yükseklik (cm) ÷ 3000"><input required inputMode="decimal" pattern="[0-9]+([.,][0-9]{1,2})?" title="Örnek: 4,5" className={field} value={form.desi} onChange={e=>put({desi:e.target.value})}/></Field>
    {settings.codReady&&<Field label="Kapıda ödeme tutarı (TL)" hint="Tahsilat yoksa boş bırakın."><input inputMode="decimal" pattern="[0-9]+([.,][0-9]{1,2})?" className={field} value={form.cod} onChange={e=>put({cod:e.target.value})}/></Field>}
   </div>
   {error&&<p role="alert" className="mt-3 rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}
   <button className={button+" mt-4"} disabled={busy}><Truck size={16}/> {busy?"PTT'ye gönderiliyor...":settings.environment==="production"?"PTT gönderisi oluştur":"Test gönderisi oluştur"}</button>
  </form></div>;
}

function ShipmentList({base,version,canWrite,reload}:{base:string;version:number;canWrite:boolean;reload:()=>void}){
 const [rows,setRows]=useState<Shipment[]>([]),[query,setQuery]=useState(""),[loading,setLoading]=useState(true),[busy,setBusy]=useState(""),[error,setError]=useState(""),[open,setOpen]=useState("");
 useEffect(()=>{let alive=true;const timer=setTimeout(()=>{request(base+"/shipments?q="+encodeURIComponent(query)).then(r=>{if(alive){setRows(r);setError("");}}).catch(e=>{if(alive)setError(e.message);}).finally(()=>{if(alive)setLoading(false);});},query?300:0);return()=>{alive=false;clearTimeout(timer);};},[base,query,version]);
 const act=async(row:Shipment,path:string,body?:unknown)=>{if(busy)return;setBusy(row.id);setError("");try{const next=await request(base+"/shipments/"+row.id+"/"+path,"POST",body??{});setRows(old=>old.map(r=>r.id===row.id?next:r));if(path==="track")setOpen(row.id);if(path==="cancel")reload();}catch(e){setError((e as Error).message);reload();}finally{setBusy("");}};
 return <><div className="mb-3 flex items-center gap-2"><Search size={18}/><input aria-label="Gönderi ara" className={field+" mt-0"} placeholder="Barkod, sipariş no, alıcı, telefon veya il ara..." value={query} onChange={e=>setQuery(e.target.value)}/></div>
  {error&&<p role="alert" className="mb-3 rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}
  <div className="space-y-2">{rows.map(r=>{const [text,tone]=states[r.status],last=r.tracking?.movements.at(-1),delivered=r.tracking?.deliveredTo;return <article key={r.id} className="rounded-xl border border-[#e4edf7] p-3 text-xs">
   <div className="flex flex-wrap items-start justify-between gap-3"><div className="min-w-0"><p className="flex flex-wrap items-center gap-2"><b className="text-sm tabular-nums">{r.barcode}</b><span className={"rounded-full px-2 py-1 font-semibold "+tone}>{text}</span>{r.environment!=="production"&&<span className="rounded-full bg-violet-50 px-2 py-1 font-semibold text-violet-700">Test</span>}{delivered&&<span className="rounded-full bg-emerald-600 px-2 py-1 font-semibold text-white">Teslim edildi</span>}</p>
    <p className="mt-1.5 font-bold">{r.recipient} <span className="font-normal text-slate-500">· {r.district} / {r.city}</span></p><p className="text-slate-500">{[r.orderNumber||"Elle giriş","Koli "+r.parcelNo+"/"+r.parcelCount,r.weightGrams&&(r.weightGrams/1000).toLocaleString("tr-TR")+" kg",r.desi&&r.desi.toLocaleString("tr-TR")+" desi",new Date(r.createdAt).toLocaleString("tr-TR")].filter(Boolean).join(" · ")}</p>
    {(r.status==="failed"||r.status==="unknown")&&<p className={"mt-1 "+(r.status==="failed"?"text-red-700":"text-amber-800")}>{r.message}</p>}{last&&<p className="mt-1 text-[#174777]">Son hareket: {[last.action,last.center,last.date].filter(Boolean).join(" · ")}</p>}</div>
   <div className="flex flex-wrap gap-1.5">
    {r.status==="created"&&<button type="button" className={outline} onClick={()=>void printPttLabels([r]).catch(e=>setError(e.message))}><Printer size={13}/> Etiket</button>}
    {["created","unknown"].includes(r.status)&&canWrite&&<button type="button" className={outline} disabled={!!busy} onClick={()=>void act(r,"track")}><RefreshCw size={13}/> {busy===r.id?"Bekleyin...":"Takip sorgula"}</button>}
    {canWrite&&["failed","unknown"].includes(r.status)&&<button type="button" className={outline} disabled={!!busy} onClick={()=>void act(r,"retry")}><RotateCcw size={13}/> Tekrar dene</button>}
    {canWrite&&r.status==="failed"&&<button type="button" className={outline} disabled={!!busy} onClick={()=>void act(r,"retry",{newBarcode:true})}><Package size={13}/> Yeni barkodla dene</button>}
    {canWrite&&["created","failed","unknown"].includes(r.status)&&!delivered&&<button type="button" className={outline+" text-red-700"} disabled={!!busy} onClick={()=>{if(window.confirm(r.barcode+" barkodlu gönderi iptal edilsin mi? Koliyi PTT teslim aldıysa iptal edilemez."))void act(r,"cancel");}}><Ban size={13}/> İptal</button>}
   </div></div>
   {open===r.id&&r.tracking&&<div className="mt-3 rounded-lg bg-slate-50 p-3">{r.tracking.movements.length?<ol className="space-y-1">{r.tracking.movements.map((m,i)=><li key={i}><b>{m.action}</b> {[m.center,m.date].filter(Boolean).join(" · ")}</li>)}</ol>:<p>PTT'de henüz hareket yok.{r.tracking.message&&" PTT'nin mesajı: "+r.tracking.message}</p>}<a className="mt-2 inline-block font-semibold text-sky-700 underline" href={r.trackingUrl} target="_blank" rel="noreferrer">PTT takip sayfasını aç</a></div>}
  </article>;})}{!rows.length&&!error&&<p className="rounded-xl border p-8 text-center text-sm text-slate-500">{loading?"Gönderiler yükleniyor...":query?"Aramanızla eşleşen gönderi yok.":"Henüz PTT gönderisi oluşturulmadı."}</p>}</div></>;
}

type View="list"|"new"|"settings";
export function DukkanPttCargo({base,canManage,canWrite,isAdmin}:{base:string;canManage:boolean;canWrite:boolean;isAdmin:boolean}){
 const root=base+"/ptt",[settings,setSettings]=useState<Settings|null>(null),[view,setView]=useState<View>("list"),[version,setVersion]=useState(0),[error,setError]=useState(""),[created,setCreated]=useState<Shipment[]>([]);
 const load=useCallback(async()=>{const r:Settings=await request(root+"/settings");setSettings(r);return r;},[root]);
 useEffect(()=>{let alive=true;load().then(r=>{if(alive&&!r.configured&&canManage)setView("settings");}).catch(e=>{if(alive)setError(e.message);});return()=>{alive=false;};},[load,canManage]);
 const reload=useCallback(()=>setVersion(v=>v+1),[]);
 const printable=useMemo(()=>created.filter(r=>r.status==="created"),[created]);
 const tabs:Array<[View,string,typeof Truck]>=[["list","Gönderiler",Package],...(canWrite&&settings?.configured?[["new","Yeni gönderi",Plus] as [View,string,typeof Truck]]:[]),...(canManage?[["settings","PTT Ayarları",Settings2] as [View,string,typeof Truck]]:[])];
 return <section className="rounded-[24px] border border-[#e6edf6] bg-white p-5 text-[#142b4e] shadow-sm">
  <div className="mb-5 flex flex-wrap items-center justify-between gap-3"><div><p className="text-[11px] font-bold uppercase tracking-widest text-sky-700">Lojistik Yönetimi</p><h2 className="mt-1 flex items-center gap-2 text-xl font-black"><Truck size={22}/> Kargo · PTT</h2><p className="text-xs text-slate-500">PTT gönderisi oluşturun, etiket yazdırın ve kargoyu takip edin.</p></div>
   {settings?.configured&&<div className="flex flex-wrap gap-2 text-xs font-semibold"><span className={"rounded-full px-3 py-1.5 "+(settings.environment==="production"?"bg-emerald-50 text-emerald-700":"bg-violet-50 text-violet-700")}>{settings.environment==="production"?"Canlı ortam":"Test ortamı"}</span><span className="rounded-full bg-slate-100 px-3 py-1.5 text-slate-600">{(settings.remaining??0).toLocaleString("tr-TR")} barkod kaldı</span></div>}</div>
  <div role="tablist" aria-label="PTT Kargo" className="mb-5 flex flex-wrap gap-2">{tabs.map(([key,label,Icon])=><button key={key} type="button" role="tab" aria-selected={view===key} onClick={()=>setView(key)} className={"inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold "+(view===key?"bg-[#122a51] text-white":"bg-slate-100 text-slate-600 hover:bg-slate-200")}><Icon size={15}/> {label}</button>)}</div>
  {error&&<p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}
  {settings&&!settings.configured&&view==="list"&&<p className="mb-3 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">{canManage?"Gönderi oluşturmak için önce PTT Ayarları bölümünü doldurun.":"PTT ayarları henüz girilmemiş. Mağaza yöneticinizden girmesini isteyin."}</p>}
  {created.length>0&&view==="list"&&<div role="status" className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-sky-50 p-3 text-sm"><span>{created.length} koliden {printable.length} tanesi PTT'ye kaydedildi.</span>{printable.length>0&&<button type="button" className={outline} onClick={()=>void printPttLabels(printable).catch(e=>setError(e.message))}><Printer size={14}/> {printable.length>1?"Etiketleri yazdır":"Etiketi yazdır"}</button>}</div>}
  {settings&&view==="settings"&&<SettingsForm key={root} base={root} settings={settings} onSaved={async()=>{await load();}}/>}
  {settings&&view==="new"&&<NewShipment base={root} settings={settings} isAdmin={isAdmin} onCreated={rows=>{setCreated(rows);reload();setView("list");void load().catch(()=>undefined);}}/>}
  {view==="list"&&<ShipmentList base={root} version={version} canWrite={canWrite} reload={reload}/>}
 </section>;
}
