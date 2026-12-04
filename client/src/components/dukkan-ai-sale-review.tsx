import {useRef,useState} from "react";
import {Loader2,ShieldCheck} from "lucide-react";
import {DukkanInvoicePicker} from "./dukkan-invoice-picker";
import type {AiDocumentDraft} from "./dukkan-ai-document-import";
import type {SearchableCari} from "./dukkan-cari-search-picker";

type Product=Record<string,any>;
const input="w-full min-w-0 rounded-lg border border-slate-200 bg-white px-2 py-2 text-xs";
const money=(n:number)=>Math.round((n+Number.EPSILON)*100)/100;
const fmt=(n:number)=>n.toLocaleString("tr-TR",{style:"currency",currency:"TRY"});
const numeric=(s:string)=>s.trim()!==""&&/^\d+(?:\.\d+)?$/.test(s.trim())&&Number.isFinite(Number(s));
const normalized=(s:string)=>s.trim().toLocaleLowerCase("tr-TR");
export function DukkanAiSaleReview({base,result,party,products,busy,onBusy,onError,onImported}:{
 base:string;result:AiDocumentDraft;party:SearchableCari;products:Product[];busy:boolean;onBusy:(v:boolean)=>void;onError:(v:string)=>void;onImported:(v:{invoiceNumber:string;alreadyImported?:boolean})=>void;
}){
 const [date,setDate]=useState(result.fields.date||"");
 const [number,setNumber]=useState(result.fields.number||"");
 const [amount,setAmount]=useState(result.fields.amount||"");
 const [lines,setLines]=useState(result.lines);
 const [confirmed,setConfirmed]=useState(false);
 const saving=useRef(false);
 const mismatch=Boolean(result.fields.partyName&&normalized(result.fields.partyName)!==normalized(party.name));
 const taxKnown=lines.every(l=>numeric(l.taxRate)&&Number(l.taxRate)<=100);
 const validLines=lines.length>0&&lines.length<=200&&taxKnown&&lines.every(l=>products.some(p=>String(p.id)===l.productId)&&numeric(l.quantity)&&Number(l.quantity)>0&&numeric(l.unitPrice)&&Number(l.unitPrice)>=0);
 const total=money(lines.reduce((sum,l)=>{
   const net=money(Number(l.quantity||0)*Number(l.unitPrice||0));
   return sum+net+money(net*Number(l.taxRate||0)/100);
 },0));
 const validTotal=numeric(amount)&&Number(amount)>0&&Math.round(Number(amount)*100)===Math.round(total*100);
 const ready=validLines&&validTotal&&/^\d{4}-\d{2}-\d{2}$/.test(date)&&Number.isFinite(Date.parse(date))&&number.trim().length>0&&number.trim().length<=80&&Boolean(result.sourceDocumentSha256);
 const edit=(index:number,key:"productId"|"quantity"|"unitPrice"|"taxRate",value:string)=>{
   setLines(old=>old.map((l,i)=>i===index?{...l,[key]:value}:l));setConfirmed(false);
 };
 const save=async()=>{
   if(!ready||!confirmed||busy||saving.current)return;
   if(!window.confirm(party.name+" (#"+party.id+") hesabına "+fmt(total)+" tutarında satış fişi kaydedilsin mi? Cari borcu artacak ve ürünler stoktan düşülecek."))return;
   saving.current=true;onBusy(true);onError("");
   try{
     const response=await fetch(base+"/invoices",{method:"POST",credentials:"include",headers:{"Content-Type":"application/json"},body:JSON.stringify({
       kind:"sale",partyId:Number(party.id),date,requestKey:globalThis.crypto.randomUUID(),
       sourceDocumentSha256:result.sourceDocumentSha256,sourceDocumentNumber:number.trim(),expectedTotal:money(Number(amount)),
       lines:lines.map(l=>({productId:Number(l.productId),quantity:Number(l.quantity),unitPrice:Number(l.unitPrice),taxRate:Number(l.taxRate)}))
     })});
     const data=await response.json().catch(()=>({}));
     if(!response.ok)throw Error(data.error||"Satış fişi kaydedilemedi.");
     if(String(data.party_id)!==String(party.id)||!data.invoice_no)throw Error("Kayıt sonucu doğrulanamadı. Fatura listesini kontrol edin.");
     onImported({invoiceNumber:String(data.invoice_no),alreadyImported:Boolean(data.alreadyImported)});
   }catch(e){onError((e as Error).message);}
   finally{saving.current=false;onBusy(false);}
 };
 return <div className="space-y-3">
   <div className="rounded-xl border border-sky-200 bg-sky-50 p-3 text-xs text-[#183b62]">
     <strong>Aktarım hedefi: {party.name}</strong><p>Kart #{party.id}{party.source_cari_no?" · Cari No: "+party.source_cari_no:""}</p>
     {mismatch&&<p role="alert" className="mt-2 font-semibold text-amber-800">Belgede okunan cari adı farklı: {result.fields.partyName}. Seçtiğiniz hesabı doğrulayın.</p>}
     <p className="mt-2">Bu işlem yeni satış kaydı oluşturur; ürünler stoktan düşer ve cari borcu artar. Daha önce işlenmiş belgeleri tekrar kaydetmeyin.</p>
   </div>
   <div className="grid grid-cols-2 gap-2">
     <label className="text-xs font-semibold">Fiş / Belge No<input className={input} disabled={busy} value={number} maxLength={80} onChange={e=>{setNumber(e.target.value);setConfirmed(false);}}/></label>
     <label className="text-xs font-semibold">Belge Tarihi<input className={input} disabled={busy} type="date" value={date} onChange={e=>{setDate(e.target.value);setConfirmed(false);}}/></label>
   </div>
   <h5 className="text-sm font-bold">Fatura kalemleri ({lines.length})</h5>
   {!lines.length&&<p className="text-xs text-red-700">Belgeden ürün satırı okunamadı. Daha net belgeyle yeniden analiz edin.</p>}
   <div className="max-h-[420px] space-y-2 overflow-auto">
     {lines.map((l,i)=><div key={i} className="rounded-lg border border-slate-200 p-2 space-y-2">
       <p className="text-xs font-semibold">{i+1}. {l.productName||l.sku||"Okunamayan ürün"} {l.sku&&" · "+l.sku}</p>
       <DukkanInvoicePicker kind="product" items={products} value={l.productId} onChange={v=>edit(i,"productId",v)} disabled={busy}/>
       <div className="grid grid-cols-3 gap-1">
         <label className="text-[11px]">Miktar<input className={input} type="number" step="0.001" min="0.001" disabled={busy} value={l.quantity} onChange={e=>edit(i,"quantity",e.target.value)}/></label>
         <label className="text-[11px]">Birim fiyat (KDV hariç)<input className={input} type="number" step="0.01" min="0" disabled={busy} value={l.unitPrice} onChange={e=>edit(i,"unitPrice",e.target.value)}/></label>
         <label className="text-[11px]">KDV %<input className={input} type="number" step="0.01" min="0" max="100" placeholder="Onay gerekli" disabled={busy} value={l.taxRate} onChange={e=>edit(i,"taxRate",e.target.value)}/></label>
       </div>
     </div>)}
   </div>
   {!taxKnown&&<p className="text-xs text-amber-800">Okunamayan KDV oranları otomatik varsayılmaz. Belgeye göre doldurun.</p>}
   <div className="rounded-xl border p-3 space-y-2">
     <label className="text-xs font-semibold">Belgedeki nihai toplam (TL)<input className={input} type="number" step="0.01" min="0.01" disabled={busy} value={amount} onChange={e=>{setAmount(e.target.value);setConfirmed(false);}}/></label>
     <p className="text-sm font-bold">Hesaplanan toplam: {fmt(total)}</p>
     {!validTotal&&<p className="text-xs text-red-700">Belge toplamı ve kalem toplamı eşleşmelidir.</p>}
   </div>
   <label className="flex items-start gap-2 text-xs"><input type="checkbox" checked={confirmed} disabled={!ready||busy} onChange={e=>setConfirmed(e.target.checked)}/><span>Seçilen cari hesabı, tüm ürünleri, tarih ve tutarları kontrol ettim. Bu yeni satışın cari ve stok etkisini onaylıyorum.</span></label>
   <button type="button" disabled={!ready||!confirmed||busy} onClick={()=>void save()} className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#123e78] p-3 text-sm font-bold text-white disabled:opacity-40">{busy?<Loader2 size={16} className="animate-spin"/>:<ShieldCheck size={17}/>} {busy?"Kaydediliyor...":"Seçilen Cariye Fişi Kaydet ve İşle"}</button>
 </div>;
}
