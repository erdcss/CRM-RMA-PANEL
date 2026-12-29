import {useState} from "react";
import {useQuery,useQueryClient} from "@tanstack/react-query";
import {Button} from "@/components/ui/button";
import {Truck,PackageCheck,Ban,Clock3} from "lucide-react";
import {FULFILLMENT_LABELS,allowedFulfillmentTransition,type FulfillmentStatus} from "@shared/b2b-order-fulfillment";
import {OrderShipmentsPanel} from "@/components/order-shipments-panel";
import type {Shipment,ShipmentProgressLine} from "@shared/b2b-order-shipments";
const eventLabels={...FULFILLMENT_LABELS,partially_shipped:"Kısmi sevkiyat"};
type Event={id:string;status:keyof typeof eventLabels;created_at:string;email_state:string;push_state:string;push_sent:number;push_tokens:number;email_error?:string};
type State={status:FulfillmentStatus|null;updatedAt?:string;manageable:boolean;orderStatus:string;events:Event[];lines:ShipmentProgressLine[];shipments:Shipment[]};
const stateLabels:Record<string,string>={pending:"Gönderim bekliyor",retry:"Tekrar denenecek",sent:"Servis kabul etti",partial:"Kısmen gönderildi",failed:"Gönderim başarısız",no_device:"Aktif mobil cihaz yok",no_email:"E-posta adresi yok"};
const date=(value:string)=>new Date(value).toLocaleString("tr-TR");
async function request(path:string,body?:unknown){
 const r=await fetch(path,{credentials:"include",cache:"no-store",...(body===undefined?{}:{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)})});
 const data=await r.json().catch(()=>({}));if(!r.ok)throw Error(data.error||"Sevk durumu kaydedilemedi.");return data;
}
const actions:[FulfillmentStatus,typeof Truck][]=[["preparing",Clock3],["shipped",Truck],["cancelled",Ban]];
export function OrderFulfillmentPanel({orderId}:{orderId:string}){
 const qc=useQueryClient();
 const key=["b2b-fulfillment",orderId];
 const path="/api/admin/orders/"+encodeURIComponent(orderId)+"/fulfillment";
 const q=useQuery<State>({queryKey:key,queryFn:()=>request(path),retry:false,refetchInterval:query=>query.state.data?.events.some(e=>[e.email_state,e.push_state].some(s=>s==="pending"||s==="retry"))?5000:false});
 const [busy,setBusy]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState("");
 const state=q.data;
 const partial=state?.status!=="shipped"&&state?.status!=="cancelled"&&Boolean(state?.shipments.length);
 const send=async(url:string,body:unknown,message:string)=>{
  if(busy)return false;
  setBusy(true);setError("");setNotice("");
  try{
   qc.setQueryData(key,await request(url,body));
   await Promise.all([qc.invalidateQueries({queryKey:["/api/admin/orders"]}),qc.invalidateQueries({queryKey:["/api/admin/orders/detail",orderId]})]);
   setNotice(message);return true;
  }catch(e){setError((e as Error).message);void q.refetch();return false;}finally{setBusy(false);}
 };
 const shipments="/api/admin/orders/"+encodeURIComponent(orderId)+"/shipments";
 const ship=(lines:{line:number;quantity:number}[],note:string)=>send(shipments,{lines,note,expectedShipped:state!.lines.reduce((s,l)=>s+l.shipped,0)},"Sevkiyat kaydedildi. Müşteri bildirimi oluşturuldu.");
 const voidShipment=(id:string)=>{if(window.confirm("Bu sevkiyat kaydı geri alınsın mı? Ürünler yeniden beklemede görünür. Müşteriye daha önce giden bildirim geri çekilmez."))void send(shipments+"/"+encodeURIComponent(id)+"/void",{},"Sevkiyat geri alındı. Ürünler yeniden beklemede.");};
 const change=async(next:FulfillmentStatus)=>{
  if(!state||busy||!state.manageable||!allowedFulfillmentTransition(state.status,next))return;
  const cancel=next==="cancelled";
  if(cancel&&!window.confirm("Siparişi iptal etmek istediğinizden emin misiniz? Müşteriye e-posta ve mobil bildirim gönderilecek. Bu işlem otomatik para iadesi, stok iadesi veya fatura iptali yapmaz."))return;
  if(next==="shipped"&&partial&&!window.confirm("Bekleyen ürünlerin tamamı sevk edilmiş sayılacak. Onaylıyor musunuz?"))return;
  setBusy(true);setError("");setNotice("");
  try{
   const result=await request(path,{status:next,expectedStatus:state.status,confirmCancellation:cancel});
   qc.setQueryData(key,result);
   await Promise.all([qc.invalidateQueries({queryKey:["/api/admin/orders"]}),qc.invalidateQueries({queryKey:["/api/admin/orders/detail",orderId]})]);
   setNotice(result.changed?"Sevk durumu kaydedildi. Müşteri bildirimi oluşturuldu; e-posta ve mobil gönderim durumu aşağıda izlenebilir.":"Sipariş zaten bu durumda.");
  }catch(e){setError((e as Error).message);void q.refetch();}finally{setBusy(false);}
 };
 return <section className="rounded-xl border border-[#dce7f4] bg-white p-4 space-y-3">
  <div className="flex flex-wrap items-center justify-between gap-2"><div><h3 className="flex items-center gap-2 font-bold text-[#18385b]"><Truck size={18}/> Sipariş Sevk Durumu</h3><p className="mt-1 text-xs text-slate-500">Durum değiştiğinde sipariş sahibine otomatik e-posta ve mobil bildirim gönderilir.</p></div>{state&&<span className={"rounded-full border px-3 py-1 text-xs font-bold "+(state.status==="cancelled"?"border-red-200 bg-red-50 text-red-700":state.status==="shipped"?"border-emerald-200 bg-emerald-50 text-emerald-800":"border-sky-200 bg-sky-50 text-sky-800")}>{partial?"Kısmi sevk edildi":state.status?FULFILLMENT_LABELS[state.status]:"Sevk durumu seçilmedi"}</span>}</div>
  {q.isLoading?<p className="text-sm text-slate-500">Sevk bilgileri yükleniyor…</p>:q.isError?<div role="alert" className="text-sm text-red-700">{(q.error as Error).message} <Button size="sm" variant="outline" onClick={()=>void q.refetch()}>Tekrar dene</Button></div>:state&&<>
   <div className="grid gap-2 sm:grid-cols-3">{actions.map(([next,Icon])=><button type="button" key={next} aria-pressed={state.status===next} disabled={busy||!state.manageable||!allowedFulfillmentTransition(state.status,next)||(state.orderStatus==="cancel_requested"&&next!=="cancelled")} onClick={()=>void change(next)} className={"flex items-center justify-center gap-2 rounded-xl border px-3 py-3 text-sm font-bold transition disabled:opacity-50 "+(state.status===next?"border-[#122a51] bg-[#122a51] text-white":next==="cancelled"?"border-red-200 bg-red-50 text-red-700 hover:bg-red-100":"border-[#dce7f4] bg-[#f3f7fc] text-[#18385b] hover:bg-sky-100")}><Icon size={17}/>{next==="shipped"&&state.status!=="shipped"?(partial?"Kalanı sevk et":"Tamamı sevk edildi"):FULFILLMENT_LABELS[next]}</button>)}</div>
   {state.status!=="cancelled"&&<OrderShipmentsPanel lines={state.lines} shipments={state.shipments} busy={busy} open={state.manageable&&state.status!=="shipped"&&state.orderStatus!=="cancel_requested"} onShip={ship} onVoid={voidShipment}/>}
   {!state.manageable&&<p className="text-xs text-slate-500">Lojistik durum değişikliği için doğrulanmış müşteri ödemesi gerekir.</p>}
   {state.status==="cancelled"&&<p className="text-xs text-red-700">Sipariş iptal edildi. Ödeme iadesi, stok iadesi ve fatura işlemleri ayrıca yönetilir.</p>}
   {state.updatedAt&&<p className="text-xs text-slate-500">Son güncelleme: {date(state.updatedAt)}</p>}
   {notice&&<p role="status" className="rounded-lg bg-emerald-50 p-2 text-xs text-emerald-800">{notice}</p>}
   {error&&<p role="alert" className="rounded-lg bg-red-50 p-2 text-xs text-red-700">{error}</p>}
   {!!state.events.length&&<div className="divide-y rounded-xl border border-[#dce7f4]"><div className="p-3 text-xs font-bold text-[#18385b]">Durum ve bildirim geçmişi</div>{state.events.map(event=><div key={event.id} className="flex flex-wrap items-center justify-between gap-2 p-3 text-xs"><div><div className="flex items-center gap-1 font-bold"><PackageCheck size={14}/>{eventLabels[event.status]}</div><span className="text-slate-500">{date(event.created_at)}</span></div><div className="flex flex-wrap gap-2"><span className="rounded-lg bg-slate-100 px-2 py-1">E-posta: {stateLabels[event.email_state]||event.email_state}</span><span className="rounded-lg bg-slate-100 px-2 py-1">Mobil: {stateLabels[event.push_state]||event.push_state}{event.push_sent>0?" · "+event.push_sent+"/"+event.push_tokens:""}</span><span className="rounded-lg bg-emerald-50 px-2 py-1 text-emerald-800">Uygulama içi: Kaydedildi</span></div></div>)}</div>}
  </>}
 </section>;
}
