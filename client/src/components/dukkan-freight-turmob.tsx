import {useEffect,useRef,useState} from "react";
import {Search} from "lucide-react";
import {freightTaxFields,freightTurmobAddress,type FreightTurmobPreview,type FreightTaxFields} from "@shared/freight-turmob";
export function FreightTurmobLookup({taxId,disabled,onApply}:{taxId:string;disabled:boolean;onApply:(taxId:string,fields:FreightTaxFields)=>void}){
 const [busy,setBusy]=useState(false),[error,setError]=useState(""),[preview,setPreview]=useState<FreightTurmobPreview|null>(null);
 const [selected,setSelected]=useState("");
 const controller=useRef<AbortController|null>(null);
 useEffect(()=>()=>{controller.current?.abort();},[]);
 async function lookup(){
  if(disabled||busy||controller.current||!/^\d{10}$/.test(taxId))return;
  if(!window.confirm("TÜRMOB canlı sorgusunda yeni sorgu için 1 EDM kontörü düşebilir. Bilgiler eşleşirse forma aktarılacaktır. Devam edilsin mi?"))return;
  const ctl=new AbortController();controller.current=ctl;
  setBusy(true);setError("");setPreview(null);setSelected("");
  try{
   const r=await fetch("/api/admin/edm/turmob/lookup",{method:"POST",credentials:"same-origin",cache:"no-store",signal:ctl.signal,headers:{"Content-Type":"application/json"},body:JSON.stringify({taxId,expectedMode:"production",confirmed:true})});
   const data=await r.json().catch(()=>({}));
   if(!r.ok)throw Error(r.status===403?"TÜRMOB canlı sorgusu için yönetici yetkisi gerekiyor. VKN ve vergi dairesini elle de kaydedebilirsiniz.":data.error||"TÜRMOB sorgusu başarısız.");
   if(data.mode!=="production"||data.taxId!==taxId||!data.preview)throw Error("Sorgu yanıtının VKN bilgisi doğrulanamadı.");
   if(ctl.signal.aborted)return;
   const result=data.preview as FreightTurmobPreview;setPreview(result);
   const fields=freightTaxFields(result);
   if(!fields){setError("TÜRMOB kaydı ile VKN tekil olarak eşleşmedi. Mevcut firma bilgileri değiştirilmedi.");return;}
   onApply(taxId,fields);
  }catch(e){if(!ctl.signal.aborted)setError((e as Error).message||"TÜRMOB sorgusu tamamlanamadı.");}
  finally{if(controller.current===ctl)controller.current=null;if(!ctl.signal.aborted)setBusy(false);}
 }
 const addresses=preview?.identityMatched?preview.record?.addresses.filter(a=>Boolean(freightTurmobAddress(a)))||[]:[];
 return <div className="space-y-2 rounded-xl border border-[#dbe8f6] bg-white p-3 text-xs">
  <button type="button" className="inline-flex items-center gap-2 rounded-xl border bg-white px-3 py-2 text-sm font-bold text-[#174777] disabled:opacity-40" disabled={disabled||busy||!/^\d{10}$/.test(taxId)||preview?.identityMatched===true} onClick={()=>void lookup()}><Search size={16}/>{busy?"TÜRMOB sorgulanıyor…":"TÜRMOB ile doğrula (1 kontör)"}</button>
  <p className="text-slate-500">VKN eşleşirse resmî unvan, vergi dairesi ve tek kayıtlı açık adres otomatik doldurulur. Birden fazla adres varsa seçim yapın. Kaydetmeden firma kartı değişmez.</p>
  {error&&<p role="alert" className="text-red-700">{error}</p>}
  {preview?.identityMatched&&<div role="status" className="space-y-2"><p className="font-semibold text-emerald-700">VKN eşleşti; mevcut bilgiler forma aktarıldı.</p><p className="text-slate-600">EDM durumu: {[preview.status.code,preview.status.state,preview.status.description].filter(Boolean).join(" · ")||"Belirtilmedi"}. Bu eşleşme faal mükellefiyet onayı değildir.</p>{addresses.length===0&&<p className="text-amber-700">Açık adres dönmedi; mevcut adres korundu.</p>}{addresses.length>1&&<label className="block font-bold">Kayıtlı adresi seçin<select className="mt-1 w-full rounded-lg border bg-white p-2 text-sm" disabled={disabled} value={selected} onChange={e=>{const v=e.target.value;setSelected(v);if(v!==""){const fields=freightTaxFields(preview,Number(v));if(fields)onApply(taxId,fields);}}}><option value="">Adres seçin</option>{addresses.map((a,i)=><option key={i} value={String(i)}>{a.type?a.type+" — ":""}{freightTurmobAddress(a)}</option>)}</select></label>}</div>}
 </div>;
}
