import {shippingCostFormPayload} from "@shared/dukkan-shipping-cost";
import {DukkanMoneyInput} from "@/components/dukkan-money-input";
import "@/styles/dukkan-invoice-lines.css";
import {useEffect,useMemo,useState} from "react";
import {useQuery,useQueryClient} from "@tanstack/react-query";
import {FileText,Plus,Search,Save,CheckCircle2,Trash2,ArrowLeft,AlertTriangle} from "lucide-react";
import {DukkanShippingType} from "./dukkan-shipping";
import {DukkanInvoicePicker} from "./dukkan-invoice-picker";
import {DukkanInvoiceStockWarning} from "./dukkan-invoice-stock-warning";
import {invoiceStockWarnings} from "@/lib/dukkan-invoice-stock-warnings";
type Entry=Record<string,any>;
type Line={productId:string;sourceLabel:string;quantity:string;unitPrice:string;taxRate:string};
type Draft={kind?:'sale'|'purchase';id:string;party_id?:string|number|null;party_name:string;party_hint?:string;document_date?:string;shipping_type?:string;shipping_carrier_name?:string|null;shipping_cost_payer?:string|null;shipping_cost_amount?:string|number|null;package_count?:number|null;freight_company_id?:number|string|null;freight_snapshot?:{name?:string};lines:Entry[];grand_total:string;updated_at:string;revision:number;unmatched_count:number;status:string};
const money=(n:unknown)=>Number(n||0).toLocaleString("tr-TR",{style:"currency",currency:"TRY"});
const field="w-full min-w-0 rounded-xl border border-[#dbe5f0] bg-white px-3 py-2.5 text-sm text-[#142b4e] outline-none focus:border-sky-400";
const button="inline-flex items-center justify-center gap-2 rounded-xl bg-[#122a51] px-4 py-3 text-sm font-bold text-white disabled:opacity-40";
const outline="inline-flex items-center justify-center gap-2 rounded-xl border border-[#dbe5f0] bg-white px-3 py-2.5 text-sm font-bold text-[#174777] disabled:opacity-40";
const blank=():Line=>({productId:"",sourceLabel:"",quantity:"1",unitPrice:"0",taxRate:"20"});
async function request(path:string,method="GET",body?:unknown){
 const r=await fetch(path,{method,credentials:"include",cache:"no-store",...(body===undefined?{}:{headers:{"Content-Type":"application/json"},body:JSON.stringify(body)})});const value=await r.json().catch(()=>({}));if(!r.ok)throw Error(value.error||"Taslak işlemi tamamlanamadı.");return value;
}
const fromLine=(line:Entry):Line=>({productId:String(line.productId??""),sourceLabel:String(line.sourceLabel??""),quantity:String(line.quantity??1),unitPrice:String(line.unitPrice??0),taxRate:String(line.taxRate??20)});
export function DukkanSalesDrafts({storeId,canWrite,canManageProducts=false,refresh,onNew,onPosted,kind='sale'}:{kind?:'sale'|'purchase';storeId:string;canWrite:boolean;canManageProducts?:boolean;refresh:number;onNew:()=>void;onPosted:()=>void}){
 const base="/api/dukkan/stores/"+encodeURIComponent(storeId),path=base+"/sales-drafts";
 const qc=useQueryClient();
 const key=["dukkan-sales-drafts",storeId,kind];
 const q=useQuery<Draft[]>({queryKey:key,queryFn:()=>request(path+"?kind="+kind)});
 const [selected,setSelected]=useState<Draft|null>(null),[search,setSearch]=useState("");
 const [error,setError]=useState(""),[busy,setBusy]=useState(false);
 useEffect(()=>{void q.refetch();},[refresh]);
 const discard=async(d:Draft)=>{if(busy||!canWrite||!window.confirm("Bu taslak silinsin mi? Stok ve cari hareketleri etkilenmez."))return;setBusy(true);setError("");try{await request(path+"/"+d.id,"DELETE",{revision:d.revision,kind});setSelected(null);await qc.invalidateQueries({queryKey:key});}catch(e){setError((e as Error).message);}finally{setBusy(false);}};
 return <section className="rounded-[24px] border border-[#e6edf6] bg-white p-5 shadow-sm sm:p-6">
  <div className="mb-5 flex flex-wrap items-center justify-between gap-3"><div><span className="text-[10px] font-extrabold uppercase tracking-widest text-[#277ab5]">{kind==="purchase"?"ALIŞ YÖNETİMİ":"SATIŞ YÖNETİMİ"}</span><h2 className="mt-1 text-xl font-black text-[#122b4f]">{kind==="purchase"?"Taslak Alış Faturaları":"Taslak Faturalar"}</h2><p className="mt-1 text-xs text-slate-500">Taslaklar stok, cari bakiye veya fatura numarası oluşturmaz.</p></div>{canWrite&&<button type="button" className={button} onClick={onNew}><Plus size={16}/> {kind==="purchase"?"Alış Faturalarına Dön":"Yeni Satış Faturası"}</button>}</div>
  {selected?<DraftEditor key={selected.id} draft={selected} base={base} storeId={storeId} canWrite={canWrite} canManageProducts={canManageProducts} onBack={()=>{setSelected(null);void q.refetch();}} onSaved={d=>{setSelected(d);void q.refetch();}} onPosted={()=>{void qc.invalidateQueries({queryKey:key});onPosted();}}/>:<>
   <div className="mb-3 flex items-center gap-2 rounded-xl border border-[#dbe5f0] bg-white px-3"><Search size={16} className="text-slate-400"/><input className="min-w-0 flex-1 py-3 text-sm outline-none" value={search} onChange={e=>setSearch(e.target.value)} placeholder="Cari adı ile taslak ara" aria-label="Taslak ara"/></div>
   {error&&<p role="alert" className="mb-3 rounded-lg bg-red-50 p-3 text-xs text-red-700">{error}</p>}
   {q.isLoading?<p className="p-6 text-sm text-slate-500">Taslaklar yükleniyor…</p>:q.isError?<p role="alert" className="p-3 text-sm text-red-700">{(q.error as Error).message}</p>:<div className="overflow-x-auto rounded-xl border border-[#e8eef7]">
    <table className="w-full min-w-[640px] text-left text-sm"><thead className="bg-[#f0f5fc] text-xs text-slate-600"><tr>{["Cari Hesap","Kalem","Toplam","Son Güncelleme","Durum","İşlem"].map(h=><th key={h} className="p-3">{h}</th>)}</tr></thead><tbody>
    {(q.data||[]).filter(d=>String(d.party_name||d.party_hint||"").toLocaleLowerCase("tr-TR").includes(search.toLocaleLowerCase("tr-TR"))).map(d=><tr key={d.id} className="border-t border-[#edf1f7]"><td className="p-3 font-bold">{d.party_name||d.party_hint||"Cari seçilmedi"}{!d.party_id&&<span className="block text-xs text-amber-700">Cari eşleştirilmeli</span>}</td><td className="p-3">{d.lines?.length||0}</td><td className="p-3 font-bold tabular-nums">{money(d.grand_total)}</td><td className="p-3 text-xs">{new Date(d.updated_at).toLocaleString("tr-TR")}</td><td className="p-3"><span className="rounded-lg bg-amber-50 px-2 py-1 text-xs font-bold text-amber-800">Taslak</span>{d.unmatched_count>0&&<span className="mt-1 block text-xs text-amber-700">{d.unmatched_count} ürün eşleştirilmeli</span>}</td><td className="p-3"><div className="flex gap-2"><button type="button" className={outline} onClick={()=>setSelected(d)}><FileText size={14}/>{canWrite?"Düzenle":"Görüntüle"}</button>{canWrite&&<button type="button" className="rounded-lg border border-red-200 p-2 text-red-600 disabled:opacity-40" disabled={busy} aria-label="Taslağı sil" onClick={()=>void discard(d)}><Trash2 size={15}/></button>}</div></td></tr>)}</tbody></table>
    {!(q.data||[]).filter(d=>String(d.party_name||d.party_hint||"").toLocaleLowerCase("tr-TR").includes(search.toLocaleLowerCase("tr-TR"))).length&&<p className="p-9 text-center text-sm text-slate-500">Taslak fatura bulunamadı.</p>}
   </div>}
  </>}
 </section>;
}
function DraftEditor({draft,base,storeId,canWrite,canManageProducts,onBack,onSaved,onPosted}:{draft:Draft;base:string;storeId:string;canWrite:boolean;canManageProducts:boolean;onBack:()=>void;onSaved:(d:Draft)=>void;onPosted:()=>void}){
 const kind=draft.kind==="purchase"?"purchase":"sale";
 const [party,setParty]=useState(String(draft.party_id??"")), [date,setDate]=useState(String(draft.document_date??"").slice(0,10)),[shipping,setShipping]=useState(String(draft.shipping_type??""));
 const [packageCount,setPackageCount]=useState(String(draft.package_count??""));
 const [shippingCarrierName,setShippingCarrierName]=useState(String(draft.shipping_carrier_name??""));
 const [shippingCostPayer,setShippingCostPayer]=useState(String(draft.shipping_cost_payer??""));
 const [shippingCostAmount,setShippingCostAmount]=useState(String(draft.shipping_cost_amount??""));
 const [freightCompanyId,setFreightCompanyId]=useState(String(draft.freight_company_id??""));
 const [lines,setLines]=useState<Line[]>((draft.lines||[]).map(fromLine)),[revision,setRevision]=useState(draft.revision),[busy,setBusy]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState("");
 const q=useQuery<{products:Entry[];parties:Entry[]}>({queryKey:["dukkan-sales-draft-catalog",storeId,kind],queryFn:async()=>{const [products,parties]=await Promise.all([request(base+"/data/products"),request(base+"/data/parties")]);return {products:Array.isArray(products)?products:[],parties:Array.isArray(parties)?parties.filter(p=>p.type===(kind==="purchase"?"supplier":"customer")||p.type==="both"):[]};}});
 const products=q.data?.products||[],parties=q.data?.parties||[];
 const qc=useQueryClient();
 const refreshProducts=async()=>{
  const result=await request(base+"/data/products");
  if(!Array.isArray(result))throw Error("Ürün listesi yenilenemedi.");
  qc.setQueryData<{products:Entry[];parties:Entry[]}>(["dukkan-sales-draft-catalog",storeId,kind],previous=>({products:result,parties:previous?.parties||parties}));
  void qc.invalidateQueries({queryKey:["dukkan-sales-draft-catalog",storeId],refetchType:"none"});
 };
 const warnings=useMemo(()=>invoiceStockWarnings(lines,products),[lines,products]);
 const matched=(id:string)=>products.some(p=>String(p.id)===id);
 const validLines=lines.every(l=>Number.isFinite(Number(l.quantity))&&Number(l.quantity)>0&&Number.isFinite(Number(l.unitPrice))&&Number(l.unitPrice)>=0&&l.unitPrice!==""&&Number.isFinite(Number(l.taxRate))&&Number(l.taxRate)>=0&&Number(l.taxRate)<=100);
 const total=lines.reduce((s,l)=>{const net=Math.round(Number(l.quantity)*Number(l.unitPrice)*100)/100;return s+net+Math.round(net*Number(l.taxRate))/100;},0);
 const canPost=Boolean(party)&&parties.some(p=>String(p.id)===party)&&lines.length>0&&validLines&&lines.every(l=>matched(l.productId))&&Boolean(date);
 const change=(i:number,patch:Partial<Line>)=>{setLines(old=>old.map((l,n)=>n===i?{...l,...patch}:l));setNotice("");};
 const persist=async(post:boolean)=>{
  if(busy||!canWrite||!validLines)return;
  if(post&&kind==="sale"&&shipping.trim().toLocaleLowerCase("tr-TR")==="ambar"&&!freightCompanyId){setError("Gönderim için kayıtlı ambar firması seçin.");return;}
  if(post&&shipping&&(!Number.isInteger(Number(packageCount))||Number(packageCount)<1||Number(packageCount)>999999)){setError("Toplam koli miktarını girin.");return;}
  if(post&&!canPost){setError("Önce cari, fatura tarihi ve tüm ürün eşleşmelerini tamamlayın.");return;}
  if(post&&!window.confirm("Bu taslak kesin "+(kind==="purchase"?"alış":"satış")+" faturasına dönüştürülecek; stok ve cari hareketleri işlenecek. Devam edilsin mi?"))return;
  setBusy(true);setError("");setNotice("");
  try{
   const payload={kind,partyId:party?Number(party):null,partyHint:draft.party_hint||"",date:date||null,shippingType:shipping,shippingCarrierName:shippingCarrierName||null,...shippingCostFormPayload(kind,shipping,shippingCostPayer,shippingCostAmount,post),freightCompanyId:kind==="sale"&&shipping.trim().toLocaleLowerCase("tr-TR")==="ambar"&&freightCompanyId?Number(freightCompanyId):null,packageCount:shipping&&packageCount?Number(packageCount):null,lines:lines.map(l=>({productId:l.productId?Number(l.productId):null,sourceLabel:l.sourceLabel,quantity:Number(l.quantity),unitPrice:Number(l.unitPrice),taxRate:Number(l.taxRate)})),revision};
   const saved=await request(base+"/sales-drafts/"+draft.id,"PATCH",payload);
   setRevision(Number(saved.revision));onSaved({...draft,...saved,party_name:parties.find(p=>String(p.id)===party)?.name||draft.party_hint||"Cari seçilmedi"});
   if(post){
    await request(base+"/invoices","POST",{partyId:Number(party),kind,date,shippingType:shipping,freightCompanyId:payload.freightCompanyId,packageCount:payload.packageCount,shippingCostPayer:payload.shippingCostPayer,shippingCostAmount:payload.shippingCostAmount,shippingCarrierName:payload.shippingCarrierName,requestKey:draft.id,draftId:draft.id,draftRevision:saved.revision,lines:payload.lines.map(l=>({productId:l.productId,quantity:l.quantity,unitPrice:l.unitPrice,taxRate:l.taxRate}))});
    onPosted();
   }else setNotice("Taslak kaydedildi. Stok ve cari hareketleri oluşturulmadı.");
  }catch(e){setError((e as Error).message);}finally{setBusy(false);}
 };
 return <div className="space-y-4">
  <button type="button" className={outline} disabled={busy} onClick={onBack}><ArrowLeft size={15}/> Taslaklara dön</button>
  <div className="grid gap-3 sm:grid-cols-2"><label className="text-xs font-bold">Cari Hesap<DukkanInvoicePicker kind="party" items={parties} value={party} onChange={setParty} disabled={busy||!canWrite||q.isLoading} className="mt-1"/>{!party&&draft.party_hint&&<span className="mt-1 block text-amber-700">Kaynak cari: {draft.party_hint} · doğrulayın</span>}</label><label className="text-xs font-bold">Fatura Tarihi<input type="date" className={field+" mt-1"} value={date} onChange={e=>setDate(e.target.value)} disabled={busy||!canWrite}/></label></div>
  <DukkanShippingType base={base} value={shipping} onChange={v=>{if(v!==shipping){setShippingCarrierName("");setShippingCostPayer("");setShippingCostAmount("");}setShipping(v);if(v.trim().toLocaleLowerCase("tr-TR")!=="ambar")setFreightCompanyId("");}} freightCompanyId={freightCompanyId} freightCompanyName={draft.freight_snapshot?.name} onFreightCompanyChange={kind==="sale"?setFreightCompanyId:undefined} packageCount={packageCount} onPackageCountChange={setPackageCount} carrierName={shippingCarrierName} onCarrierChange={setShippingCarrierName} shippingCost={kind==="sale"?{payer:shippingCostPayer,amount:shippingCostAmount,onChange:(payer,amount)=>{setShippingCostPayer(payer);setShippingCostAmount(amount);}}:undefined} disabled={busy||!canWrite}/>
  {q.isError&&<p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{(q.error as Error).message}</p>}
  {lines.some(l=>!matched(l.productId))&&!q.isLoading&&<p className="flex gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900"><AlertTriangle size={17}/>Kaynak görüntüdeki bazı ürünler henüz stok kartına eşleşmedi. Taslak kaydedilebilir; kesin fatura için doğru ürünleri seçin.</p>}
  <div className="rounded-xl border border-[#e6edf6] p-3"><div className="mb-3 flex flex-wrap items-center justify-between gap-2"><strong>Ürün Kalemleri · {lines.length}</strong>{canWrite&&<button type="button" disabled={busy||lines.length>=200} className={outline} onClick={()=>setLines(v=>[...v,blank()])}><Plus size={15}/> Satır ekle</button>}</div>
   <div className="dukkan-invoice-lines space-y-2">{lines.map((l,i)=><div key={i} className="dukkan-invoice-row">
    <div className="dukkan-line-product"><span className="dukkan-line-label">Stoktan ürün seçimi</span><DukkanInvoicePicker kind="product" items={products} value={l.productId} onChange={id=>change(i,{productId:id})} disabled={busy||!canWrite||q.isLoading} storeId={storeId} partyId={party} priceKind={kind} className="dukkan-line-picker" onRefreshProducts={canManageProducts&&canWrite?refreshProducts:undefined}/>{l.sourceLabel&&<p className="mt-1 text-[11px] text-slate-500">Kaynak: {l.sourceLabel}</p>}{kind==="sale"&&<DukkanInvoiceStockWarning warning={warnings.get(l.productId)}/>}</div>
    <label className="dukkan-line-field"><span className="dukkan-line-label">Miktar</span><input type="number" step="0.001" min="0.001" className={field+" mt-1"} value={l.quantity} onChange={e=>change(i,{quantity:e.target.value})} disabled={busy||!canWrite}/></label>
    <label className="dukkan-line-field"><span className="dukkan-line-label">Birim fiyat (TL)</span><DukkanMoneyInput min="0" className={field+" mt-1"} value={l.unitPrice} onValueChange={v=>change(i,{unitPrice:v})} disabled={busy||!canWrite}/></label>
    <label className="dukkan-line-field"><span className="dukkan-line-label">KDV (%)</span><select className={field+" mt-1"} value={l.taxRate} onChange={e=>change(i,{taxRate:e.target.value})} disabled={busy||!canWrite}>{[...new Set(["0","1","10","20",l.taxRate])].map(v=><option key={v} value={v}>%{v}</option>)}</select></label>
    <div className="dukkan-line-total"><span className="dukkan-line-label">Tutar (TL)</span><output className="dukkan-line-total-value">{money(Number(l.quantity)*Number(l.unitPrice)*(1+Number(l.taxRate)/100))}</output></div><div className="dukkan-line-action"><span className="dukkan-line-label">İşlem</span>{canWrite&&<button type="button" disabled={busy} aria-label="Satırı sil" title="Kalemi kaldır" onClick={()=>setLines(v=>v.filter((_,n)=>n!==i))}><Trash2 size={15}/> Kaldır</button>}</div>
   </div>)}</div>
   <div className="mt-3 text-right text-lg font-black">Toplam: {money(total)}</div>
  </div>
  {error&&<p role="alert" className="rounded-lg bg-red-50 p-3 text-xs text-red-700">{error}</p>}{notice&&<p role="status" className="rounded-lg bg-emerald-50 p-3 text-xs text-emerald-800">{notice}</p>}
  {canWrite&&<div className="flex flex-wrap justify-end gap-2"><button type="button" disabled={busy||!validLines} className={outline} onClick={()=>void persist(false)}><Save size={16}/> Taslağı Kaydet</button><button type="button" disabled={busy||!canPost} className={button} onClick={()=>void persist(true)}><CheckCircle2 size={16}/> Kesin Faturaya Dönüştür</button></div>}
 </div>;
}
