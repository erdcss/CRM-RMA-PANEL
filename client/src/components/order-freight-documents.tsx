import {useState} from "react";
import {Barcode,FileText,Truck} from "lucide-react";
import {Button} from "@/components/ui/button";
import {DukkanShippingLabelDialog} from "@/components/dukkan-shipping";

/** Label and freight receipt of an order that is sent with a freight company. */
export function OrderFreightDocuments({storeId,orderId}:{storeId?:string;orderId:string}){
 const [open,setOpen]=useState<{store:string;mode:"label"|"freight"}|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState("");
 const show=async(mode:"label"|"freight")=>{
  if(busy)return;setError("");
  if(storeId){setOpen({store:storeId,mode});return;}
  setBusy(true);
  try{
   const r=await fetch("/api/dukkan/stores",{credentials:"include",cache:"no-store"}),stores=await r.json().catch(()=>[]);
   if(!r.ok||!Array.isArray(stores)||!stores.length)throw Error("Gönderen mağaza bilgisi alınamadı.");
   const store=stores.find((s:any)=>String(s.name||"").trim().toLocaleLowerCase("tr-TR")==="çalışkan group")||stores[0];
   setOpen({store:String(store.id),mode});
  }catch(e){setError((e as Error).message);}finally{setBusy(false);}
 };
 return <section className="space-y-3 rounded-xl border border-[#dce7f4] bg-white p-4 text-[#18385b]">
  <div className="flex flex-wrap items-center justify-between gap-3"><div><h3 className="flex items-center gap-2 font-bold"><Truck size={18}/> Ambar Gönderimi</h3><p className="text-xs text-slate-500">Alıcı, adres ve ambar bilgileri siparişten gelir. Yazdırmak siparişi sevk edilmiş yapmaz.</p></div>
   <div className="flex flex-wrap gap-2"><Button type="button" variant="outline" disabled={busy} onClick={()=>void show("label")}><Barcode className="mr-2 h-4 w-4"/>Barkod Etiketi Yazdır</Button><Button type="button" variant="outline" disabled={busy} onClick={()=>void show("freight")}><FileText className="mr-2 h-4 w-4"/>Ambar Gönderim Belgesi</Button></div></div>
  {error&&<p role="alert" className="text-xs text-red-700">{error}</p>}
  {open&&<DukkanShippingLabelDialog base={"/api/dukkan/stores/"+encodeURIComponent(open.store)} source="b2b-orders" invoiceId={orderId} mode={open.mode} onClose={()=>setOpen(null)}/>}
 </section>;
}
