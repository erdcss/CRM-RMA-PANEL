import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Receipt, Plug } from "lucide-react";

type Status = { configured: boolean; mode: "test"; sendingEnabled: false };
type Result = { connected: boolean; mode: "test"; counter: number | null; counterError?: string; checkedAt: string };
async function request<T>(url: string, method = "GET", body?: unknown): Promise<T> {
  const response = await fetch(url, { method, credentials: "same-origin", cache: "no-store", ...(body===undefined?{}:{headers:{"Content-Type":"application/json"},body:JSON.stringify(body)}) });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || "İşlem başarısız.");
  return result as T;
}
type Invoice={uuid:string;number:string;issueDate:string;supplier:string;customer:string;amount:string;currency:string;profile:string;status:string;type:string};
type Direction="IN"|"OUT"|"OUT-EINVOICE"|"OUT-EARCHIVE";
type InvoiceList={mode:"test";direction:Direction;rows:Invoice[];limitReached:boolean;limit:number;checkedAt:string};
async function downloadDocument(params:{uuid:string;number:string;archive:boolean;direction:Direction;format:"PDF"|"XML"}){
  const res=await fetch("/api/admin/edm/document",{method:"POST",credentials:"same-origin",cache:"no-store",headers:{"Content-Type":"application/json"},body:JSON.stringify(params)});
  if(!res.ok){const err=await res.json().catch(()=>({}));throw new Error(err.error||"Belge indirilemedi.");}
  const expected=params.format==="PDF"?"application/pdf":"application/xml";
  if(!res.headers.get("content-type")?.toLowerCase().startsWith(expected))throw new Error("EDM beklenen belge biçimini döndürmedi.");
  const blob=await res.blob();
  const url=URL.createObjectURL(blob);
  const a=document.createElement("a");a.href=url;a.download="EDM-TEST-"+params.uuid+"."+params.format.toLowerCase();document.body.appendChild(a);a.click();a.remove();
  window.setTimeout(()=>URL.revokeObjectURL(url),30000);
}
const directionOptions: {value:Direction;label:string}[]=[{value:"IN",label:"Gelen faturalar"},{value:"OUT",label:"Tüm giden faturalar"},{value:"OUT-EINVOICE",label:"Giden e-Fatura"},{value:"OUT-EARCHIVE",label:"Giden e-Arşiv"}];
function dateInTurkey(d:Date){return new Intl.DateTimeFormat("en-CA",{timeZone:"Europe/Istanbul",year:"numeric",month:"2-digit",day:"2-digit"}).format(d);}
export default function AdminEdm() {
  const status = useQuery({ queryKey: ["/api/admin/edm/status"], queryFn: () => request<Status>("/api/admin/edm/status"), retry: false });
  const [result, setResult] = useState<Result | null>(null);
  const test = useMutation({ mutationFn: () => request<Result>("/api/admin/edm/test", "POST"), onMutate: () => setResult(null), onSuccess: setResult });
  const [direction,setDirection]=useState<Direction>("IN");
  const [start,setStart]=useState(()=>dateInTurkey(new Date(Date.now()-6*86400000)));
  const [end,setEnd]=useState(()=>dateInTurkey(new Date()));
  const [archive,setArchive]=useState(false);
  const [search,setSearch]=useState("");
  const invoiceQuery=useMutation({mutationFn: (params:{direction:Direction;start:string;end:string;archive:boolean})=>request<InvoiceList>("/api/admin/edm/invoices","POST",params)});
  const download=useMutation({mutationFn:downloadDocument});
  const clear=()=>{invoiceQuery.reset();download.reset();setSearch("");};
  const rows=invoiceQuery.data?.rows.filter(row=>[row.number,row.uuid,row.supplier,row.customer,row.status,row.profile].some(v=>v.toLocaleLowerCase("tr-TR").includes(search.toLocaleLowerCase("tr-TR"))))||[];
  const validDates=Boolean(start&&end&&start<=end&&(Date.parse(end)-Date.parse(start))/86400000<=30);
  const field="rounded-md border bg-background px-3 py-2 text-sm w-full";
  return <main className="h-full overflow-y-auto p-4 md:p-6 space-y-5">
    <div className="flex items-center gap-3"><Receipt className="h-7 w-7"/><div><h1 className="text-2xl font-bold">EDM e-Belge Merkezi</h1><p className="text-sm text-muted-foreground">Elektronik fatura entegrasyonu · Test ortamı</p></div></div>
    <Card><CardHeader><CardTitle className="flex items-center gap-2"><Plug className="h-5 w-5"/>Bağlantı ayarları</CardTitle></CardHeader>
    <CardContent className="space-y-4">
      <div className="flex flex-wrap gap-2"><Badge variant="outline">TEST</Badge><Badge variant="secondary">{status.isLoading ? "Kontrol ediliyor" : status.isError ? "Durum alınamadı" : status.data?.configured ? "Bilgiler tanımlı" : "Bilgiler eksik"}</Badge><Badge variant="outline">Fatura gönderimi kapalı</Badge></div>
      <p className="text-sm text-muted-foreground">EDM test kullanıcı adı ve şifresi Railway sunucu değişkenleri üzerinden tanımlanır. Bu ekrana veya kaynak koda şifre yazılmaz.</p>
      <div className="flex flex-wrap gap-2"><Button onClick={() => test.mutate()} disabled={!status.data?.configured || test.isPending || invoiceQuery.isPending || download.isPending}>{test.isPending ? "Bağlanıyor..." : "Bağlantıyı test et"}</Button><Button variant="outline" onClick={() => { setResult(null); test.reset(); void status.refetch(); }}>Durumu yenile</Button></div>
      {status.isError && <p role="alert" className="text-sm text-destructive">EDM yapılandırması okunamadı.</p>}
      {test.isError && <p role="alert" className="text-sm text-destructive">{test.error.message}</p>}
      {result && <div role="status" className="rounded-lg border p-3 space-y-1"><p className="font-medium">Test bağlantısı başarılı</p><p>Kalan kontör: {result.counter === null ? "Sorgulanamadı" : result.counter}</p>{result.counterError && <p className="text-sm text-destructive">{result.counterError}</p>}<p className="text-xs text-muted-foreground">{new Date(result.checkedAt).toLocaleString("tr-TR")}</p></div>}
    </CardContent></Card>
    <Card><CardHeader><CardTitle>EDM Fatura Listesi</CardTitle><p className="text-sm text-muted-foreground">Test belgelerini EDM'den doğrudan sorgulayın. Cari, stok ve resmi fatura kayıtları değişmez.</p></CardHeader>
    <CardContent className="space-y-4">
      <div className="flex flex-wrap gap-2">{directionOptions.map(item=><Button key={item.value} variant={direction===item.value?"default":"outline"} disabled={invoiceQuery.isPending||download.isPending} onClick={()=>{setDirection(item.value);clear();}}>{item.label}</Button>)}</div>
      <form className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 items-end" onSubmit={e=>{e.preventDefault();if(validDates&&!invoiceQuery.isPending&&!test.isPending&&!download.isPending&&status.data?.configured){setSearch("");invoiceQuery.mutate({direction,start,end,archive});}}}>
        <label className="text-sm space-y-1">Oluşturulma başlangıcı<input className={field} type="date" required value={start} max={end} disabled={invoiceQuery.isPending||download.isPending} onChange={e=>{setStart(e.target.value);clear();}}/></label>
        <label className="text-sm space-y-1">Oluşturulma bitişi<input className={field} type="date" required value={end} min={start} disabled={invoiceQuery.isPending||download.isPending} onChange={e=>{setEnd(e.target.value);clear();}}/></label>
        <label className="flex items-center gap-2 text-sm py-2"><input type="checkbox" checked={archive} disabled={invoiceQuery.isPending||download.isPending} onChange={e=>{setArchive(e.target.checked);clear();}}/> Arşiv dahil</label>
        <Button type="submit" disabled={!validDates||!status.data?.configured||invoiceQuery.isPending||test.isPending||download.isPending}>{invoiceQuery.isPending?"Sorgulanıyor...":"Faturaları getir"}</Button>
      </form>
      <p className="text-xs text-muted-foreground">EDM oluşturulma tarihine göre bir sorguda en fazla 31 gün ve 100 belge. Okunmuş belgeler dahil edilir; belge durumu değiştirilmez.</p>
      {download.isError&&<p role="alert" className="text-sm text-destructive">{download.variables?.format} indirme: {download.error.message}</p>}
      {download.isPending&&<p role="status" className="text-sm">Belge EDM üzerinden alınıyor...</p>}
      {invoiceQuery.isError&&<p role="alert" className="text-sm text-destructive">{invoiceQuery.error.message}</p>}
      {invoiceQuery.data&&<>
        {invoiceQuery.data.limitReached&&<p role="status" className="rounded-md border p-3 text-sm">Sorgu limitine ulaşıldı. Tüm faturaları görmek için daha dar tarih aralığı seçin; bu liste eksik olabilir.</p>}
        <div className="flex flex-wrap items-center gap-3 justify-between"><p className="text-sm font-medium">{invoiceQuery.data.rows.length} belge alındı · {rows.length} gösteriliyor</p><input className="rounded-md border bg-background px-3 py-2 text-sm" aria-label="Faturalarda ara" placeholder="Fatura no, firma, ETTN..." value={search} onChange={e=>setSearch(e.target.value)}/></div>
        <div className="overflow-x-auto rounded-md border"><table className="w-full text-sm text-left min-w-[840px]"><thead className="bg-muted"><tr>{["Fatura no / ETTN","Tarih","Gönderen","Alıcı","Tutar","Tür / Profil","Durum","İşlemler"].map(label=><th key={label} className="p-3 font-medium whitespace-nowrap">{label}</th>)}</tr></thead><tbody>{rows.map(row=><tr key={row.uuid} className="border-t"><td className="p-3"><div className="font-medium">{row.number||"—"}</div><div className="text-xs text-muted-foreground">{row.uuid}</div></td><td className="p-3 whitespace-nowrap">{row.issueDate.slice(0,10)||"—"}</td><td className="p-3">{row.supplier||"—"}</td><td className="p-3">{row.customer||"—"}</td><td className="p-3 whitespace-nowrap tabular-nums">{row.amount?row.amount+" "+row.currency:"—"}</td><td className="p-3">{[row.type,row.profile].filter(Boolean).join(" / ")||"—"}</td><td className="p-3">{row.status||"—"}</td><td className="p-3"><div className="flex gap-2">{(["PDF","XML"] as const).map(format=><Button key={format} size="sm" variant="outline" disabled={download.isPending||test.isPending||invoiceQuery.isPending} onClick={()=>download.mutate({uuid:row.uuid,number:row.number,archive,direction:invoiceQuery.data!.direction,format})}>{format} indir</Button>)}</div></td></tr>)}</tbody></table>{!rows.length&&<p className="p-6 text-center text-sm text-muted-foreground">Seçilen kriterlerde fatura bulunamadı.</p>}</div>
      </>}
    </CardContent></Card>
    <Card><CardHeader><CardTitle>Planlanan e-belge işlemleri</CardTitle></CardHeader><CardContent className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {["Mükellef sorgulama","Fatura oluşturma","İade faturaları","E-İrsaliye","Belge durumları"].map(label => <div key={label} className="rounded-lg border p-4"><p className="font-medium">{label}</p><p className="text-xs text-muted-foreground mt-1">Henüz etkin değil</p></div>)}
    </CardContent></Card>
  </main>;
}
