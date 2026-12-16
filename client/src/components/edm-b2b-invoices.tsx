import {useState} from "react";
import {useMutation,useQuery,useQueryClient} from "@tanstack/react-query";
import {Button} from "@/components/ui/button";
import {Card,CardHeader,CardTitle,CardContent} from "@/components/ui/card";
import {Dialog,DialogContent,DialogHeader,DialogTitle,DialogDescription} from "@/components/ui/dialog";
type Recipient={name:string;taxId:string;taxOffice:string;city:string;district:string;address:string};
type Row={id:string;order_number:string;customer:string;total_amount:string;created_at:string;status?:string;payment_status?:string;draft_id?:string;invoice_number?:string;invoice_date?:string;invoice_id?:string;has_document?:boolean};
type Detail={id:string;orderNumber:string;recipient:Recipient;lines:{name:string;quantity:number;grossMinor:number}[];totalMinor:number;reasons:string[];draft:null|{id:string;payload:{recipient:Recipient;profile:string;lines:{vat:number;unitMinor:number;quantity:number;name:string}[]}}};
const money=(n:number)=>(n/100).toLocaleString("tr-TR",{style:"currency",currency:"TRY"});
const field="w-full rounded-md border bg-background p-2 text-sm";
async function request<T>(path:string,body?:unknown):Promise<T>{
  const r=await fetch(path,{credentials:"same-origin",cache:"no-store",...(body===undefined?{}:{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)})});
  const data=await r.json();if(!r.ok)throw Error(data.error||"İşlem tamamlanamadı.");return data;
}
const base="/api/admin/edm/b2b-orders";
function DraftForm({detail,configured,onSaved}:{detail:Detail;configured:boolean;onSaved:()=>void}){
  const [recipient,setRecipient]=useState(detail.draft?.payload.recipient||detail.recipient);
  const [rates,setRates]=useState<string[]>(()=>detail.lines.map((_,i)=>String(detail.draft?.payload.lines[i]?.vat||"")));
  const [profile,setProfile]=useState(detail.draft?.payload.profile||"");
  const [confirmed,setConfirmed]=useState(false);
  const lookup=useMutation({mutationFn:()=>request<{taxId:string;mode:string;mailboxes:{title:string;alias:string}[]}>("/api/admin/edm/check-user",{taxId:recipient.taxId,expectedMode:"production"})});
  const save=useMutation({mutationFn:()=>request(base+"/"+encodeURIComponent(detail.id)+"/draft",{recipient,profile,rates:rates.map(Number),confirmed}),onSuccess:onSaved});
  const amounts=detail.lines.map((line,i)=>{
    const vat=Number(rates[i]);if(![1,10,20].includes(vat)||!Number.isSafeInteger(line.quantity)||line.quantity<=0||line.grossMinor<=0)return null;
    const unit=Math.round(line.grossMinor*100/(100+vat)/line.quantity),net=unit*line.quantity,tax=Math.round(net*vat/100);
    return unit>0&&net+tax===line.grossMinor?{net,tax}:null;
  });
  const ready=!!profile&&confirmed&&amounts.every(Boolean)&&!detail.reasons.length&&!detail.draft;
  return <form className="space-y-4" onSubmit={e=>{e.preventDefault();if(ready&&!save.isPending)save.mutate();}}>
    <div className="rounded border p-3 text-sm">Sipariş: <strong>{detail.orderNumber}</strong> · {money(detail.totalMinor)} · {detail.draft?"Yerel taslak kayıtlı":"Henüz resmi fatura gönderilmedi"}</div>
    {!!detail.reasons.length&&<div role="alert" className="rounded border p-3 text-sm text-destructive">{detail.reasons.map((r,i)=><p key={i}>{r}</p>)}</div>}
    <fieldset disabled={save.isPending||!!detail.draft} className="space-y-3">
    <div className="grid gap-3 sm:grid-cols-2">{([["name","Alıcı unvanı"],["taxId","VKN / TCKN (sipariş kaydı)"],["taxOffice","Vergi dairesi"],["city","İl"],["district","İlçe"],["address","Açık adres"]] as const).map(([k,label])=><label key={k} className="text-sm">{label}<input className={field} required={k!=="taxOffice"} readOnly={k==="taxId"} value={recipient[k]} onChange={e=>{setRecipient(old=>({...old,[k]:e.target.value}));setConfirmed(false);}}/></label>)}</div>
    <Button type="button" variant="outline" disabled={!configured||lookup.isPending||!/^\d{10,11}$/.test(recipient.taxId)} onClick={()=>lookup.mutate()}>Mükellef sorgula</Button>
    {lookup.isError&&<p role="alert" className="text-sm text-destructive">{lookup.error.message}</p>}
    {lookup.data&&<div className="text-sm">{lookup.data.mailboxes.length?"Aktif e-Fatura posta kutuları:":"Aktif posta kutusu dönmedi; e-Arşiv uygunluğu ayrıca kontrol edilmeli."}{lookup.data.mailboxes.map((m,i)=><p key={i}>{m.title} — {m.alias}</p>)}</div>}
    <label className="block text-sm">Belge senaryosu<select className={field} required value={profile} onChange={e=>{setProfile(e.target.value);setConfirmed(false);}}><option value="">Seçin</option><option value="EARSIVFATURA">e-Arşiv</option><option value="TEMELFATURA">Temel e-Fatura</option><option value="TICARIFATURA">Ticari e-Fatura</option></select></label>
    <div className="overflow-auto"><table className="w-full min-w-[450px] text-sm text-left"><thead><tr>{["Ürün","Koli","KDV dahil tutar","KDV oranı"].map(x=><th className="p-2" key={x}>{x}</th>)}</tr></thead><tbody>{detail.lines.map((l,i)=><tr className="border-t" key={i}><td className="p-2">{l.name}</td><td className="p-2">{l.quantity}</td><td className="p-2">{money(l.grossMinor)}</td><td className="p-2"><select aria-label={l.name+" KDV oranı"} className={field} required value={rates[i]} onChange={e=>{setRates(old=>old.map((v,j)=>j===i?e.target.value:v));setConfirmed(false);}}><option value="">Seçin</option>{[1,10,20].map(v=><option key={v} value={v}>%{v}</option>)}</select>{rates[i]&&!amounts[i]&&<p className="text-xs text-destructive">Tutar eşleşmiyor</p>}</td></tr>)}</tbody></table></div>
    {amounts.every(Boolean)&&<div className="rounded border p-3 text-right text-sm">Matrah: {money(amounts.reduce((s,a)=>s+(a?.net||0),0))}<br/>KDV: {money(amounts.reduce((s,a)=>s+(a?.tax||0),0))}<br/><strong>Toplam: {money(detail.totalMinor)}</strong></div>}
    {!detail.draft&&<label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/> Alıcı, koli miktarları, KDV oranları ve sipariş tutarını kontrol ettim.</label>}
    {!detail.draft&&<Button type="submit" disabled={!ready||save.isPending}>{save.isPending?"Kaydediliyor...":"Siparişten fatura taslağı oluştur"}</Button>}
    </fieldset>
    {save.isError&&<p role="alert" className="text-sm text-destructive">{save.error.message}</p>}
    <p className="text-xs text-muted-foreground">Bu işlem yerel taslak kaydeder; EDM/GİB göndermez, cari ve stok hareketi oluşturmaz.</p>
  </form>;
}
export function EdmB2BInvoices({configured}:{configured:boolean}){
  const qc=useQueryClient();
  const [tab,setTab]=useState<"pending"|"issued">("pending");
  const [search,setSearch]=useState("");
  const [page,setPage]=useState(1);
  const [selected,setSelected]=useState("");
  const list=useQuery({queryKey:["edm-b2b-invoices",tab,page,search],queryFn:()=>request<{rows:Row[];hasMore:boolean}>(base+"?"+new URLSearchParams({tab,page:String(page),search})),retry:false});
  const detail=useQuery({queryKey:["edm-b2b-order",selected],queryFn:()=>request<Detail>(base+"/"+encodeURIComponent(selected)),enabled:!!selected,retry:false});
  const onSaved=()=>{void qc.invalidateQueries({queryKey:["edm-b2b-invoices"]});void detail.refetch();};
  return <Card><CardHeader><CardTitle>B2B fatura yönetimi</CardTitle><p className="text-sm text-muted-foreground">Bekleyen listesinde yalnızca ödemesi doğrulanmış B2B siparişleri gösterilir. Mevcut belge kayıtları EDM resmî durumuyla henüz eşleştirilmedi.</p></CardHeader><CardContent className="space-y-3">
    <div className="flex flex-wrap gap-2"><Button variant={tab==="pending"?"default":"outline"} onClick={()=>{setTab("pending");setPage(1);}}>B2B Bekleyen Faturalar</Button><Button variant={tab==="issued"?"default":"outline"} onClick={()=>{setTab("issued");setPage(1);}}>B2B Kesilen Faturalar</Button></div>
    <div className="flex gap-2"><input className={field} placeholder="Sipariş numarası veya firma" aria-label="B2B sipariş ara" value={search} onChange={e=>{setSearch(e.target.value);setPage(1);}}/><Button variant="outline" onClick={()=>void list.refetch()}>Yenile</Button></div>
    {list.isLoading&&<p>Yükleniyor...</p>}{list.isError&&<p role="alert" className="text-destructive text-sm">{list.error.message}</p>}
    {tab==="issued"&&<p className="text-sm text-muted-foreground">B2B hesabına kaydedilen faturalar. EDM/GİB geçerliliği henüz teyit edilmedi; yeni taslaklar bu listeye dahil değildir.</p>}
    <div className="overflow-auto"><table className="w-full min-w-[650px] text-sm text-left"><thead className="bg-muted"><tr>{["Sipariş","Müşteri","Tarih","Tutar",tab==="pending"?"Durum":"Fatura no","İşlem"].map(h=><th key={h} className="p-3">{h}</th>)}</tr></thead><tbody>{list.data?.rows.map(r=><tr key={r.id+":"+String(r.invoice_id||"")} className="border-t"><td className="p-3">{r.order_number||r.id}</td><td className="p-3">{r.customer}</td><td className="p-3">{new Date(tab==="issued"?(r.invoice_date||r.created_at):r.created_at).toLocaleDateString("tr-TR")}</td><td className="p-3">{money(Math.round(Number(r.total_amount)*100))}</td><td className="p-3">{tab==="pending"?(r.draft_id?"Taslak hazır":r.payment_status==="bank_confirmed"?"Havale/EFT onaylandı":r.payment_status==="SUCCESS"?"Kart ödemesi başarılı":"Kontrol gerekli"):(r.invoice_number||"—")}</td><td className="p-3">{tab==="pending"?<Button size="sm" onClick={()=>setSelected(r.id)}>{r.draft_id?"Taslağı görüntüle":"Faturasını oluştur"}</Button>:r.has_document?<a className="underline" target="_blank" rel="noopener noreferrer" href={"/api/admin/orders/"+encodeURIComponent(r.id)+"/invoice/file"}>Kayıtlı PDF</a>:<span>Belge kaydı yok</span>}</td></tr>)}</tbody></table>{list.data?.rows.length===0&&<p className="p-4 text-sm text-center">Kayıt bulunamadı.</p>}</div>
    <div className="flex items-center justify-between"><Button size="sm" variant="outline" disabled={page===1} onClick={()=>setPage(p=>p-1)}>Önceki</Button><span className="text-sm">Sayfa {page}</span><Button size="sm" variant="outline" disabled={!list.data?.hasMore} onClick={()=>setPage(p=>p+1)}>Sonraki</Button></div>
    <Dialog open={!!selected} onOpenChange={open=>{if(!open)setSelected("");}}><DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto"><DialogHeader><DialogTitle>B2B sipariş faturası</DialogTitle><DialogDescription>Siparişin kayıtlı fatura adresi ve kalemleri üzerinden hazırlayın.</DialogDescription></DialogHeader>{detail.isLoading&&<p>Yükleniyor...</p>}{detail.isError&&<p role="alert" className="text-destructive">{detail.error.message}</p>}{detail.data&&<DraftForm key={detail.data.id+":"+(detail.data.draft?.id||"new")} detail={detail.data} configured={configured} onSaved={onSaved}/>}</DialogContent></Dialog>
  </CardContent></Card>;
}
