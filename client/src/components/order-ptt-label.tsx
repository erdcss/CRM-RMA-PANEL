import {useEffect,useRef,useState} from "react";
import {Printer,Truck} from "lucide-react";
import {Button} from "@/components/ui/button";
import {printPttLabels,type PttLabel} from "@/lib/ptt-label";

type Parcel=PttLabel&{id:string;status:"pending"|"created"|"failed"|"unknown"|"cancelled";message:string;tracking:{deliveredTo:string;movements:{action:string;center:string;date:string}[]}|null};
type State={configured:boolean;environment?:"test"|"production";eligible?:boolean;parcels?:number|null;buyerPays?:boolean;shipments?:Parcel[]};
async function api(path:string,body?:unknown){
 const r=await fetch(path,{credentials:"include",cache:"no-store",...(body===undefined?{}:{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)})});
 const data=await r.json().catch(()=>({}));if(!r.ok)throw Error(data.error||"PTT işlemi tamamlanamadı.");return data;
}
const field="mt-1 w-full rounded-lg border border-[#dbe5f0] bg-white px-3 py-2 text-sm font-normal";
const number=(v:string)=>v.trim()?Number(v.replace(",",".")):null;
/** One click: assigns the PTT barcode, registers the parcel at PTT and prints its label. */
export function OrderPttLabel({storeId,orderId,printNow=false}:{storeId?:string;orderId:string;printNow?:boolean}){
 const [base,setBase]=useState(""),[state,setState]=useState<State|null>(null),[parcels,setParcels]=useState("1"),[weight,setWeight]=useState(""),[desi,setDesi]=useState(""),[busy,setBusy]=useState(false),[error,setError]=useState(""),started=useRef(false);
 useEffect(()=>{let alive=true;setState(null);setError("");started.current=false;void(async()=>{
  const ids=storeId?[storeId]:(await api("/api/dukkan/stores") as {id:string|number}[]).map(s=>String(s.id));
  let found:State={configured:false},path="";
  for(const id of ids){path="/api/dukkan/stores/"+encodeURIComponent(id)+"/ptt/orders/"+encodeURIComponent(orderId)+"/label";found=await api(path);if(found.configured)break;}
  if(alive){setBase(path);setState(found);setParcels(String(found.shipments?.length||found.parcels||1));}
 })().catch(e=>{if(alive)setError(e.message);});return()=>{alive=false;};},[storeId,orderId]);
 const rows=state?.shipments||[],ready=rows.length>0&&rows.every(r=>r.status==="created"),registered=rows.some(r=>["created","unknown","pending"].includes(r.status));
 const print=async()=>{
  if(busy||!state)return;setBusy(true);setError("");
  try{
   let list=rows;
   if(!ready){
    const count=Number(parcels);if(!Number.isInteger(count)||count<1||count>20)throw Error("Koli sayısı 1 ile 20 arasında olmalıdır.");
    const kg=number(weight),size=number(desi);if((kg!==null&&!(kg>0))||(size!==null&&!(size>0)))throw Error("Ağırlık ve desi sayı olmalıdır.");
    list=await api(base,{parcels:count,weightGrams:kg===null?null:Math.round(kg*1000),desi:size});setState(old=>old&&{...old,shipments:list});
   }
   const good=list.filter(r=>r.status==="created");
   if(good.length<list.length)setError(list.filter(r=>r.status!=="created").map(r=>r.barcode+": "+(r.status==="pending"?"PTT'ye gönderiliyor, birazdan tekrar deneyin.":r.message)).join(" "));
   // A partly registered order is not printed, so that no parcel leaves without its label.
   else await printPttLabels(good);
  }catch(e){setError((e as Error).message);}finally{setBusy(false);}
 };
 useEffect(()=>{if(printNow&&state?.configured&&!started.current){started.current=true;void print();}},[printNow,state]);// eslint-disable-line react-hooks/exhaustive-deps
 return <section className="space-y-3 rounded-xl border border-[#dce7f4] bg-white p-4 text-[#18385b]">
  <div className="flex flex-wrap items-center justify-between gap-3"><div><h3 className="flex items-center gap-2 font-bold"><Truck size={18}/> PTT Kargo Etiketi{state?.environment==="test"&&<span className="rounded-full bg-violet-50 px-2 py-1 text-xs font-semibold text-violet-700">Test ortamı</span>}</h3>
   <p className="text-xs text-slate-500">{ready?"Barkod atandı ve PTT'ye kaydedildi. Etiketi istediğiniz kadar yeniden yazdırabilirsiniz.":"Yazdır'a basınca barkod otomatik atanır, bilgiler PTT'ye iletilir ve 100 × 150 mm etiket yazdırılır."}</p></div>
   {state?.configured&&<Button type="button" disabled={busy||(!ready&&!state.eligible)} onClick={()=>void print()}><Printer className="mr-2 h-4 w-4"/>{busy?"Hazırlanıyor…":rows.length>1||Number(parcels)>1?"PTT Etiketlerini Yazdır":"PTT Etiketi Yazdır"}</Button>}</div>
  {!state&&!error&&<p className="text-xs">PTT bilgileri yükleniyor…</p>}
  {state&&!state.configured&&<p className="rounded-lg bg-amber-50 p-3 text-xs text-amber-900">Önce Çalışkan Dükkan › Lojistik › Kargo bölümünden PTT ayarlarını girin.</p>}
  {state?.configured&&!state.eligible&&!ready&&<p className="rounded-lg bg-amber-50 p-3 text-xs text-amber-900">Etiket, ödemesi onaylanan ve iptal edilmemiş kargo siparişlerinde oluşturulur.</p>}
  {state?.configured&&state.eligible&&!registered&&<div className="grid gap-3 sm:grid-cols-3">
   <label className="text-xs font-bold">Koli sayısı<input type="number" min={1} max={20} className={field} value={parcels} disabled={busy} onChange={e=>setParcels(e.target.value)}/></label>
   <label className="text-xs font-bold">Koli ağırlığı (kg, isteğe bağlı)<input inputMode="decimal" className={field} value={weight} disabled={busy} onChange={e=>setWeight(e.target.value)}/></label>
   <label className="text-xs font-bold">Koli desisi (isteğe bağlı)<input inputMode="decimal" className={field} value={desi} disabled={busy} onChange={e=>setDesi(e.target.value)}/></label></div>}
  {state?.configured&&!rows.length&&<p className="text-xs text-slate-600">Taşıma ücreti: <b>{state.buyerPays?"alıcıdan alınacak":"alıcıdan alınmayacak"}</b></p>}
  {rows.length>0&&<ul className="space-y-1 text-xs">{rows.map(r=>{const last=r.tracking?.movements.at(-1);return <li key={r.id} className="flex flex-wrap items-center gap-2"><b className="tabular-nums">{r.barcode}</b><span>Koli {r.parcelNo}/{r.parcelCount}</span><span className={r.status==="created"?"text-emerald-700":r.status==="failed"?"text-red-700":"text-amber-800"}>{{created:"PTT'ye kaydedildi",failed:"PTT reddetti",unknown:"Doğrulanamadı",pending:"Gönderiliyor",cancelled:"İptal"}[r.status]}</span>{r.buyerPays&&<span>Ücret alıcıdan</span>}{last&&<span className="text-slate-500">{[last.action,last.center,last.date].filter(Boolean).join(" · ")}</span>}</li>;})}</ul>}
  {error&&<p role="alert" className="rounded-lg bg-red-50 p-3 text-xs text-red-700">{error}</p>}
 </section>;
}
