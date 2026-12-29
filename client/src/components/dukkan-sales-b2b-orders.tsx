import {useEffect,useState} from "react";
import {useQuery} from "@tanstack/react-query";
import {Link} from "wouter";
import {FULFILLMENT_LABELS,fulfillmentStatus} from "@shared/b2b-order-fulfillment";
type Row={id:string;order_number:string|null;customer:string;status:string;payment_method:string;total_amount:string|number;created_at:string;fulfillment_status:string|null;shipped_boxes:number;ordered_boxes:number;invoice:{id:string;invoice_no:string;status:string}|null};
const PREVIEW=5;
const currency=(n:unknown)=>Number(n||0).toLocaleString("tr-TR",{style:"currency",currency:"TRY"});
export function shipmentBadge(row:{status?:unknown;fulfillment_status?:unknown;shipped_boxes?:number|null},ordered:number){
 const status=fulfillmentStatus(row),sent=Number(row.shipped_boxes||0);
 if(status==="cancelled")return {label:FULFILLMENT_LABELS.cancelled,tone:"border-red-200 bg-red-50 text-red-700"};
 if(status==="shipped")return {label:FULFILLMENT_LABELS.shipped,tone:"border-emerald-200 bg-emerald-50 text-emerald-800"};
 if(sent>0)return {label:"Kısmi sevk · "+sent+"/"+ordered+" koli",tone:"border-sky-200 bg-sky-50 text-sky-800"};
 return status?{label:FULFILLMENT_LABELS[status],tone:"border-amber-200 bg-amber-50 text-amber-800"}:null;
}
/** Paid B2B orders beside the store's own sales. Transfers awaiting bank approval are excluded by the API. */
export function DukkanSalesB2BOrders({storeId,search,refresh,canInvoice}:{storeId:string;search:string;refresh:number;canInvoice:boolean}){
 const [all,setAll]=useState(false),[term,setTerm]=useState(search.trim());
 useEffect(()=>{const t=setTimeout(()=>setTerm(search.trim()),300);return ()=>clearTimeout(t);},[search]);
 const q=useQuery<Row[]>({queryKey:["dukkan-sales-b2b-orders",storeId,term,refresh],staleTime:0,refetchOnMount:"always",queryFn:async()=>{
  const r=await fetch("/api/dukkan/stores/"+encodeURIComponent(storeId)+"/b2b-orders?q="+encodeURIComponent(term),{credentials:"include",cache:"no-store"});
  const data=await r.json().catch(()=>({}));if(!r.ok)throw Error(data.error||"B2B siparişleri alınamadı.");return data;
 }});
 const rows=q.data||[],visible=all||term?rows:rows.slice(0,PREVIEW);
 const orderHref=(id:string)=>"/dukkan?"+new URLSearchParams({tab:"orders",storeId,orderId:id}).toString();
 return <section aria-label="B2B siparişleri" className="mb-5 overflow-hidden rounded-2xl border border-[#cae3fb]">
  <div className="flex flex-wrap items-center justify-between gap-2 bg-[#f2f8ff] px-4 py-3"><div><h3 className="text-sm font-black text-[#122b4f]">B2B Siparişleri</h3><p className="text-xs text-slate-500">Ödemesi alınmış veya banka onayı verilmiş siparişler. Onay bekleyen havaleler burada görünmez.</p></div>{q.data&&<span className="text-xs font-semibold text-slate-500">{rows.length} sipariş</span>}</div>
  {q.isLoading?<p className="p-4 text-sm text-slate-500">Siparişler yükleniyor…</p>:q.isError?<p role="alert" className="p-4 text-sm text-red-700">{(q.error as Error).message} <button type="button" className="font-bold underline" onClick={()=>void q.refetch()}>Tekrar dene</button></p>:!rows.length?<p className="p-4 text-sm text-slate-500">{term?"Aramayla eşleşen B2B siparişi yok.":"Ödemesi onaylanmış B2B siparişi yok."}</p>:
  <div className="overflow-x-auto"><table className="w-full min-w-[760px] border-collapse text-left text-sm"><thead className="bg-[#f0f5fc] text-xs font-bold text-[#58708d]"><tr>{["Sipariş No","Müşteri","Ödeme","Toplam","Tarih","Sevk","Fatura"].map(h=><th key={h} className="px-3 py-3">{h}</th>)}</tr></thead>
   <tbody>{visible.map(o=>{const badge=shipmentBadge(o,o.ordered_boxes),cancelled=fulfillmentStatus(o)==="cancelled";return <tr key={o.id} className="border-t border-[#e8eef7]">
    <td className="px-3 py-3 font-bold"><Link href={orderHref(o.id)} className="text-[#174f91] hover:underline">{o.order_number||"#"+o.id}</Link></td>
    <td className="px-3 py-3">{o.customer}</td><td className="px-3 py-3 text-xs">{o.payment_method==="card"?"Kart":"Havale / EFT"}</td><td className="whitespace-nowrap px-3 py-3">{currency(o.total_amount)}</td>
    <td className="whitespace-nowrap px-3 py-3 text-xs">{new Date(o.created_at).toLocaleDateString("tr-TR",{timeZone:"Europe/Istanbul"})}</td>
    <td className="px-3 py-3">{badge?<span className={"inline-block whitespace-nowrap rounded-full border px-2.5 py-1 text-xs font-bold "+badge.tone}>{badge.label}</span>:<span className="text-xs text-slate-500">Sevk bekliyor</span>}</td>
    <td className="whitespace-nowrap px-3 py-3 text-xs">{o.invoice?.status==="voided"?<span className="text-slate-500">Fatura iptal edilmiş</span>:o.invoice?<Link className="font-bold text-[#174f91] hover:underline" href={"/dukkan/faturalar/"+encodeURIComponent(o.invoice.id)+"?storeId="+encodeURIComponent(storeId)+"&mode=view&from=sales"}>{o.invoice.invoice_no}</Link>:canInvoice&&!cancelled?<Link className="font-bold text-sky-700 hover:underline" href={"/dukkan?"+new URLSearchParams({tab:"sales",storeId,create:"sale",b2bOrderId:o.id}).toString()}>Fatura oluştur</Link>:<span className="text-slate-500">Faturasız</span>}</td>
   </tr>;})}</tbody></table></div>}
  {!term&&rows.length>PREVIEW&&<button type="button" onClick={()=>setAll(v=>!v)} aria-expanded={all} className="w-full border-t border-[#e8eef7] px-4 py-3 text-xs font-bold text-[#174f91] hover:bg-slate-50">{all?"Daha az göster":"Tümünü göster ("+rows.length+")"}</button>}
 </section>;
}
