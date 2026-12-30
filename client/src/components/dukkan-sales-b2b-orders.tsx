import {useEffect,useState,type ReactNode} from "react";
import {useQuery,useQueryClient} from "@tanstack/react-query";
import * as Dialog from "@radix-ui/react-dialog";
import {ClipboardList,Download,FileText,ReceiptText,Truck,X} from "lucide-react";
import {FULFILLMENT_LABELS,fulfillmentStatus} from "@shared/b2b-order-fulfillment";
import {OrderFulfillmentPanel} from "@/components/order-fulfillment-panel";
import {OrderPttLabel} from "@/components/order-ptt-label";
import {DukkanShippingLabelDialog} from "@/components/dukkan-shipping";
export type B2BSalesOrder={id:string;order_number:string|null;customer:string;status:string;payment_method:string;shipping_method?:string|null;total_amount:string|number;created_at:string;fulfillment_status:string|null;shipped_boxes:number;ordered_boxes:number;invoice:{id:string;invoice_no:string;status:string}|null};
const KEY="dukkan-sales-b2b-orders";
export function shipmentBadge(row:{status?:unknown;fulfillment_status?:unknown;shipped_boxes?:number|null},ordered:number){
 const status=fulfillmentStatus(row),sent=Number(row.shipped_boxes||0);
 if(status==="cancelled")return {label:FULFILLMENT_LABELS.cancelled,tone:"border-red-200 bg-red-50 text-red-700"};
 if(status==="shipped")return {label:FULFILLMENT_LABELS.shipped,tone:"border-emerald-200 bg-emerald-50 text-emerald-800"};
 if(sent>0)return {label:"Kısmi sevk · "+sent+"/"+ordered+" koli",tone:"border-sky-200 bg-sky-50 text-sky-800"};
 return status?{label:FULFILLMENT_LABELS[status],tone:"border-amber-200 bg-amber-50 text-amber-800"}:null;
}
const istanbulDay=(value:string)=>new Intl.DateTimeFormat("sv-SE",{timeZone:"Europe/Istanbul",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date(value));
/** Paid B2B orders of the store. Transfers awaiting bank approval are excluded by the API. */
export function useB2BSalesOrders(storeId:string,search:string,refresh:number,enabled:boolean){
 const [term,setTerm]=useState(search.trim());
 useEffect(()=>{const t=setTimeout(()=>setTerm(search.trim()),250);return ()=>clearTimeout(t);},[search]);
 return useQuery<B2BSalesOrder[]>({queryKey:[KEY,storeId,term,refresh],enabled:enabled&&Boolean(storeId),staleTime:0,refetchOnMount:"always",
  // Keep the rows on screen while the same list is refreshed; a new search starts empty.
  placeholderData:(previous,query)=>query?.queryKey[1]===storeId&&query.queryKey[2]===term?previous:undefined,queryFn:async()=>{
  const r=await fetch("/api/dukkan/stores/"+encodeURIComponent(storeId)+"/b2b-orders?q="+encodeURIComponent(term),{credentials:"include",cache:"no-store"});
  const data=await r.json().catch(()=>({}));if(!r.ok)throw Error(data.error||"B2B siparişleri alınamadı.");return data;
 }});
}
type SalesRow=Record<string,any>;
/** One list, newest first: an invoiced order is its invoice row, an uninvoiced one gets a row of its own. */
export function mergeB2BSales<T extends SalesRow>(invoices:T[],orders:B2BSalesOrder[]):SalesRow[]{
 const byId=new Map(orders.map(o=>[String(o.id),o]));
 const rows:SalesRow[]=invoices.map(r=>r.b2b_order_id&&byId.has(String(r.b2b_order_id))?{...r,b2bOrder:byId.get(String(r.b2b_order_id))}:r);
 const open=orders.filter(o=>o.invoice?.status!=="posted").map((o):SalesRow=>({id:"order-"+o.id,_source:"b2b-order",b2bOrder:o,b2b_order_id:o.id,
  invoice_no:o.order_number||"#"+o.id,party_name:o.customer,kind:"sale",grand_total:o.total_amount,issued_at:istanbulDay(o.created_at)}));
 const day=(r:SalesRow)=>String(r.issued_at||"").slice(0,10);
 return [...open,...rows].sort((a,b)=>day(b).localeCompare(day(a)));
}
export function B2BOrderNote({order,invoiced}:{order:B2BSalesOrder;invoiced:boolean}){
 const badge=shipmentBadge(order,order.ordered_boxes);
 return <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] font-normal text-slate-500">
  <span className="rounded border border-sky-200 bg-sky-50 px-1.5 py-0.5 font-bold text-sky-800">B2B</span>
  <span>{order.payment_method==="card"?"Kart":"Havale / EFT"}</span>
  {invoiced&&order.order_number&&<span>{order.order_number}</span>}
  {!invoiced&&<span className="font-semibold text-amber-700">{order.invoice?"Fatura iptal edilmiş":"Faturalanmadı"}</span>}
  {badge?<span className={"rounded-full border px-2 py-0.5 font-bold "+badge.tone}>{badge.label}</span>:<span>Sevk bekliyor</span>}
 </div>;
}
export type B2BOrderAction={type:"fulfillment"|"ptt"|"label"|"freight";orderId:string;orderNumber:string};
const item=(tone:string)=>"inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-bold disabled:opacity-40 "+tone;
/** Menu entries that work on the order itself; invoice entries stay with the invoice row. */
export function B2BOrderMenuItems({order,storeId,invoiced,canInvoice,canShip,navigate,onAction,onError}:{order:B2BSalesOrder;storeId:string;invoiced:boolean;canInvoice:boolean;canShip:boolean;navigate:(path:string)=>void;onAction:(action:B2BOrderAction)=>void;onError:(message:string)=>void}){
 const cancelled=fulfillmentStatus(order)==="cancelled",number=order.order_number||"#"+order.id,go=(values:Record<string,string>)=>navigate("/dukkan?"+new URLSearchParams(values).toString());
 const pdf=async()=>{
  try{
   const r=await fetch("/api/admin/orders/"+encodeURIComponent(order.id)+"/pdf-link",{method:"POST",credentials:"include",headers:{"Content-Type":"application/json"},body:JSON.stringify({variant:"standard"})});
   const data=await r.json().catch(()=>({}));if(!r.ok)throw Error(data.error||"Sipariş PDF'i hazırlanamadı.");
   const target=new URL(data.url);
   if(target.protocol!=="https:"||target.hostname!=="admin.ecalisgan.com"||!/^\/api\/admin\/orders\/pdf\/[0-9a-f]{64}$/.test(target.pathname))throw Error("PDF bağlantısı doğrulanamadı.");
   window.location.assign(target.toString());
  }catch(e){onError((e as Error).message);}
 };
 return <>
  {!invoiced&&canInvoice&&!order.invoice&&!cancelled&&<button type="button" className={item("border-blue-200 bg-blue-50 text-blue-800 hover:bg-blue-100")} onClick={()=>go({tab:"sales",storeId,create:"sale",b2bOrderId:order.id})}><ReceiptText size={15}/> Fatura Oluştur</button>}
  {canShip&&<button type="button" className={item("border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100")} onClick={()=>onAction({type:"fulfillment",orderId:order.id,orderNumber:number})}><Truck size={15}/> {["shipped","cancelled"].includes(String(fulfillmentStatus(order)))?"Sevk Durumu":"Sevk Et"}</button>}
  {canShip&&order.shipping_method==="cargo"&&!cancelled&&<button type="button" className={item("border-sky-200 bg-sky-50 text-sky-800 hover:bg-sky-100")} onClick={()=>onAction({type:"ptt",orderId:order.id,orderNumber:number})}><FileText size={15}/> PTT Kargo Etiketi</button>}
  {!invoiced&&canShip&&order.shipping_method==="freight"&&!cancelled&&<>
   <button type="button" className={item("border-sky-200 bg-sky-50 text-sky-800 hover:bg-sky-100")} onClick={()=>onAction({type:"label",orderId:order.id,orderNumber:number})}><FileText size={15}/> Barkod Etiketi Yazdır</button>
   <button type="button" className={item("border-sky-200 bg-sky-50 text-sky-800 hover:bg-sky-100")} onClick={()=>onAction({type:"freight",orderId:order.id,orderNumber:number})}><FileText size={15}/> Ambar Gönderim Belgesi</button>
  </>}
  <button type="button" className={item("border-slate-200 bg-white text-slate-700 hover:bg-slate-100")} onClick={()=>go({tab:"orders",storeId,orderId:order.id})}><ClipboardList size={15}/> Sipariş Detayı</button>
  {!invoiced&&<button type="button" className={item("border-sky-200 bg-sky-50 text-sky-800 hover:bg-sky-100")} onClick={()=>void pdf()}><Download size={15}/> Sipariş PDF İndir</button>}
  {!invoiced&&canInvoice&&!order.invoice&&!cancelled&&<p className="px-2 py-1 text-[11px] leading-4 text-slate-500">{order.shipping_method==="freight"?"Düzenle, kopyala ve mail işlemleri fatura oluşturulunca açılır.":"Düzenle, kopyala, barkod, ambar belgesi ve mail işlemleri fatura oluşturulunca açılır."}</p>}
 </>;
}
export function B2BOrderActionDialog({action,storeId,onClose}:{action:B2BOrderAction;storeId:string;onClose:()=>void}){
 const qc=useQueryClient();
 const close=()=>{void qc.invalidateQueries({queryKey:[KEY]});onClose();};
 if(action.type==="label"||action.type==="freight")return <DukkanShippingLabelDialog base={"/api/dukkan/stores/"+encodeURIComponent(storeId)} source="b2b-orders" invoiceId={action.orderId} mode={action.type} onClose={close}/>;
 const body:ReactNode=action.type==="ptt"?<OrderPttLabel storeId={storeId} orderId={action.orderId}/>:<OrderFulfillmentPanel orderId={action.orderId}/>;
 return <Dialog.Root open onOpenChange={open=>{if(!open)close();}}><Dialog.Portal><Dialog.Overlay className="fixed inset-0 z-[120] bg-[#081b32]/60"/><Dialog.Content aria-describedby={undefined} className="fixed left-1/2 top-1/2 z-[121] flex max-h-[90dvh] w-[calc(100%-24px)] max-w-[760px] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-2xl bg-white text-[#142b4e] shadow-2xl">
  <header className="flex items-center justify-between gap-3 bg-[#122a51] p-4 text-white"><Dialog.Title className="flex min-w-0 items-center gap-2 text-sm font-bold"><Truck size={18}/><span className="break-all">{action.orderNumber}</span></Dialog.Title><Dialog.Close asChild><button type="button" aria-label="Kapat"><X/></button></Dialog.Close></header>
  <div className="min-h-0 flex-1 overflow-y-auto p-4">{body}</div>
 </Dialog.Content></Dialog.Portal></Dialog.Root>;
}
