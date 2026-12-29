import {useState} from "react";
import {Button} from "@/components/ui/button";
import {PackageCheck,PackageOpen,Undo2} from "lucide-react";
import type {Shipment,ShipmentProgressLine} from "@shared/b2b-order-shipments";
const date=(value:string)=>new Date(value).toLocaleString("tr-TR");
/** Per-product dispatch of an order. Unsent products stay listed as waiting. */
export function OrderShipmentsPanel({lines,shipments,open,busy,onShip,onVoid}:{
 lines:ShipmentProgressLine[];shipments:Shipment[];open:boolean;busy:boolean;
 onShip:(lines:{line:number;quantity:number}[],note:string)=>Promise<boolean>;onVoid:(id:string)=>void;
}){
 const [picked,setPicked]=useState<Record<number,string>>({}),[note,setNote]=useState("");
 const ordered=lines.reduce((s,l)=>s+l.ordered,0),shipped=lines.reduce((s,l)=>s+l.shipped,0),waiting=lines.filter(l=>l.remaining>0);
 const chosen=waiting.filter(l=>picked[l.line]!==undefined).map(l=>({line:l.line,quantity:Number(picked[l.line]),max:l.remaining}));
 const valid=chosen.length>0&&chosen.every(l=>Number.isInteger(l.quantity)&&l.quantity>=1&&l.quantity<=l.max);
 const boxes=chosen.reduce((s,l)=>s+(l.quantity||0),0),completes=valid&&boxes===ordered-shipped;
 const toggle=(l:ShipmentProgressLine)=>setPicked(old=>{const next={...old};if(next[l.line]===undefined)next[l.line]=String(l.remaining);else delete next[l.line];return next;});
 const ship=async()=>{
  if(!valid||busy)return;
  const left=ordered-shipped-boxes;
  if(!window.confirm(completes?"Kalan ürünlerin tamamı sevk edilecek ve sipariş \"Sevk edildi\" olacak. Müşteriye bildirim gönderilecek. Onaylıyor musunuz?":boxes+" koli sevk edilecek, "+left+" koli beklemede kalacak. Müşteriye bildirim gönderilecek. Onaylıyor musunuz?"))return;
  if(await onShip(chosen.map(({line,quantity})=>({line,quantity})),note)){setPicked({});setNote("");}
 };
 if(!lines.length)return null;
 return <div className="space-y-3 rounded-xl border border-[#dce7f4] p-3">
  <div className="flex flex-wrap items-center justify-between gap-2"><div><h4 className="flex items-center gap-2 text-sm font-bold text-[#18385b]"><PackageOpen size={16}/> Ürün bazında sevkiyat</h4>{open&&<p className="mt-1 text-xs text-slate-500">Şimdi gönderilecek ürünleri işaretleyin. İşaretlenmeyenler beklemede kalır, sonra ayrıca sevk edilir.</p>}</div><span className="text-xs font-bold tabular-nums text-slate-600">{shipped} / {ordered} koli sevk edildi</span></div>
  <div className="divide-y rounded-lg border border-[#e8eef7]">{lines.map(l=>{const on=picked[l.line]!==undefined,selectable=open&&l.remaining>0;return <div key={l.line} className="flex flex-wrap items-center gap-3 p-3 text-sm">
   <label className={"flex min-w-[180px] flex-1 items-start gap-3 "+(selectable?"cursor-pointer":"")}>
    {open&&<input type="checkbox" className="mt-1 h-4 w-4" checked={on} disabled={!selectable||busy} onChange={()=>toggle(l)}/>}
    <span className="min-w-0"><span className="block font-semibold">{l.name}</span><span className="text-xs text-slate-500">{l.sku?"SKU: "+l.sku+" · ":""}Sipariş: {l.ordered} koli{l.unitsPerBox>1?" · koli içi "+l.unitsPerBox+" adet":""}</span></span>
   </label>
   <span className={"rounded-full border px-2.5 py-1 text-xs font-bold "+(l.remaining===0?"border-emerald-200 bg-emerald-50 text-emerald-800":l.shipped>0?"border-sky-200 bg-sky-50 text-sky-800":"border-amber-200 bg-amber-50 text-amber-800")}>{l.remaining===0?"Sevk edildi":l.shipped>0?l.shipped+" sevk · "+l.remaining+" bekliyor":l.remaining+" koli bekliyor"}</span>
   {on&&selectable&&<label className="flex items-center gap-2 text-xs font-semibold">Gönderilecek koli<input type="number" min={1} max={l.remaining} step={1} value={picked[l.line]} disabled={busy} onChange={e=>setPicked(old=>({...old,[l.line]:e.target.value}))} className="w-20 rounded-lg border border-[#dbe5f0] px-2 py-1.5 text-sm"/></label>}
  </div>;})}</div>
  {open&&waiting.length>0&&<div className="flex flex-wrap items-center gap-2">
   <Button type="button" size="sm" variant="outline" disabled={busy} onClick={()=>setPicked(chosen.length===waiting.length?{}:Object.fromEntries(waiting.map(l=>[l.line,String(l.remaining)])))}>{chosen.length===waiting.length?"Seçimi kaldır":"Bekleyenlerin tümünü seç"}</Button>
   <input value={note} maxLength={500} disabled={busy} onChange={e=>setNote(e.target.value)} placeholder="Sevkiyat notu (isteğe bağlı, müşteri görmez)" aria-label="Sevkiyat notu" className="min-w-[180px] flex-1 rounded-lg border border-[#dbe5f0] px-3 py-2 text-sm"/>
   <Button type="button" size="sm" disabled={!valid||busy} onClick={()=>void ship()}>{busy?"Kaydediliyor…":completes?"Kalanların tümünü sevk et":"Seçilenleri sevk et"}</Button>
  </div>}
  {chosen.length>0&&!valid&&<p role="alert" className="text-xs text-red-700">Koli miktarı 1 ile bekleyen miktar arasında tam sayı olmalı.</p>}
  {!!shipments.length&&<div className="divide-y rounded-lg border border-[#e8eef7]"><div className="p-3 text-xs font-bold text-[#18385b]">Yapılan sevkiyatlar</div>{shipments.map(s=><div key={s.id} className="flex flex-wrap items-start justify-between gap-2 p-3 text-xs"><div><div className="flex items-center gap-1 font-bold"><PackageCheck size={14}/>{s.shipment_no}. sevkiyat · <span className="font-normal text-slate-500">{date(s.created_at)}</span></div><ul className="mt-1 text-slate-600">{s.lines.map(l=><li key={l.line}>{l.name}: <b>{l.quantity} koli</b></li>)}</ul>{s.note&&<p className="mt-1 text-slate-500">Not: {s.note}</p>}</div>{open&&<Button type="button" size="sm" variant="outline" disabled={busy} onClick={()=>onVoid(s.id)}><Undo2 className="mr-1 h-3.5 w-3.5"/>Geri al</Button>}</div>)}</div>}
 </div>;
}
