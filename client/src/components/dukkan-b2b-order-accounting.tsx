import {useState} from "react";
import {useQuery,useQueryClient} from "@tanstack/react-query";
import {Button} from "@/components/ui/button";

const box="rounded-xl border border-[#dce7f4] bg-white p-4 space-y-3";
const field="w-full min-w-0 rounded-lg border border-[#dbe5f0] bg-white px-3 py-2 text-sm";
const currency=(n:unknown)=>Number(n||0).toLocaleString("tr-TR",{style:"currency",currency:"TRY"});
async function api(path:string,body?:unknown){
  const r=await fetch(path,{credentials:"include",cache:"no-store",...(body===undefined?{}:{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)})});
  const data=await r.json().catch(()=>({}));
  if(!r.ok)throw Error(data.error||"İşlem tamamlanamadı.");
  return data;
}
type Preview={existing?:{id:string;invoice_no:string};orderNumber:string;total:number;paymentMethod:string;customer:string;taxNumber:string;suggestedPartyId:string;parties:{id:string;name:string;tax_number?:string}[];lines:{name:string;quantity:number;gross:number}[]};
export function DukkanB2BInvoicePanel({storeId,orderId,onCreated}:{storeId:string;orderId:string;onCreated?:(id:string)=>void}){
  const [open,setOpen]=useState(false);
  const key=["dukkan-b2b-invoice",storeId,orderId];
  const path="/api/dukkan/stores/"+encodeURIComponent(storeId)+"/b2b-orders/"+encodeURIComponent(orderId)+"/invoice";
  const q=useQuery<Preview>({queryKey:key,queryFn:()=>api(path),enabled:open,retry:false});
  return <section className={box}>
    <div className="flex flex-wrap items-center justify-between gap-2"><div><h3 className="font-bold text-[#18385b]">Dükkan Satış Faturası</h3><p className="text-xs text-slate-500">Doğrulanmış siparişi cari ve stok hareketlerine bağlayın.</p></div><Button onClick={()=>setOpen(v=>!v)}>{open?"Formu kapat":"Faturasını oluştur"}</Button></div>
    {open&&q.isLoading&&<p className="text-xs">Sipariş kontrol ediliyor…</p>}
    {open&&q.isError&&<p role="alert" className="rounded-lg bg-red-50 p-3 text-xs text-red-700">{(q.error as Error).message}</p>}
    {open&&q.data?.existing&&<div className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">Fatura daha önce oluşturuldu: <a className="font-bold underline" href={"/dukkan/faturalar/"+encodeURIComponent(q.data.existing.id)+"?storeId="+encodeURIComponent(storeId)+"&mode=view&from=sales"}>{q.data.existing.invoice_no}</a></div>}
    {open&&q.data&&!q.data.existing&&<InvoiceForm key={storeId+":"+orderId} preview={q.data} path={path} onSaved={id=>{void q.refetch();onCreated?.(id);}}/>}
  </section>;
}
function InvoiceForm({preview,path,onSaved}:{preview:Preview;path:string;onSaved:(id:string)=>void}){
  const [party,setParty]=useState(preview.suggestedPartyId);
  const [rates,setRates]=useState<string[]>(preview.lines.map(()=>""));
  const [stock,setStock]=useState<"already_applied"|"deduct">(preview.paymentMethod==="card"?"already_applied":"deduct");
  const [confirmed,setConfirmed]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [search,setSearch]=useState("");
  const save=async()=>{if(busy)return;setBusy(true);setError("");try{const saved=await api(path,{partyId:Number(party),taxRates:rates.map(Number),stockMode:stock,confirmed});onSaved(String(saved.id));}catch(e){setError((e as Error).message);}finally{setBusy(false);}};
  return <div className="space-y-3">
    <div className="rounded-lg bg-[#f0f5fb] p-3 text-sm"><strong>{preview.customer}</strong> · {preview.taxNumber||"VKN belirtilmemiş"}<div className="mt-1 font-bold">Tahsil edilen toplam: {currency(preview.total)}</div></div>
    <label className="block text-xs font-bold">Müşteri carisi</label><input className={field} placeholder="Cari adı veya VKN ara" value={search} onChange={e=>setSearch(e.target.value)}/>
    <select aria-label="Müşteri carisi" className={field} value={party} onChange={e=>{setParty(e.target.value);setConfirmed(false);}}><option value="">Cari seçin</option>{preview.parties.filter(p=>String(p.id)===party||(p.name+" "+(p.tax_number||"")).toLocaleLowerCase("tr-TR").includes(search.toLocaleLowerCase("tr-TR"))).map(p=><option key={p.id} value={p.id}>{p.name}{p.tax_number?" · "+p.tax_number:""}</option>)}</select>
    {!preview.parties.length&&<p className="text-xs text-amber-700">Önce Cari Hesaplar bölümünden müşteri carisi oluşturun.</p>}
    <div className="overflow-x-auto"><table className="w-full min-w-[460px] text-xs"><thead className="bg-[#f0f5fb] text-slate-600"><tr>{["Ürün","Adet","KDV dahil tutar","KDV"].map(h=><th key={h} className="p-2 text-left">{h}</th>)}</tr></thead><tbody>{preview.lines.map((l,i)=><tr key={i} className="border-b"><td className="p-2 font-semibold">{l.name}</td><td className="p-2">{l.quantity}</td><td className="p-2">{currency(l.gross)}</td><td className="p-2"><select aria-label={l.name+" KDV"} className={field} value={rates[i]} onChange={e=>{setRates(old=>old.map((v,j)=>i===j?e.target.value:v));setConfirmed(false);}}><option value="">Seçin</option>{[0,1,10,20].map(v=><option key={v} value={v}>%{v}</option>)}</select></td></tr>)}</tbody></table></div>
    <label className="block text-xs font-bold">Stok işlemi</label><select className={field} value={stock} disabled={preview.paymentMethod==="card"} onChange={e=>{setStock(e.target.value as typeof stock);setConfirmed(false);}}><option value="already_applied">Stok daha önce düşüldü · yalnız hareket kaydı</option><option value="deduct">Stok henüz düşülmedi · faturayla stoktan çıkar</option></select>
    <label className="flex items-start gap-2 text-xs"><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/><span>Ürünleri, cariyi, KDV oranlarını ve stok durumunu kontrol ettim. Bu siparişin faturası ve tahsilatı Dükkan'a önceden kaydedilmedi.</span></label>
    <p className="text-xs text-slate-500">Bu işlem dahili satış faturası ve doğrulanmış tahsilat kaydı oluşturur; GİB e-Fatura/e-Arşiv göndermez.</p>
    {error&&<p role="alert" className="rounded-lg bg-red-50 p-3 text-xs text-red-700">{error}</p>}
    <Button disabled={busy||!party||rates.some(v=>v==="")||!confirmed} onClick={()=>void save()}>{busy?"Fatura oluşturuluyor…":"Faturayı oluştur ve kaydet"}</Button>
  </div>;
}
type ReturnRow={id:string;order_id:string;order_number:string;customer:string;reason:string;status:string;invoice_id?:string;received_id?:string;created_at:string};
type ReturnPreview={received:boolean;items:{product_id:string;name:string;sold:number;returned:number;remaining:number}[]};
export function DukkanB2BReturns({storeId}:{storeId:string}){
  const base="/api/dukkan/stores/"+encodeURIComponent(storeId)+"/b2b-returns";
  const q=useQuery<ReturnRow[]>({queryKey:["dukkan-b2b-returns",storeId],queryFn:()=>api(base),retry:false});
  const [selected,setSelected]=useState("");
  const [approving,setApproving]=useState("");
  const [approvalError,setApprovalError]=useState("");
  const qc=useQueryClient();
  const approve=async(id:string)=>{if(approving||!window.confirm("B2B iade talebini onaylıyor musunuz? Bu işlem stok girişi yapmaz."))return;setApproving(id);setApprovalError("");try{await api("/api/admin/b2b-returns/"+encodeURIComponent(id)+"/approve",{});await qc.invalidateQueries({queryKey:["dukkan-b2b-returns",storeId]});}catch(e){setApprovalError((e as Error).message);}finally{setApproving("");}};
  return <section className={box}>
    <h3 className="font-bold">B2B iade talepleri</h3><p className="text-xs text-slate-500">Bağlantılı satış faturası bulunan iadelerde fiziksel olarak teslim alınan ürün ve adetleri seçin. İade talebinin onaylanması tek başına stok girişi değildir.</p>
    {approvalError&&<p role="alert" className="text-xs text-red-700">{approvalError}</p>}
    {q.isLoading?<p>Yükleniyor…</p>:q.isError?<p role="alert" className="text-red-700 text-sm">{(q.error as Error).message}</p>:!q.data?.length?<p className="text-sm text-slate-500">Bu mağazayla eşleşen B2B iade talebi bulunmuyor.</p>:q.data.map(row=><div key={row.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#e7edf6] p-3"><div className="text-sm"><strong>{row.customer} · {row.order_number}</strong><p className="text-xs text-slate-500">{row.reason||"İade"} · #{row.id}</p><p className="mt-1 text-xs font-semibold">{row.received_id?"Stoğa işlendi":row.status==="approved"?"Onaylandı · fiziksel teslim bekliyor":row.status==="rejected"?"Reddedildi":row.status==="cancelled"?"İptal edildi":"Onay bekliyor"}</p></div><div className="flex flex-wrap items-center gap-2"><a className="text-xs font-bold text-sky-700 hover:underline" href={"/dukkan?tab=orders&storeId="+encodeURIComponent(storeId)+"&orderId="+encodeURIComponent(row.order_id)}>{row.invoice_id?"Sipariş detayı":"Önce satış faturasını oluştur"}</a>{!["approved","rejected","cancelled"].includes(row.status)&&<Button size="sm" disabled={Boolean(approving)} onClick={()=>void approve(row.id)}>{approving===row.id?"Onaylanıyor…":"İadeyi onayla"}</Button>}{row.status==="approved"&&<Button variant="outline" disabled={Boolean(row.received_id)||!row.invoice_id} onClick={()=>setSelected(row.id)}>{row.received_id?"Stoğa işlendi":"İade ürünlerini teslim al"}</Button>}</div></div>)}
    {selected&&<ReturnForm key={selected} path={base+"/"+encodeURIComponent(selected)} onClose={()=>setSelected("")} onSaved={()=>{setSelected("");void qc.invalidateQueries({queryKey:["dukkan-b2b-returns",storeId]});}}/>}
  </section>;
}
function ReturnForm({path,onClose,onSaved}:{path:string;onClose:()=>void;onSaved:()=>void}){
  const q=useQuery<ReturnPreview>({queryKey:[path],queryFn:()=>api(path),retry:false});
  const [amounts,setAmounts]=useState<Record<string,string>>({});
  const [confirmed,setConfirmed]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState("");
  const lines=(q.data?.items||[]).filter(p=>Number(amounts[p.product_id])>0).map(p=>({productId:Number(p.product_id),quantity:Number(amounts[p.product_id])}));
  const valid=lines.length>0&&lines.every(l=>Number.isInteger(l.quantity)&&l.quantity<=Number(q.data?.items.find(p=>Number(p.product_id)===l.productId)?.remaining));
  const save=async()=>{setBusy(true);setError("");try{await api(path+"/receive",{confirmed,lines});onSaved();}catch(e){setError((e as Error).message);}finally{setBusy(false);}};
  return <div className="rounded-xl border border-sky-200 bg-sky-50/40 p-4 space-y-3"><div className="flex justify-between"><strong>İade stoğa giriş</strong><Button size="sm" variant="outline" onClick={onClose}>Kapat</Button></div>
    {q.isLoading?<p>Yükleniyor…</p>:q.isError?<p className="text-red-700 text-sm">{(q.error as Error).message}</p>:q.data?.received?<p>İade zaten kaydedilmiş.</p>:<>{q.data?.items.map(p=><label key={p.product_id} className="grid gap-1 sm:grid-cols-[1fr_150px] items-center text-xs"><span><strong>{p.name}</strong> · Kalan iade edilebilir: {p.remaining} adet</span><input aria-label={p.name+" iade adedi"} type="number" step="1" min="0" max={p.remaining} disabled={p.remaining<=0} value={amounts[p.product_id]||""} placeholder="0" className={field} onChange={e=>{setAmounts(old=>({...old,[p.product_id]:e.target.value}));setConfirmed(false);}}/></label>)}
    <label className="flex gap-2 items-start text-xs"><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/>Ürünleri fiziken teslim aldım ve bu miktarlar henüz stoğa eklenmedi.</label>
    <p className="text-xs text-slate-500">Yalnız stok girişi kaydedilir. Ödeme iadesi veya iade faturası otomatik oluşturulmaz.</p>
    {error&&<p className="text-red-700 text-xs" role="alert">{error}</p>}<Button disabled={!confirmed||!valid||busy} onClick={()=>void save()}>{busy?"Kaydediliyor…":"İadeyi stoğa işle"}</Button></>}
  </div>;
}
