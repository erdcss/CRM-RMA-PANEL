import { useEffect, useState } from "react";
import {EdmTurmobLookup,TurmobPreviewCard,type TurmobPreview} from "@/components/edm-turmob-lookup";
import {EdmOfficialDraft} from "@/components/edm-official-draft";
import {EdmB2BInvoices} from "@/components/edm-b2b-invoices";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Receipt, Plug } from "lucide-react";

type Mode="test"|"production";
type Status = { configured: boolean; mode: Mode; sendingEnabled: false; turmobTestConfigured?: boolean; turmobLiveEnabled?: boolean };
type Result = { connected: boolean; mode: Mode; counter: number | null; counterError?: string; checkedAt: string };
async function request<T>(url: string, method = "GET", body?: unknown): Promise<T> {
  const response = await fetch(url, { method, credentials: "same-origin", cache: "no-store", ...(body===undefined?{}:{headers:{"Content-Type":"application/json"},body:JSON.stringify(body)}) });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || "İşlem başarısız.");
  return result as T;
}
type Invoice={uuid:string;number:string;issueDate:string;supplier:string;customer:string;amount:string;currency:string;profile:string;status:string;type:string};
type Direction="IN"|"OUT"|"OUT-EINVOICE"|"OUT-EARCHIVE";
type InvoiceList={mode:Mode;direction:Direction;rows:Invoice[];limitReached:boolean;limit:number;checkedAt:string};
type DocumentParams={uuid:string;number:string;archive:boolean;direction:Direction;format:"PDF"|"XML";expectedMode:Mode};
async function fetchDocument(params:DocumentParams){
  const res=await fetch("/api/admin/edm/document",{method:"POST",credentials:"same-origin",cache:"no-store",headers:{"Content-Type":"application/json"},body:JSON.stringify(params)});
  if(!res.ok){const err=await res.json().catch(()=>({}));throw new Error(err.error||"Belge indirilemedi.");}
  const expected=params.format==="PDF"?"application/pdf":"application/xml";
  if(!res.headers.get("content-type")?.toLowerCase().startsWith(expected))throw new Error("EDM beklenen belge biçimini döndürmedi.");
  return res.blob();
}
async function downloadDocument(params:DocumentParams){
  const blob=await fetchDocument(params);
  const url=URL.createObjectURL(blob);
  const a=document.createElement("a");a.href=url;a.download="EDM-"+(params.expectedMode==="test"?"TEST-":"")+params.uuid+"."+params.format.toLowerCase();document.body.appendChild(a);a.click();a.remove();
  window.setTimeout(()=>URL.revokeObjectURL(url),30000);
}
const directionOptions: {value:Direction;label:string}[]=[{value:"IN",label:"Gelen faturalar"},{value:"OUT",label:"Tüm giden faturalar"},{value:"OUT-EINVOICE",label:"Giden e-Fatura"},{value:"OUT-EARCHIVE",label:"Giden e-Arşiv"}];
function dateInTurkey(d:Date){return new Intl.DateTimeFormat("en-CA",{timeZone:"Europe/Istanbul",year:"numeric",month:"2-digit",day:"2-digit"}).format(d);}
function CheckUserPanel({configured,mode}:{configured:boolean;mode:Mode}){
  const [taxId,setTaxId]=useState("");
  const lookup=useMutation({mutationFn:(id:string)=>request<{mode:Mode;taxId:string;registered:boolean;mailboxes:{alias:string;title:string}[];checkedAt:string}>("/api/admin/edm/check-user","POST",{taxId:id,expectedMode:mode})});
  const result=lookup.data?.taxId===taxId&&lookup.data?.mode===mode?lookup.data:undefined;
  return <Card><CardHeader><CardTitle>e-Fatura mükellefiyet kontrolü / CheckUser</CardTitle><p className="text-sm text-muted-foreground">EDM kayıtlı kullanıcı ve posta kutusu sorgusu. Fatura gönderilmez, müşteri kaydı değiştirilmez.</p></CardHeader><CardContent className="space-y-3">
    <Badge variant="outline">{mode==="production"?"CANLI":"TEST"}</Badge>
    <form className="space-y-3" onSubmit={e=>{e.preventDefault();if(configured&&!lookup.isPending&&/^\d{10,11}$/.test(taxId)&&window.confirm("EDM mükellefiyet sorgusu yapılsın mı?"))lookup.mutate(taxId);}}>
      <label className="block text-sm font-medium">VKN / TCKN<input className="mt-1 block w-full max-w-sm rounded-md border bg-background px-3 py-2 text-base" inputMode="numeric" autoComplete="off" maxLength={11} disabled={lookup.isPending} value={taxId} onChange={e=>{lookup.reset();setTaxId(e.target.value.replace(/[^0-9]/g,""));}}/></label>
      <Button type="submit" disabled={!configured||lookup.isPending||!/^\d{10,11}$/.test(taxId)}>{lookup.isPending?"Sorgulanıyor…":"Mükellefiyet sorgula"}</Button>
    </form>
    {lookup.isError&&<p role="alert" className="text-sm text-destructive">{lookup.error.message}</p>}
    {result&&<div role="status" className="rounded-lg border p-3 space-y-2 text-sm">
      <p className="font-semibold">{result.registered?"EDM kayıtlı kullanıcı bulundu":"EDM aktif kayıtlı kullanıcı bulunamadı"}</p>
      <p>{result.registered?(result.mailboxes.length?"e-Fatura için aktif posta kutusu bulundu.":"Aktif posta kutusu bulunamadı; fatura türünü göndermeden önce doğrulayın."):"e-Arşiv uygunluğu ayrıca kontrol edilmelidir."}</p>
      {result.mailboxes.map(m=><div key={m.alias} className="rounded border p-2 break-all"><strong>{m.title||"Posta kutusu"}</strong><p>{m.alias}</p></div>)}
      <p className="text-xs text-muted-foreground">Sorgu zamanı: {new Date(result.checkedAt).toLocaleString("tr-TR",{timeZone:"Europe/Istanbul"})}</p>
    </div>}
  </CardContent></Card>;
}
function TurmobLivePanel({configured}:{configured:boolean}){
  const [taxId,setTaxId]=useState("");
  return <Card><CardHeader><CardTitle>TÜRMOB / Canlı VKN-TCKN sorgulama</CardTitle><p className="text-sm text-muted-foreground">Canlı EDM hesabı kullanılır. Yeni sorgu 1 kontör harcayabilir. Sonuç yalnızca ön izlemedir; müşteri kaydı veya fatura oluşturulmaz.</p></CardHeader><CardContent className="space-y-3">
    <Badge variant="outline">CANLI</Badge>
    {!configured&&<p className="text-sm text-muted-foreground">Canlı EDM bağlantısı yapılandırılmadı.</p>}
    <label className="block text-sm font-medium">VKN / TCKN<input className="mt-1 block w-full max-w-sm rounded-md border bg-background px-3 py-2 text-base" inputMode="numeric" autoComplete="off" maxLength={11} value={taxId} onChange={e=>setTaxId(e.target.value.replace(/[^0-9]/g,""))}/></label>
    <EdmTurmobLookup taxId={taxId} disabled={!configured}/>
  </CardContent></Card>;
}
function TurmobTestPanel({configured}:{configured:boolean}){
  const [taxId,setTaxId]=useState("");
  const [confirmed,setConfirmed]=useState(false);
  const probe=useMutation({mutationFn:(id:string)=>request<{mode:"test";requestAccepted:boolean;fields:string[];preview?:TurmobPreview;checkedAt:string;verified:false}>("/api/admin/edm/turmob/test","POST",{taxId:id,expectedMode:"test",confirmed:true}),onSuccess:()=>setConfirmed(false)});
  return <Card><CardHeader><CardTitle>TÜRMOB / GetTurmob entegrasyon testi</CardTitle><p className="text-sm text-muted-foreground">Bağımsız EDM test hesabı kullanılır. Canlı EDM hesabına dokunulmaz. Alan adları ve kimlik eşleşen ön izleme gösterilir; müşteri kayıtlarına veri yazılmaz.</p></CardHeader><CardContent className="space-y-3">
    <Badge variant="outline">TEST · bağımsız oturum</Badge>
    {!configured&&<p role="status" className="text-sm text-muted-foreground">Railway üzerinde EDM_TEST_USERNAME ve EDM_TEST_PASSWORD tanımlanmalıdır.</p>}
    <form className="space-y-3" onSubmit={e=>{e.preventDefault();if(configured&&confirmed&&/^\d{10,11}$/.test(taxId)&&!probe.isPending)probe.mutate(taxId);}}>
      <label className="block text-sm space-y-1">EDM tarafından verilen test VKN/TCKN<input className="w-full max-w-sm rounded-md border bg-background px-3 py-2 block" inputMode="numeric" maxLength={11} value={taxId} onChange={e=>{setTaxId(e.target.value.replace(/\D/g,""));setConfirmed(false);probe.reset();}} disabled={probe.isPending}/></label>
      <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={confirmed} disabled={probe.isPending} onChange={e=>setConfirmed(e.target.checked)}/> Test hesabında sorgu yapılmasını onaylıyorum (test kontörü düşebilir).</label>
      <Button type="submit" disabled={!configured||!confirmed||!/^\d{10,11}$/.test(taxId)||probe.isPending}>{probe.isPending?"Sorgulanıyor…":"GetTurmob test sorgusu"}</Button>
    </form>
    {probe.isError&&<p role="alert" className="text-sm text-destructive">{probe.error.message}</p>}
    {probe.data&&<div role="status" className="rounded-lg border p-3 space-y-2 text-sm"><p>EDM test isteği kabul edildi; yanıt şeması henüz doğrulanmış değil.</p><p className="text-muted-foreground">Dönen alan adları (kişisel değerler gösterilmez)</p><div className="flex flex-wrap gap-1">{probe.data.fields.map(name=><Badge key={name} variant="secondary">{name}</Badge>)}</div>{!probe.data.fields.length&&<p>Yanıt alanı bulunamadı.</p>}{probe.data.preview&&<TurmobPreviewCard key={probe.data.checkedAt} preview={probe.data.preview}/>}</div>}
  </CardContent></Card>;
}
export default function AdminEdm(){return <EdmWorkspace view="all"/>;}
export function EdmWorkspace({view="all"}:{view?:"all"|"sales"|"purchases"|"stock"}) {
  const status = useQuery({ queryKey: ["/api/admin/edm/status"], queryFn: () => request<Status>("/api/admin/edm/status"), retry: false });
  const [result, setResult] = useState<Result | null>(null);
  const test = useMutation({ mutationFn: () => request<Result>("/api/admin/edm/test", "POST",{expectedMode:status.data?.mode}), onMutate: () => setResult(null), onSuccess: setResult });
  const [direction,setDirection]=useState<Direction>(view==="sales"?"OUT":"IN");
  const [start,setStart]=useState(()=>dateInTurkey(new Date(Date.now()-6*86400000)));
  const [end,setEnd]=useState(()=>dateInTurkey(new Date()));
  const [archive,setArchive]=useState(false);
  const [search,setSearch]=useState("");
  const invoiceQuery=useMutation({mutationFn: (params:{direction:Direction;start:string;end:string;archive:boolean;expectedMode:Mode})=>request<InvoiceList>("/api/admin/edm/invoices","POST",params)});
  const download=useMutation({mutationFn:downloadDocument});
  const [preview,setPreview]=useState<{url:string;number:string}|null>(null);
  useEffect(()=>()=>{if(preview)URL.revokeObjectURL(preview.url);},[preview]);
  const pdfPreview=useMutation({mutationFn:async(params:DocumentParams)=>({url:URL.createObjectURL(await fetchDocument(params)),number:params.number||params.uuid}),onSuccess:setPreview});
  type StockLine={name:string;quantity:string;unit:string;amount:string;lineId:string};
  const [evidence,setEvidence]=useState<{uuid:string;number:string;direction:Direction;type:string;lines:StockLine[]}[]>([]);
  const stockDetails=useMutation({mutationFn:async(params:DocumentParams)=>{
    const blob=await fetchDocument({...params,format:"XML"});
    const buffer=await blob.arrayBuffer();const b=new Uint8Array(buffer);
    const encoding=b[0]===255&&b[1]===254?"utf-16le":b[0]===254&&b[1]===255?"utf-16be":"utf-8";
    const xml=new TextDecoder(encoding,{fatal:true}).decode(buffer);
    if(/<!DOCTYPE|<!ENTITY/i.test(xml))throw Error("Desteklenmeyen XML.");
    const doc=new DOMParser().parseFromString(xml,"application/xml");
    const basic="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2",aggregate="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2";
    const root=doc.documentElement;
    const direct=(el:Element,ns:string,name:string)=>Array.from(el.children).find(c=>c.namespaceURI===ns&&c.localName===name);
    const val=(el:Element,ns:string,name:string)=>direct(el,ns,name)?.textContent||"";
    if(doc.getElementsByTagName("parsererror").length||root.localName!=="Invoice"||root.namespaceURI!=="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2"||val(root,basic,"UUID").toLowerCase()!==params.uuid.toLowerCase())throw Error("Fatura XML kimliği doğrulanamadı.");
    const lines=Array.from(root.children).filter(el=>el.namespaceURI===aggregate&&el.localName==="InvoiceLine").map((el,i)=>{
      const item=direct(el,aggregate,"Item"),quantity=direct(el,basic,"InvoicedQuantity");
      return {lineId:val(el,basic,"ID")||String(i+1),name:item?val(item,basic,"Name")||val(item,basic,"Description"):"",quantity:quantity?.textContent||"",unit:quantity?.getAttribute("unitCode")||"",amount:val(el,basic,"LineExtensionAmount")};
    });
    if(lines.length>1000)throw Error("Belge satır sınırı aşıldı.");
    return {uuid:params.uuid,number:params.number,direction:params.direction,type:val(root,basic,"InvoiceTypeCode"),lines};
  },onSuccess:data=>setEvidence(old=>[...old.filter(r=>r.uuid.toLowerCase()!==data.uuid.toLowerCase()),data])});
  const documentBusy=download.isPending||pdfPreview.isPending||stockDetails.isPending;
  const [showDraft,setShowDraft]=useState(false);
  const clear=()=>{invoiceQuery.reset();download.reset();pdfPreview.reset();stockDetails.reset();setEvidence([]);setPreview(null);setSearch("");};
  const rows=invoiceQuery.data?.rows.filter(row=>[row.number,row.uuid,row.supplier,row.customer,row.status,row.profile].some(v=>v.toLocaleLowerCase("tr-TR").includes(search.toLocaleLowerCase("tr-TR"))))||[];
  const validDates=Boolean(start&&end&&start<=end&&(Date.parse(end)-Date.parse(start))/86400000<=30);
  const field="rounded-md border bg-background px-3 py-2 text-sm w-full";
  return <main className={view==="all"?"h-full overflow-y-auto p-4 md:p-6 space-y-5":"min-w-0 space-y-5"}>
    <div className="flex items-center gap-3"><Receipt className="h-7 w-7"/><div><h1 className="text-2xl font-bold">{view==="sales"?"Satış Faturaları":view==="purchases"?"Satın Alma Faturaları":view==="stock"?"Resmi Stok Hareketleri":"EDM e-Belge Merkezi"}</h1><p className="text-sm text-muted-foreground">Merkezi şirket EDM hesabı · {status.data?.mode==="production"?"CANLI — salt okunur":"TEST — resmi kayıt değildir"}</p></div></div>
    {view==="all"&&<Card><CardHeader><CardTitle className="flex items-center gap-2"><Plug className="h-5 w-5"/>Bağlantı ayarları</CardTitle></CardHeader>
    <CardContent className="space-y-4">
      <div className="flex flex-wrap gap-2"><Badge variant="outline">{status.data?.mode==="production"?"CANLI":"TEST"}</Badge><Badge variant="secondary">{status.isLoading ? "Kontrol ediliyor" : status.isError ? "Durum alınamadı" : status.data?.configured ? "Bilgiler tanımlı" : "Bilgiler eksik"}</Badge><Badge variant="outline">Fatura gönderimi kapalı</Badge></div>
      <p className="text-sm text-muted-foreground">EDM erişim bilgileri Railway sunucu değişkenleri üzerinden tanımlanır. Bu ekrana veya kaynak koda şifre yazılmaz.</p>
      <div className="flex flex-wrap gap-2"><Button onClick={() => test.mutate()} disabled={!status.data?.configured || test.isPending || invoiceQuery.isPending || documentBusy}>{test.isPending ? "Bağlanıyor..." : "Bağlantıyı test et"}</Button><Button variant="outline" onClick={() => { setResult(null); test.reset(); void status.refetch(); }}>Durumu yenile</Button></div>
      {status.isError && <p role="alert" className="text-sm text-destructive">EDM yapılandırması okunamadı.</p>}
      {test.isError && <p role="alert" className="text-sm text-destructive">{test.error.message}</p>}
      {result && <div role="status" className="rounded-lg border p-3 space-y-1"><p className="font-medium">EDM bağlantısı başarılı</p><p>Kalan kontör: {result.counter === null ? "Sorgulanamadı" : result.counter}</p>{result.counterError && <p className="text-sm text-destructive">{result.counterError}</p>}<p className="text-xs text-muted-foreground">{new Date(result.checkedAt).toLocaleString("tr-TR")}</p></div>}
    </CardContent></Card>}
    {view==="all"&&<TurmobTestPanel configured={Boolean(status.data?.turmobTestConfigured)}/>}
    {view==="all"&&<TurmobLivePanel configured={Boolean(status.data?.turmobLiveEnabled)}/>}
    {view==="all"&&status.data&&<CheckUserPanel key={status.data.mode} configured={status.data.configured} mode={status.data.mode}/>}
    {view!=="all"&&status.isError&&<p role="alert" className="text-sm text-destructive">EDM bağlantı durumu alınamadı. Muhasebe → EDM e-Belge ekranını kontrol edin.</p>}
    {view==="sales"&&<><Button type="button" onClick={()=>setShowDraft(v=>!v)}>{showDraft?"Taslağı kapat":"Yeni resmi fatura hazırla"}</Button>{showDraft&&<EdmOfficialDraft key={status.data?.mode||"test"} mode={status.data?.mode||"test"} configured={Boolean(status.data?.configured)}/>}</>}
    <Card><CardHeader><CardTitle>EDM Fatura Listesi</CardTitle><p className="text-sm text-muted-foreground">{status.data?.mode==="production"?"Şirketin EDM hesabındaki belgeler. Mağazaya göre ayrıştırılmaz.":"EDM test belgeleri; gerçek şirket faturaları değildir."} Cari ve fiili stok kayıtları değişmez.</p></CardHeader>
    <CardContent className="space-y-4">
      <div className="flex flex-wrap gap-2">{directionOptions.filter(item=>view==="purchases"?item.value==="IN":view==="sales"?item.value!=="IN":true).map(item=><Button key={item.value} variant={direction===item.value?"default":"outline"} disabled={invoiceQuery.isPending||documentBusy} onClick={()=>{setDirection(item.value);clear();}}>{item.label}</Button>)}</div>
      <form className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 items-end" onSubmit={e=>{e.preventDefault();if(validDates&&!invoiceQuery.isPending&&!test.isPending&&!documentBusy&&status.data?.configured){setSearch("");invoiceQuery.mutate({direction,start,end,archive,expectedMode:status.data!.mode});}}}>
        <label className="text-sm space-y-1">Oluşturulma başlangıcı<input className={field} type="date" required value={start} max={end} disabled={invoiceQuery.isPending||documentBusy} onChange={e=>{setStart(e.target.value);clear();}}/></label>
        <label className="text-sm space-y-1">Oluşturulma bitişi<input className={field} type="date" required value={end} min={start} disabled={invoiceQuery.isPending||documentBusy} onChange={e=>{setEnd(e.target.value);clear();}}/></label>
        <label className="flex items-center gap-2 text-sm py-2"><input type="checkbox" checked={archive} disabled={invoiceQuery.isPending||documentBusy} onChange={e=>{setArchive(e.target.checked);clear();}}/> Arşiv dahil</label>
        <Button type="submit" disabled={!validDates||!status.data?.configured||invoiceQuery.isPending||test.isPending||documentBusy}>{invoiceQuery.isPending?"Sorgulanıyor...":"Faturaları getir"}</Button>
      </form>
      <p className="text-xs text-muted-foreground">EDM oluşturulma tarihine göre bir sorguda en fazla 31 gün ve 100 belge. Okunmuş belgeler dahil edilir; belge durumu değiştirilmez.</p>
      {download.isError&&<p role="alert" className="text-sm text-destructive">{download.variables?.format} indirme: {download.error.message}</p>}
      {documentBusy&&<p role="status" className="text-sm">Belge EDM üzerinden alınıyor...</p>}
      {invoiceQuery.isError&&<p role="alert" className="text-sm text-destructive">{invoiceQuery.error.message}</p>}
      {invoiceQuery.data&&invoiceQuery.data.mode===status.data?.mode&&<>
        {invoiceQuery.data.limitReached&&<p role="status" className="rounded-md border p-3 text-sm">Sorgu limitine ulaşıldı. Tüm faturaları görmek için daha dar tarih aralığı seçin; bu liste eksik olabilir.</p>}
        <div className="flex flex-wrap items-center gap-3 justify-between"><p className="text-sm font-medium">{invoiceQuery.data.rows.length} belge alındı · {rows.length} gösteriliyor</p><input className="rounded-md border bg-background px-3 py-2 text-sm" aria-label="Faturalarda ara" placeholder="Fatura no, firma, ETTN..." value={search} onChange={e=>setSearch(e.target.value)}/></div>
        <div className="overflow-x-auto rounded-md border"><table className="w-full text-sm text-left min-w-[840px]"><thead className="bg-muted"><tr>{["Fatura no / ETTN","Tarih","Gönderen","Alıcı","Tutar","Tür / Profil","Durum","İşlemler"].map(label=><th key={label} className="p-3 font-medium whitespace-nowrap">{label}</th>)}</tr></thead><tbody>{rows.map(row=><tr key={row.uuid} className="border-t"><td className="p-3"><div className="font-medium">{row.number||"—"}</div><div className="text-xs text-muted-foreground">{row.uuid}</div></td><td className="p-3 whitespace-nowrap">{row.issueDate.slice(0,10)||"—"}</td><td className="p-3">{row.supplier||"—"}</td><td className="p-3">{row.customer||"—"}</td><td className="p-3 whitespace-nowrap tabular-nums">{row.amount?row.amount+" "+row.currency:"—"}</td><td className="p-3">{[row.type,row.profile].filter(Boolean).join(" / ")||"—"}</td><td className="p-3">{row.status||"—"}</td><td className="p-3"><div className="flex gap-2">{(["PDF","XML"] as const).map(format=><Button key={format} size="sm" variant="outline" disabled={documentBusy||test.isPending||invoiceQuery.isPending} onClick={()=>download.mutate({uuid:row.uuid,number:row.number,archive,direction:invoiceQuery.data!.direction,format,expectedMode:invoiceQuery.data!.mode})}>{format} indir</Button>)}<Button size="sm" variant="outline" disabled={documentBusy||test.isPending||invoiceQuery.isPending} onClick={()=>pdfPreview.mutate({uuid:row.uuid,number:row.number,archive,direction:invoiceQuery.data!.direction,format:"PDF",expectedMode:invoiceQuery.data!.mode})}>Ön izle / Yazdır</Button>{view==="stock"&&<Button size="sm" variant="outline" disabled={documentBusy||test.isPending||invoiceQuery.isPending} onClick={()=>stockDetails.mutate({uuid:row.uuid,number:row.number,archive,direction:invoiceQuery.data!.direction,format:"XML",expectedMode:invoiceQuery.data!.mode})}>Stok kalemleri</Button>}</div></td></tr>)}</tbody></table>{!rows.length&&<p className="p-6 text-center text-sm text-muted-foreground">Seçilen kriterlerde fatura bulunamadı.</p>}</div>
      </>}
    </CardContent></Card>
    {view==="sales"&&status.data?.mode==="production"&&<EdmB2BInvoices configured={Boolean(status.data.configured)}/>}
    {pdfPreview.isError&&<p role="alert" className="text-destructive text-sm">{pdfPreview.error.message}</p>}
    {stockDetails.isError&&<p role="alert" className="text-destructive text-sm">{stockDetails.error.message}</p>}
    {preview&&<div role="dialog" aria-modal="true" aria-label="Fatura ön izlemesi" className="fixed inset-0 z-50 flex flex-col bg-background p-4"><div className="flex items-center justify-between gap-2 pb-3"><strong>{preview.number} — PDF ön izlemesi</strong><div className="flex gap-2"><a className="rounded border px-3 py-2 text-sm" href={preview.url} target="_blank" rel="noopener noreferrer">Yeni sekmede aç / Yazdır</a><Button onClick={()=>setPreview(null)}>Kapat</Button></div></div><iframe title="EDM PDF ön izlemesi" className="w-full flex-1 border" src={preview.url}/><p className="text-xs">Tarayıcı PDF görüntüleyicisindeki yazdırma düğmesini kullanın.</p></div>}
    {view==="stock"&&<Card><CardHeader><CardTitle>Belgeye dayalı stok kalemleri</CardTitle><p className="text-sm text-muted-foreground">Fatura satırları seçilen belgelerden alınır. Mal/hizmet ayrımı, ürün eşleştirmesi ve resmi durum doğrulaması yapılmadan fiili stok veya stok bakiyesi sayılmaz.</p></CardHeader><CardContent className="overflow-auto"><table className="w-full text-sm text-left"><thead><tr>{["Fatura","Yön","Belge türü","Mal / hizmet","Miktar","Birim","Net tutar"].map(x=><th key={x} className="p-2">{x}</th>)}</tr></thead><tbody>{evidence.flatMap(r=>r.lines.map((l,i)=><tr className="border-t" key={r.uuid+":"+i}><td className="p-2">{r.number||r.uuid}</td><td className="p-2">{r.direction==="IN"?"Alış belgesi":"Satış belgesi"}</td><td className="p-2">{r.type}</td><td className="p-2">{l.name}</td><td className="p-2">{l.quantity}</td><td className="p-2">{l.unit}</td><td className="p-2">{l.amount}</td></tr>))}</tbody></table>{!evidence.length&&<p className="p-4 text-sm">Bir faturada Stok kalemleri düğmesine basın.</p>}</CardContent></Card>}
    {view==="all"&&<Card><CardHeader><CardTitle>Planlanan e-belge işlemleri</CardTitle></CardHeader><CardContent className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {["EDM üzerinden fatura gönderme","İade faturaları","E-İrsaliye","Belge durumları"].map(label => <div key={label} className="rounded-lg border p-4"><p className="font-medium">{label}</p><p className="text-xs text-muted-foreground mt-1">Henüz etkin değil</p></div>)}
    </CardContent></Card>}
  </main>;
}
