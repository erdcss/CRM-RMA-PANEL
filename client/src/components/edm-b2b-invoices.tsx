import {validCarrierVkn} from "../../../shared/edm-carrier-vkn";
import {useState} from "react";
import {EdmTurmobLookup} from "@/components/edm-turmob-lookup";
import {calculateOrderInvoice,installmentFeeName,selectInvoiceLines,type BillingUnit} from "../../../shared/edm-b2b-billing";
import {Trash2,Undo2} from "lucide-react";
import {useMutation,useQuery,useQueryClient} from "@tanstack/react-query";
import {Button} from "@/components/ui/button";
import {Card,CardHeader,CardTitle,CardContent} from "@/components/ui/card";
import {Dialog,DialogContent,DialogHeader,DialogTitle,DialogDescription} from "@/components/ui/dialog";
type Technical={stage?:string;operation?:string|null;category?:string;providerCode?:string|null;warningGroups?:string|null;providerWarning?:string|null;recordedAt?:string;sendInvoiceReached?:boolean};
type UblIssue={level:"error"|"warning";code:string;message:string;path:string};
type XmlCheck={valid:boolean;errors:UblIssue[];warnings:UblIssue[];profile:string;uuid:string;previewUuid:boolean;bytes:number;checkedAt:string;scope:string};
type StatusCheck={uuid:string;result:"found"|"absent"|"uncertain";status?:string;number?:string;resendAllowed:boolean;checkedAt:string;message?:string;error?:string};
type Recipient={name:string;taxId:string;taxOffice:string;city:string;district:string;address:string};
type Row={id:string;order_number:string;customer:string;total_amount:string;created_at:string;status?:string;payment_status?:string;draft_id?:string;invoice_number?:string;invoice_date?:string;invoice_id?:string;has_document?:boolean;send_uuid?:string;send_state?:string;excluded_count?:number;document_state?:"draft"|"recorded"|"official"|"submitted"};
type Detail={internetDefaults?:{invoiceDate:string;paymentDate:string;carrierName:string;carrierTaxId:string;shippingMethod:string};cariSource?:string|null;submission?:{uuid:string;state:string;number?:string;diagnostic?:string|null;technical?:Technical|null}|null;id:string;orderNumber:string;recipient:Recipient;lines:{name:string;quantity:number;grossMinor:number;unit?:BillingUnit;boxes?:number;unitsPerBox?:number}[];totalMinor:number;grossBeforeMinor:number;discountMinor:number;discountRate:number|null;feeMinor?:number;installmentCount?:number|null;needsInstallmentCheck?:boolean;reasons:string[];draft:null|{id:string;payload:{recipient:Recipient;profile:string;totals?:NonNullable<ReturnType<typeof calculateOrderInvoice>>;feeMinor?:number;lines:{vat:number;quantity:number;name:string}[];excludedLines?:{name:string;quantity:number;unit?:BillingUnit;grossMinor:number}[]}}};
const quantityText=(l:{quantity:number;unit?:BillingUnit})=>l.quantity.toLocaleString("tr-TR")+" "+(l.unit==="adet"?"adet":"koli");
const money=(n:number)=>(n/100).toLocaleString("tr-TR",{style:"currency",currency:"TRY"});
const field="w-full rounded-md border bg-background p-2 text-sm";
async function request<T>(path:string,body?:unknown):Promise<T>{
  const r=await fetch(path,{credentials:"same-origin",cache:"no-store",...(body===undefined?{}:{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)})});
  const data=await r.json();if(!r.ok)throw Object.assign(Error(data.error||"İşlem tamamlanamadı."),{canReview:data.canReview===true});return data;
}
const base="/api/admin/edm/b2b-orders";
type MailboxResult={taxId:string;mode:string;registered:boolean;mailboxes:{title:string;alias:string}[]};
const mailboxKey=(taxId:string)=>["edm-active-mailboxes",taxId];
const getMailboxes=(taxId:string)=>request<MailboxResult>("/api/admin/edm/check-user",{taxId,expectedMode:"production"});
const categoryText:Record<string,string>={SOAP_FAULT:"EDM SOAP hatası",HTTP_ERROR:"HTTP hatası",HTTP_AUTH:"Yetki hatası",SOAP_FORMAT:"Beklenmeyen yanıt",TIMEOUT:"Zaman aşımı",NETWORK:"Ağ hatası",UNKNOWN:"Bilinmeyen"};
function EdmTechnicalPanel({detail,onSaved}:{detail:Detail;onSaved:()=>void}){
  const t=detail.submission?.technical;
  const [resend,setResend]=useState(false);
  const status=useMutation({mutationFn:async()=>{
    const r=await fetch(base+"/"+encodeURIComponent(detail.id)+"/edm-status",{method:"POST",credentials:"same-origin",cache:"no-store",headers:{"Content-Type":"application/json"},body:"{}"});
    const data=await r.json() as StatusCheck&{error?:string};
    if(!r.ok&&!data.result)throw Error(data.error||"EDM durum sorgusu tamamlanamadı.");
    return data;
  },onMutate:()=>setResend(false)});
  const s=status.data;
  return <div className="space-y-2 rounded-lg border border-slate-300 p-3 text-sm dark:border-slate-700">
    <strong>EDM teknik hata ayrıntıları</strong>
    {t?<dl className="grid gap-1 text-xs sm:grid-cols-[10rem_1fr]">
      <dt className="text-muted-foreground">İşlem aşaması</dt><dd>{t.stage||"—"}</dd>
      <dt className="text-muted-foreground">Hata türü</dt><dd>{(t.category&&categoryText[t.category])||t.category||"—"}</dd>
      <dt className="text-muted-foreground">EDM hata kodu</dt><dd>{t.providerCode||"Kod alınamadı"}</dd>
      <dt className="text-muted-foreground">Uyarı grupları</dt><dd>{t.warningGroups||"Sınıflandırılamadı"}</dd>
      <dt className="text-muted-foreground">EDM uyarısı</dt><dd className="break-words">{t.providerWarning||"EDM yanıtında uyarı metni bulunamadı."}</dd>
      <dt className="text-muted-foreground">SendInvoice</dt><dd>{t.sendInvoiceReached?"Gönderim aşamasına ulaşıldı":"Gönderim aşamasına ulaşılmadı"}</dd>
      {t.recordedAt&&<><dt className="text-muted-foreground">Kayıt zamanı</dt><dd>{new Date(t.recordedAt).toLocaleString("tr-TR")}</dd></>}
    </dl>:<p className="text-xs text-muted-foreground">Bu deneme ayrıntılı teknik kayıt eklenmeden önce yapıldı. Yalnızca özet tanı mevcut.</p>}
    <p className="text-xs text-muted-foreground">Kimlik numaraları, ETTN, oturum ve posta kutusu bilgileri gizlenmiştir.</p>
    <div className="flex flex-wrap gap-2"><Button type="button" variant="outline" size="sm" disabled={status.isPending} onClick={()=>status.mutate()}>{status.isPending?"EDM sorgulanıyor…":"Fatura durumunu sorgula"}</Button></div>
    {status.isError&&<p role="alert" className="text-xs text-destructive">{status.error.message}</p>}
    {s&&<div role="status" className={"rounded-md border p-2 text-xs "+(s.result==="absent"?"border-blue-300":"border-amber-400")}>
      <p><strong>{s.result==="found"?"EDM'de belge bulundu":s.result==="absent"?"EDM'de belge bulunamadı":"Durum kesinleşmedi"}</strong>{s.status?" · "+s.status:""}{s.number?" · "+s.number:""}</p>
      <p>{s.message||s.error}</p><p className="text-muted-foreground">Sorgu: {new Date(s.checkedAt).toLocaleString("tr-TR")}</p>
      {s.resendAllowed&&!resend&&<Button type="button" size="sm" className="mt-2" onClick={()=>setResend(true)}>Güvenli yeniden gönderim formunu aç</Button>}
    </div>}
    {s?.resendAllowed&&resend&&<div className="space-y-2 rounded-lg border border-amber-400 p-3"><p className="text-xs">Aynı ETTN kullanılır, yeni ETTN üretilmez. Gönderim anında EDM durumu yeniden kontrol edilir; belge bulunursa gönderim engellenir. Önce XML doğrulamasını çalıştırın.</p><DirectSendForm detail={{...detail,submission:null}} recoveryUuid={detail.submission!.uuid} onSaved={onSaved}/></div>}
  </div>;
}
function XmlTools({orderId,body,disabled}:{orderId:string;body:Record<string,unknown>;disabled:boolean}){
  const check=useMutation({mutationFn:()=>request<XmlCheck>(base+"/"+encodeURIComponent(orderId)+"/xml-check",body)});
  const [downloading,setDownloading]=useState(false),[downloadError,setDownloadError]=useState("");
  const download=async()=>{
    setDownloading(true);setDownloadError("");
    try{
      const r=await fetch(base+"/"+encodeURIComponent(orderId)+"/xml-download",{method:"POST",credentials:"same-origin",cache:"no-store",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
      if(!r.ok){const d=await r.json().catch(()=>({}));throw Error(d.error||"XML indirilemedi.");}
      const name=/filename="([^"]+)"/.exec(r.headers.get("Content-Disposition")||"")?.[1]||"UBL-TR-TASLAK.xml";
      const url=URL.createObjectURL(await r.blob());const a=document.createElement("a");a.href=url;a.download=name;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
    }catch(e){setDownloadError((e as Error).message);}finally{setDownloading(false);}
  };
  const d=check.data;
  return <div className="space-y-2 rounded-lg border border-dashed p-3 text-sm">
    <strong className="text-xs">Teknik kontroller (fatura göndermez)</strong>
    <div className="flex flex-wrap gap-2">
      <Button type="button" variant="outline" size="sm" disabled={disabled||check.isPending} onClick={()=>check.mutate()}>{check.isPending?"Doğrulanıyor…":"XML doğrula"}</Button>
      <Button type="button" variant="outline" size="sm" disabled={disabled||downloading} onClick={()=>void download()}>{downloading?"Hazırlanıyor…":"UBL-TR XML indir"}</Button>
    </div>
    {check.isError&&<p role="alert" className="text-xs text-destructive">{check.error.message}</p>}
    {downloadError&&<p role="alert" className="text-xs text-destructive">{downloadError}</p>}
    {d&&<div role="status" className={"rounded-md border p-2 text-xs "+(d.valid?"border-green-400":"border-red-400")}>
      <p><strong>{d.valid?"XML yerel kontrollerden geçti":"XML hataları var; gönderim engellenir"}</strong> · {d.errors.length} hata, {d.warnings.length} uyarı · {(d.bytes/1024).toFixed(1)} KB</p>
      {[...d.errors,...d.warnings].slice(0,30).map((i,k)=><p key={k} className={i.level==="error"?"text-destructive":"text-amber-700 dark:text-amber-300"}>{i.level==="error"?"Hata":"Uyarı"}: {i.message} <span className="text-muted-foreground">({i.path})</span></p>)}
      <p className="text-muted-foreground">{d.scope}{d.previewUuid?" Önizlemede geçici ETTN kullanıldı.":" Kayıtlı ETTN kullanıldı."}</p>
    </div>}
  </div>;
}
function DirectSendForm({detail,onSaved,recoveryUuid}:{detail:Detail;onSaved:()=>void;recoveryUuid?:string}){
  const qc=useQueryClient();
  const readiness=useQuery({queryKey:["edm-b2b-send-status"],queryFn:()=>request<{enabled:boolean;issuerConfigured:boolean;mode:string}>("/api/admin/edm/b2b-send-status"),retry:false});
  const [pdfPending,setPdfPending]=useState(false);
  const [pdfError,setPdfError]=useState("");
  const [first,setFirst]=useState(""),[last,setLast]=useState("");
  const [alias,setAlias]=useState("");
  const today=detail.internetDefaults?.invoiceDate||new Intl.DateTimeFormat("sv-SE",{timeZone:"Europe/Istanbul",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
  const [paymentDate,setPaymentDate]=useState(()=>detail.internetDefaults?.paymentDate||today),[shippingDate,setShippingDate]=useState(()=>today),[carrierName,setCarrierName]=useState(()=>detail.internetDefaults?.carrierName||""),[carrierTaxId,setCarrierTaxId]=useState(()=>detail.internetDefaults?.carrierTaxId||"");
  const savedProfile=detail.draft?.payload.profile||"",person=detail.recipient.taxId.length===11;
  const [profileChoice,setProfileChoice]=useState("");
  const mailboxes=useQuery({queryKey:mailboxKey(detail.recipient.taxId),queryFn:()=>getMailboxes(detail.recipient.taxId),enabled:!detail.submission&&!!readiness.data?.enabled&&/^\d{10,11}$/.test(detail.recipient.taxId),staleTime:60000,retry:false});
  const aliases=mailboxes.data?.mailboxes||[];
  const profile=mailboxes.data?.registered===false&&aliases.length===0?"EARSIVFATURA":aliases.length>0?(["TEMELFATURA","TICARIFATURA"].includes(savedProfile)?savedProfile:profileChoice):savedProfile;
  const archive=profile==="EARSIVFATURA";
  const resolvedAlias=aliases.length===1?aliases[0].alias:alias;
  const mailboxReady=!!mailboxes.data&&(archive?mailboxes.data.registered===false&&aliases.length===0:["TEMELFATURA","TICARIFATURA"].includes(profile)&&aliases.some(m=>m.alias===resolvedAlias));
  const send=useMutation({mutationFn:()=>request<{submitted:boolean;uuid:string;number:string}>(base+"/"+encodeURIComponent(detail.id)+"/send",{confirmed:true,...(recoveryUuid?{recovery:{uuid:recoveryUuid,portalChecked:true,orderNumber:detail.orderNumber}}:{}),buyerFirstName:first,buyerLastName:last,receiverAlias:resolvedAlias,profile,...(archive?{internet:{paymentDate,shippingDate,carrierName,carrierTaxId}}:{})}),onSuccess:async result=>{setPdfPending(true);setPdfError("");try{await request(base+"/"+encodeURIComponent(detail.id)+"/official-link",{uuid:result.uuid,archive:false,confirmed:true});onSaved();}catch{setPdfError("EDM gönderimi kabul edildi. PDF henüz doğrulanamadı; tekrar fatura kesmeyin.");}finally{setPdfPending(false);void qc.invalidateQueries({queryKey:["edm-b2b-order",detail.id]});void qc.invalidateQueries({queryKey:["edm-b2b-invoices"]});}},onError:()=>{void qc.invalidateQueries({queryKey:["edm-b2b-order",detail.id]});void qc.invalidateQueries({queryKey:["edm-b2b-invoices"]});}});
  const allowed=readiness.data?.enabled&&mailboxReady&&!detail.submission&&!detail.reasons.length&&(!person||!!first.trim()&&!!last.trim())&&(!archive||!!paymentDate&&!!shippingDate&&!!carrierName.trim()&&validCarrierVkn(carrierTaxId));
  const fieldInput=(label:string,value:string,set:(v:string)=>void,type="text")=><label className="block text-xs font-medium">{label}<input type={type} className={field} disabled={send.isPending||!!detail.submission} value={value} onChange={e=>{set(e.target.value);}}/></label>;
  return <section className="space-y-3 rounded-xl border bg-card p-4">
    <h3 className="font-bold text-sm">Resmi faturayı kes ve EDM'ye gönder</h3>
    {readiness.isLoading&&<p className="text-sm text-muted-foreground">Gönderim ayarları kontrol ediliyor…</p>}
    {readiness.isError&&<p role="alert" className="text-sm text-destructive">{readiness.error.message}</p>}
    {readiness.data&&!readiness.data.enabled&&<p className="text-sm text-amber-700 dark:text-amber-300">{!readiness.data.issuerConfigured?"Satıcı resmi fatura bilgileri tanımlı değil. ":""}Canlı SendInvoice henüz etkinleştirilmedi. EDM test gönderimi doğrulanmadan resmi belge kesilmez.</p>}
    {detail.submission?<div className="space-y-1 rounded-lg border p-3 text-sm"><strong>{detail.submission.state==="unknown"?"EDM gönderim sonucu belirsiz":"EDM gönderim kaydı"}</strong>{detail.submission.diagnostic?.includes("LoadInvoice / wsdl / HTTP 500 / EDM 11047")&&<p className="text-sm">EDM taslağı yükleyemedi (11047). SendInvoice aşamasına geçilmedi. Teknik ayrıntıları ve EDM durumunu aşağıdan kontrol edin.</p>}{detail.submission.diagnostic&&<p className="break-words text-xs">{detail.submission.diagnostic}</p>}<p>ETTN: {detail.submission.uuid}</p><p>{detail.submission.number||"Belge numarası henüz doğrulanmadı"}</p><p className="text-amber-700 dark:text-amber-300">Tekrar gönderim yapmayın. Önce EDM durumunu sorgulayın.</p>{detail.submission.state==="unknown"&&<EdmTechnicalPanel detail={detail} onSaved={onSaved}/>}</div>:<>
    {person&&<div className="grid gap-2 sm:grid-cols-2">{fieldInput("Alıcının resmi adı",first,setFirst)}{fieldInput("Alıcının resmi soyadı",last,setLast)}</div>}
    {mailboxes.isFetching&&<p className="text-sm text-muted-foreground">EDM mükellefiyeti kontrol ediliyor…</p>}
    {mailboxes.isError&&<div role="alert" className="text-sm text-destructive">{mailboxes.error.message} <Button type="button" variant="outline" size="sm" onClick={()=>void mailboxes.refetch()}>Tekrar sorgula</Button></div>}
    {mailboxes.data&&mailboxes.data.registered===false&&aliases.length===0&&<p className="text-sm text-muted-foreground">EDM aktif mükellef kaydı döndürmedi. Belge türü: e-Arşiv.{savedProfile!=="EARSIVFATURA"?" Gönderimde taslak senaryosu güncellenecek.":""}</p>}
    {mailboxes.data&&mailboxes.data.registered!==false&&aliases.length===0&&<p role="alert" className="text-sm text-destructive">Aktif e-Fatura posta kutusu doğrulanamadı. VKN ve mükellefiyet bilgilerini kontrol edin; gönderim engellendi.</p>}
    {aliases.length>0&&!["TEMELFATURA","TICARIFATURA"].includes(savedProfile)&&<label className="block text-xs font-medium">Alıcı e-Fatura mükellefi. Fatura senaryosu<select className={field} value={profileChoice} disabled={send.isPending} onChange={e=>setProfileChoice(e.target.value)}><option value="">Senaryo seçin</option><option value="TEMELFATURA">Temel fatura</option><option value="TICARIFATURA">Ticari fatura</option></select></label>}
    {!archive&&aliases.length>1&&<label className="block text-xs font-medium">Alıcının aktif posta kutusu<select className={field} disabled={send.isPending||!!detail.submission} value={alias} onChange={e=>setAlias(e.target.value)}><option value="">Posta kutusu seçin</option>{aliases.map(m=><option key={m.alias} value={m.alias}>{m.alias}</option>)}</select></label>}
    {!archive&&aliases.length===1&&<p className="text-xs text-muted-foreground">Alıcı posta kutusu otomatik doğrulandı.</p>}
    {archive&&<div className="grid gap-2 sm:grid-cols-2"><p className="sm:col-span-2 text-xs text-muted-foreground">Tarih alanları otomatik dolduruldu. Kayıtlı kart ödeme tarihi varsa kullanılır; diğer tarihler bugün olarak önerilir. Gerçek ödeme ve gönderim tarihleri farklıysa düzeltin. Taşıyıcının resmi unvanını ve VKN'sini kontrol edin.</p>{fieldInput("Ödeme tarihi",paymentDate,setPaymentDate,"date")}{fieldInput("Gönderim tarihi",shippingDate,setShippingDate,"date")}{fieldInput("Taşıyıcı firma unvanı",carrierName,setCarrierName)}{fieldInput("Taşıyıcı VKN",carrierTaxId,setCarrierTaxId)}{carrierTaxId&&!validCarrierVkn(carrierTaxId)&&<p role="alert" className="sm:col-span-2 text-sm text-destructive">Taşıyıcı VKN geçersiz. Taşıma belgesindeki 10 haneli vergi numarasını girin.</p>}</div>}
    <XmlTools orderId={detail.id} disabled={send.isPending||!profile} body={{buyerFirstName:first,buyerLastName:last,receiverAlias:resolvedAlias,profile,...(archive?{internet:{paymentDate,shippingDate,carrierName,carrierTaxId}}:{})}}/>
    <Button type="button" disabled={!allowed||send.isPending||pdfPending} onClick={()=>{if(!recoveryUuid||window.confirm("Bu işlem resmi fatura düzenleyip EDM’ye gönderecek. EDM’de bu siparişe ait fatura veya taslak bulunmadığını kontrol ettiniz mi? Aynı ETTN ile devam edilsin mi?"))send.mutate();}}>{send.isPending?"EDM'ye gönderiliyor…":pdfPending?"Resmi PDF alınıyor…":"Faturayı oluştur ve gönder"}</Button>
    <p className="text-xs text-muted-foreground">Bu işlem gerçek resmi fatura oluşturur. Gönderim tekrar edilmez.</p>
    </>}
    {pdfError&&<p role="status" className="text-sm text-amber-700">{pdfError}</p>}
    {send.isError&&<p role="alert" className="text-sm text-destructive">{send.error.message}</p>}
  </section>;
}
function OfficialLinkForm({detail,onSaved}:{detail:Detail;onSaved:()=>void}){
  const [uuid,setUuid]=useState(detail.submission?.uuid||"");
  const [archive,setArchive]=useState(false);
  const [confirmed,setConfirmed]=useState(false);
  const [review,setReview]=useState(false);
  const [portal,setPortal]=useState(false);
  const canReplace=detail.submission?.state==="unknown";
  const link=useMutation({mutationFn:()=>request<{linked:boolean;number:string}>(base+"/"+encodeURIComponent(detail.id)+"/official-link",{uuid:uuid.trim(),archive,confirmed,...(portal?{replaceAttempt:true}:{})}),onSuccess:onSaved});
  return <section className="space-y-3 rounded-xl border bg-card p-4">
    <h3 className="font-bold text-sm">04 · Resmi EDM belgesi ve PDF</h3>
    <p className="text-sm text-muted-foreground">EDM'de başarıyla gönderilmiş faturayı ETTN ile bu siparişe bağlayın. Sipariş referansı, alıcı, senaryo ve tutar eşleşmeden belge kaydedilmez. Bu işlem fatura kesmez.</p>
    <label className="block text-xs font-medium">Resmi belge ETTN<input className={field} value={uuid} maxLength={36} disabled={link.isPending||(!!detail.submission&&!portal)} onChange={e=>{setUuid(e.target.value);setConfirmed(false);}} placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"/></label>
    {canReplace&&<label className="flex items-start gap-2 rounded-lg border border-blue-300 p-2 text-sm"><input type="checkbox" checked={portal} disabled={link.isPending} onChange={e=>{setPortal(e.target.checked);setConfirmed(false);setUuid(e.target.checked?"":detail.submission?.uuid||"");}}/><span>Bu siparişin faturasını EDM portalından elle kestim. Portal belgesinin ETTN'sini gireceğim. Belirsiz denemenin EDM'de olmadığı yeniden kontrol edilir; belge eşleşirse deneme kapatılır ve bu sipariş için bir daha gönderim yapılamaz.</span></label>}
    <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={archive} disabled={link.isPending} onChange={e=>{setArchive(e.target.checked);setConfirmed(false);}}/> Önce EDM arşivinde ara (her iki alan da kontrol edilir)</label>
    <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={confirmed} disabled={link.isPending} onChange={e=>setConfirmed(e.target.checked)}/> Bu siparişe ait resmi EDM belgesini bağlamayı onaylıyorum.</label>
    <Button type="button" disabled={!confirmed||link.isPending||! /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(uuid.trim())} onClick={()=>{setReview(false);link.mutate();}}>{link.isPending?"EDM belgesi doğrulanıyor…":portal?"Portal belgesini bağla ve PDF kaydet":detail.submission?"EDM durumunu kontrol et ve PDF al":"Resmi faturayı bağla ve PDF kaydet"}</Button>
    {link.isError&&<p role="alert" className="text-sm text-destructive">{link.error.message}</p>}
    {detail.submission?.state==="unknown"&&link.isError&&("canReview" in link.error)&&link.error.canReview===true&&
      <div className="space-y-3 rounded-lg border border-amber-400 p-3 text-sm">
        <strong>Eski gönderimi kontrol et · {detail.orderNumber}</strong>
        <p>EDM portalında giden faturaları, e-Arşiv belgelerini ve taslakları kontrol edin. Kayıt varsa veya emin değilseniz devam etmeyin.</p>
        <label className="flex items-start gap-2"><input type="checkbox" checked={review} onChange={e=>setReview(e.target.checked)}/>EDM portalını kontrol ettim. Bu sipariş için belge veya taslak yok. Aynı ETTN ile gönderim formunu aç.</label>
        {review&&<DirectSendForm detail={{...detail,submission:null}} recoveryUuid={detail.submission.uuid} onSaved={onSaved}/>}
      </div>}
  </section>;
}
function DraftForm({detail,configured,onSaved}:{detail:Detail;configured:boolean;onSaved:()=>void}){
  const recipient=detail.draft?.payload.recipient||detail.recipient;
  const [rates,setRates]=useState<string[]>(()=>detail.lines.map((_,i)=>String(detail.draft?.payload.lines[i]?.vat||"")));
  const [profile,setProfile]=useState(detail.draft?.payload.profile||"");
  const [confirmed,setConfirmed]=useState(false);
  const [excluded,setExcluded]=useState<number[]>([]);
  const lookup=useMutation({mutationFn:()=>request<{taxId:string;mode:string;mailboxes:{title:string;alias:string}[]}>("/api/admin/edm/check-user",{taxId:recipient.taxId,expectedMode:"production"})});
  const save=useMutation({mutationFn:()=>request(base+"/"+encodeURIComponent(detail.id)+"/draft",{recipient,profile,rates:keptRates,excluded:excluded.map(index=>({index,name:detail.lines[index].name})),confirmed}),onSuccess:onSaved});
  const refreshCari=useMutation({mutationFn:()=>request(base+"/"+encodeURIComponent(detail.id)+"/refresh-cari",{confirmed:true}),onSuccess:onSaved});
  const kept=detail.lines.map((_,i)=>i).filter(i=>!excluded.includes(i));
  const keptRates=kept.map(i=>Number(rates[i]));
  const qc=useQueryClient();
  const verifyInstallment=useMutation({mutationFn:()=>request<{count:number;feeMinor:number}>(base+"/"+encodeURIComponent(detail.id)+"/verify-installment",{}),onSuccess:()=>qc.invalidateQueries({queryKey:["edm-b2b-order",detail.id]})});
  const allRates=keptRates.every(v=>[1,10,20].includes(v));
  const selection=detail.reasons.length?null:selectInvoiceLines(detail.lines,excluded.map(index=>({index,name:detail.lines[index].name})),detail.discountMinor,detail.totalMinor,detail.feeMinor||0);
  const calculated=selection&&calculateOrderInvoice({...selection,rates:keptRates,installmentCount:detail.installmentCount});
  const feeMinor=detail.draft?detail.draft.payload.feeMinor||0:selection?.feeMinor||0;
  const removedLines=detail.draft?detail.draft.payload.excludedLines||[]:excluded.map(i=>detail.lines[i]);
  const keptGross=kept.reduce((s,i)=>s+detail.lines[i].grossMinor,0);
  const toggleLine=(i:number)=>{setExcluded(old=>old.includes(i)?old.filter(x=>x!==i):[...old,i].sort((a,b)=>a-b));setConfirmed(false);};
  const totals=detail.draft?.payload.totals||(!detail.draft?calculated:null);
  const ready=!!profile&&confirmed&&!!calculated&&!detail.draft;
  const section="rounded-xl border bg-card p-4 space-y-3";
  const heading="text-sm font-bold text-[#123e78] dark:text-blue-300";
  const summaryRow=(label:string,value:string)=><div className="flex items-center justify-between gap-4 py-1"><span className="text-muted-foreground">{label}</span><span className="font-semibold tabular-nums">{value}</span></div>;
  const unit=(s:string)=>Number(s).toLocaleString("tr-TR",{minimumFractionDigits:2,maximumFractionDigits:8});
  return <form className="space-y-4" onSubmit={e=>{e.preventDefault();if(ready&&!save.isPending)save.mutate();}}>
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-[#123e78] px-4 py-4 text-white"><div><p className="text-xs text-white/75">B2B sipariş numarası</p><strong className="text-sm sm:text-base">{detail.orderNumber}</strong><p className="mt-1 text-xs text-white/75">{detail.draft?"Yerel taslak kayıtlı":"Ödemesi doğrulanmış sipariş"}</p></div><div className="text-right"><p className="text-xs text-white/75">Sipariş tutarı</p><strong className="text-xl tabular-nums">{money(detail.totalMinor)}</strong></div></div>
    {!!detail.reasons.length&&<div role="alert" className="rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-800 dark:bg-red-950 dark:text-red-200">{detail.reasons.map((r,i)=><p key={i}>{r}</p>)}{detail.needsInstallmentCheck&&!detail.draft&&<div className="mt-2"><Button type="button" size="sm" variant="outline" disabled={verifyInstallment.isPending} onClick={()=>verifyInstallment.mutate()}>{verifyInstallment.isPending?"iyzico sorgulanıyor…":"Taksit bilgisini iyzico'dan doğrula"}</Button>{verifyInstallment.isError&&<p className="mt-2 font-medium">{verifyInstallment.error.message}</p>}</div>}</div>}
    {!detail.reasons.length&&!!feeMinor&&!!detail.installmentCount&&<p className="rounded-lg border border-blue-200 bg-blue-50 p-3 text-sm text-blue-900 dark:bg-blue-950 dark:text-blue-200">iyzico kaydına göre ödeme {detail.installmentCount} taksitle alındı. {money(feeMinor)} vade farkı faturaya ayrı satır olarak, ürünlerin KDV oranıyla eklenir.</p>}
    {!detail.reasons.length&&detail.discountRate!==null&&detail.discountMinor>0&&<p className="rounded-lg border border-blue-200 bg-blue-50 p-3 text-sm text-blue-900 dark:bg-blue-950 dark:text-blue-200">Siparişte kayıtlı %{detail.discountRate} Havale/EFT iskontosu fatura kalemlerine dağıtıldı.</p>}
    <fieldset disabled={save.isPending||!!detail.draft} className="space-y-4 min-w-0">
    <section className={section}><h3 className={heading}>01 · Alıcı ve fatura bilgileri</h3>
    <p className="text-xs text-muted-foreground">{detail.draft?"Kaydedilmiş fatura alıcı bilgileri. Gönderimden önce cari ile güncelleyebilirsiniz.":"Alıcı bilgileri bağlı cari hesaptan alınır. Düzeltme gerekiyorsa Cari Hesaplar ekranından yapın."}</p>
    {detail.cariSource&&<p className="text-xs text-blue-700 dark:text-blue-300">Eksik adres bilgisi ilk onaylı siparişten tamamlanacak: {detail.cariSource}</p>}
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{([["name","Alıcı unvanı"],["taxId","VKN / TCKN"],["taxOffice","Vergi dairesi"],["city","İl"],["district","İlçe"],["address","Açık adres"]] as const).map(([k,label])=><label key={k} className={"space-y-1 text-xs font-medium "+(k==="address"?"sm:col-span-2 lg:col-span-1":"")}>{label}<input className={field} required={k!=="taxOffice"} readOnly value={recipient[k]}/></label>)}</div>
    <div className="grid gap-3 sm:grid-cols-2 sm:items-end"><div><Button type="button" variant="outline" disabled={!configured||lookup.isPending||!/^\d{10,11}$/.test(recipient.taxId)} onClick={()=>lookup.mutate()}>{lookup.isPending?"Sorgulanıyor…":"Mükellef sorgula"}</Button>
    {lookup.isError&&<p role="alert" className="mt-2 text-sm text-destructive">{lookup.error.message}</p>}
    {lookup.data&&<div className="mt-2 text-xs text-muted-foreground">{lookup.data.mailboxes.length?"Aktif e-Fatura posta kutuları:":"Aktif posta kutusu dönmedi; e-Arşiv uygunluğu ayrıca kontrol edilmeli."}{lookup.data.mailboxes.map((m,i)=><p className="break-all" key={i}>{m.title} — {m.alias}</p>)}</div>}</div>
    {!detail.draft&&<EdmTurmobLookup taxId={recipient.taxId} disabled={!configured||save.isPending||lookup.isPending} />}
    <label className="block space-y-1 text-xs font-medium">Belge senaryosu<select className={field} required value={profile} onChange={e=>{setProfile(e.target.value);setConfirmed(false);}}><option value="">Seçin</option><option value="EARSIVFATURA">e-Arşiv</option><option value="TEMELFATURA">Temel e-Fatura</option><option value="TICARIFATURA">Ticari e-Fatura</option></select></label></div></section>
    <section className={section}><h3 className={heading}>02 · Fatura kalemleri</h3>
    <div className="overflow-auto rounded-lg border"><table className="w-full min-w-[790px] text-xs text-left"><thead className="bg-muted"><tr>{["Ürün","Miktar","Birim fiyat (KDV hariç)","KDV oranı","İskonto (net)","Matrah","KDV","KDV dahil",...(detail.draft?[]:[""])].map(x=><th className="p-3 whitespace-nowrap" key={x}>{x}</th>)}</tr></thead><tbody>{kept.map((i,position)=>{const l=detail.lines[i],a=totals?.lines[position];return <tr className="border-t" key={i}><td className="p-3 font-medium min-w-[150px]">{l.name}</td><td className="p-3 whitespace-nowrap"><span className="font-medium">{quantityText(l)}</span>{!!l.boxes&&!!l.unitsPerBox&&<span className="block text-muted-foreground">{l.boxes.toLocaleString("tr-TR")} koli × {l.unitsPerBox.toLocaleString("tr-TR")}</span>}</td><td className="p-3 tabular-nums">{a?unit(a.unitPrice):"—"}</td><td className="p-2"><select aria-label={l.name+" KDV oranı"} className={field} required value={rates[i]} onChange={e=>{setRates(old=>old.map((v,j)=>j===i?e.target.value:v));setConfirmed(false);}}><option value="">Seçin</option>{[1,10,20].map(v=><option key={v} value={v}>%{v}</option>)}</select></td><td className="p-3 tabular-nums">{a?money(a.discountNetMinor):"—"}</td><td className="p-3 tabular-nums">{a?money(a.netMinor):"—"}</td><td className="p-3 tabular-nums">{a?money(a.taxMinor):"—"}</td><td className="p-3 tabular-nums">{money(a?.grossMinor??l.grossMinor)}</td>{!detail.draft&&<td className="p-2 text-right"><Button type="button" variant="ghost" size="sm" className="text-destructive" disabled={kept.length===1} title={kept.length===1?"Faturada en az bir kalem kalmalıdır":"Bu kalemi faturadan çıkar"} aria-label={l.name+" kalemini faturadan çıkar"} onClick={()=>toggleLine(i)}><Trash2/>Çıkar</Button></td>}</tr>;})}{!detail.draft&&!!feeMinor&&!!detail.installmentCount&&(totals?totals.lines.slice(kept.length):[null]).map((a,k)=><tr className="border-t bg-muted/30" key={"fee"+k}><td className="p-3 font-medium">{installmentFeeName(detail.installmentCount!)}</td><td className="p-3">1 adet</td><td className="p-3 tabular-nums">{a?unit(a.unitPrice):"—"}</td><td className="p-3">{a?"%"+a.vat:"Ürün oranı"}</td><td className="p-3 tabular-nums">{a?money(a.discountNetMinor):"—"}</td><td className="p-3 tabular-nums">{a?money(a.netMinor):"—"}</td><td className="p-3 tabular-nums">{a?money(a.taxMinor):"—"}</td><td className="p-3 tabular-nums">{money(a?.grossMinor??feeMinor)}</td><td/></tr>)}</tbody></table></div>
    {removedLines.length>0&&<div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900 dark:bg-amber-950 dark:text-amber-200"><strong>Faturaya yazılmayan kalemler</strong>
      {removedLines.map((l,k)=><div key={k} className="mt-2 flex items-center justify-between gap-3"><span>{l.name} · {quantityText(l)} · {money(l.grossMinor)}</span>{!detail.draft&&<Button type="button" variant="outline" size="sm" onClick={()=>toggleLine(excluded[k])}><Undo2/>Geri ekle</Button>}</div>)}
      <p className="mt-2">Müşteriye teslim edilen ürünlerin ayrıca faturalanması gerekir. Bu sipariş için panelden ikinci bir resmi fatura kesilemez.{!detail.draft&&" Taslak kaydedildikten sonra kalemler değiştirilemez."}</p></div>}
    {!detail.reasons.length&&allRates&&!totals&&!detail.draft&&<p role="alert" className="text-sm text-destructive">Seçilen KDV oranları ile kuruş düzeyinde mutabakat sağlanamadı.</p>}
    {!allRates&&<p className="text-xs text-muted-foreground">Vergi özeti için her ürünün KDV oranını seçin.</p>}
    {detail.draft&&!totals&&<p className="text-xs text-muted-foreground">Bu taslak önceki hesaplama sürümünde kaydedilmiş. Yeni tutar özeti geriye dönük değiştirilmez.</p>}
    </section>
    <section className={section}><h3 className={heading}>03 · Fatura tutar özeti</h3>
    <div className="ml-auto w-full max-w-xl rounded-lg border px-4 py-3 text-sm">
      {summaryRow("Mal / hizmet toplamı (KDV dahil)",money(totals?.grossBeforeMinor??(excluded.length?keptGross:detail.grossBeforeMinor)+feeMinor))}
      {summaryRow("KDV hariç ara toplam",totals?money(totals.netBeforeMinor):"KDV seçiniz")}
      {summaryRow("İndirim / iskonto (KDV dahil)",money(totals?.discountGrossMinor??selection?.discountMinor??detail.discountMinor))}
      {summaryRow("İskonto (KDV hariç)",totals?money(totals.discountNetMinor):"—")}
      {summaryRow("İskonto sonrası KDV'siz tutar",totals?money(totals.netMinor):"—")}
      {summaryRow("KDV tutarı",totals?money(totals.taxMinor):"—")}
      {feeMinor?summaryRow("Bunun içindeki vade farkı",money(feeMinor)):summaryRow("Kargo / diğer fark",detail.reasons.length?"Kontrol gerekli":"Ayrı kayıtlı tutar yok")}
      <div className="mt-2 border-t pt-2">{summaryRow("Genel toplam",totals?money(totals.totalMinor):"—")}</div>
      <div className="mt-3 flex items-center justify-between gap-3 rounded-lg bg-[#123e78] p-4 text-white"><div><strong>{removedLines.length?"Fatura edilecek tutar":"Ödenmesi gereken tutar"}</strong><p className="text-xs text-white/75">{removedLines.length?"Çıkarılan kalemler dahil değildir":"Siparişin tahsil edilen toplamı"}</p></div><strong className="text-xl tabular-nums">{removedLines.length&&!detail.draft?(selection?money(selection.totalMinor):"—"):money(detail.totalMinor)}</strong></div>
    </div></section>
    {!detail.draft&&<label className="flex items-start gap-2 rounded-lg border p-3 text-sm"><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/> {excluded.length?"Alıcı, adetler, KDV oranları, iskonto, fatura tutarı ve faturadan çıkarılan kalemleri kontrol ettim.":"Alıcı, adetler, KDV oranları, iskonto ve sipariş tutarını kontrol ettim."}</label>}
    {!detail.draft&&<div className="flex justify-end"><Button type="submit" className="bg-[#123e78] text-white hover:bg-[#0e315f]" disabled={!ready||save.isPending}>{save.isPending?"Kaydediliyor...":"Siparişten fatura taslağı oluştur"}</Button></div>}
    </fieldset>
    {save.isError&&<p role="alert" className="text-sm text-destructive">{save.error.message}</p>}
    {detail.draft&&!detail.submission&&<section className="space-y-2 rounded-xl border bg-card p-4"><h3 className="font-bold text-sm">Cari bilgilerini güncelle</h3><p className="text-xs text-muted-foreground">Henüz gönderilmemiş taslağın alıcısı, bağlı cari hesapla güncellenir. Ürün ve tutarlar değişmez.</p><Button type="button" variant="outline" disabled={refreshCari.isPending} onClick={()=>{if(window.confirm("Taslak alıcı bilgilerini cari hesapla güncellemek istiyor musunuz?"))refreshCari.mutate();}}>{refreshCari.isPending?"Güncelleniyor…":"Cari hesaptan bilgileri getir"}</Button>{refreshCari.isError&&<p role="alert" className="text-sm text-destructive">{refreshCari.error.message}</p>}</section>}
    {detail.draft&&<><DirectSendForm detail={detail} onSaved={onSaved}/><details open={!!detail.submission} className="rounded-lg border p-3"><summary className="cursor-pointer text-sm font-medium">{detail.submission?"EDM durumunu kontrol et / PDF al":"Gelişmiş belge kurtarma"}</summary><OfficialLinkForm key={detail.submission?.uuid||"manual"} detail={detail} onSaved={onSaved}/></details></>}
    <p className="text-xs text-muted-foreground">Yerel taslak; EDM/GİB gönderimi, cari ve stok hareketi oluşturmaz.</p>
  </form>;
}
export function EdmB2BInvoices({configured}:{configured:boolean}){
  const qc=useQueryClient();
  const [tab,setTab]=useState<"pending"|"issued">("pending");
  const [search,setSearch]=useState("");
  const [page,setPage]=useState(1);
  const [selected,setSelected]=useState("");
  const [notice,setNotice]=useState("");
  const list=useQuery({queryKey:["edm-b2b-invoices",tab,page,search],queryFn:()=>request<{rows:Row[];hasMore:boolean}>(base+"?"+new URLSearchParams({tab,page:String(page),search})),retry:false});
  const detail=useQuery({queryKey:["edm-b2b-order",selected],queryFn:()=>request<Detail>(base+"/"+encodeURIComponent(selected)),enabled:!!selected,retry:false});
  const onSaved=()=>{setNotice("Kayıt güncellendi. B2B Kesilen Faturalar ekranında durumunu kontrol edebilirsiniz.");setSelected("");setSearch("");setPage(1);setTab("issued");void qc.invalidateQueries({queryKey:["edm-b2b-invoices"]});void qc.invalidateQueries({queryKey:["edm-b2b-order"]});void qc.invalidateQueries({queryKey:["/api/admin/edm/drafts"]});};
  const readiness=useQuery({queryKey:["edm-b2b-send-status"],queryFn:()=>request<{enabled:boolean;issuerConfigured:boolean;mode:string}>("/api/admin/edm/b2b-send-status"),retry:false});
  const quickSend=useMutation({retry:false,mutationFn:async(id:string)=>{
    const url=base+"/"+encodeURIComponent(id);
    const current=await request<Detail>(url);
    if(!current.draft||current.submission)throw Error("Bu sipariş için gönderilebilir taslak bulunamadı. Mevcut durumu kontrol edin.");
    if(current.reasons.length)throw Error(current.reasons.join(" "));
    const profile=current.draft.payload.profile;
    // Do not guess individual names or mandatory internet sale/shipping information.
    if(profile==="EARSIVFATURA"||current.recipient.taxId.length===11){setSelected(id);return {state:"details" as const};}
    if(!["TEMELFATURA","TICARIFATURA"].includes(profile)||!/^\d{10}$/.test(current.recipient.taxId))throw Error("Alıcı ve fatura senaryosu kontrol edilmeli.");
    const checked=await qc.fetchQuery({queryKey:mailboxKey(current.recipient.taxId),queryFn:()=>getMailboxes(current.recipient.taxId),staleTime:60000,retry:false});
    if(checked.mailboxes.length!==1){setSelected(id);return {state:"details" as const};}
    const sent=await request<{submitted:boolean;uuid:string;number:string}>(url+"/send",{confirmed:true,receiverAlias:checked.mailboxes[0].alias});
    try{
      await request(url+"/official-link",{uuid:sent.uuid,archive:false,confirmed:true});
      return {state:"official" as const,number:sent.number};
    }catch{
      return {state:"submitted" as const,number:sent.number};
    }
  },onMutate:()=>setNotice(""),onSuccess:result=>{
    if(result.state==="official")setNotice("Resmi fatura oluşturuldu ve PDF kaydedildi: "+result.number);
    else if(result.state==="submitted")setNotice("EDM gönderimi kabul edildi: "+result.number+". PDF doğrulaması bekleniyor. Tekrar fatura kesmeyin.");
  },onError:err=>setNotice(err.message),onSettled:async()=>{
    await Promise.all([qc.invalidateQueries({queryKey:["edm-b2b-invoices"]}),qc.invalidateQueries({queryKey:["edm-b2b-order"]}),qc.invalidateQueries({queryKey:["/api/admin/edm/drafts"]})]);
  }});
  return <Card><CardHeader><CardTitle>B2B fatura yönetimi</CardTitle><p className="text-sm text-muted-foreground">Bekleyen listesinde ödemesi doğrulanmış, henüz taslağı veya faturası olmayan B2B siparişleri gösterilir. Hazırlanan taslaklar ve kayıtlı faturalar diğer sekmede ayrı durumlarla listelenir.</p></CardHeader><CardContent className="space-y-3">
    <div className="flex flex-wrap gap-2"><Button variant={tab==="pending"?"default":"outline"} onClick={()=>{setTab("pending");setPage(1);}}>B2B Bekleyen Faturalar</Button><Button variant={tab==="issued"?"default":"outline"} onClick={()=>{setTab("issued");setPage(1);}}>B2B Kesilen Faturalar</Button></div>
    <div className="flex gap-2"><input className={field} placeholder="Sipariş numarası veya firma" aria-label="B2B sipariş ara" value={search} onChange={e=>{setSearch(e.target.value);setPage(1);}}/><Button variant="outline" onClick={()=>void list.refetch()}>Yenile</Button></div>
    {list.isLoading&&<p>Yükleniyor...</p>}{list.isError&&<p role="alert" className="text-destructive text-sm">{list.error.message}</p>}
    {notice&&<p role="status" className="rounded-lg border border-blue-200 bg-blue-50 p-3 text-sm text-blue-900 dark:bg-blue-950 dark:text-blue-200">{notice}</p>}
    {tab==="issued"&&readiness.data&&!readiness.data.enabled&&<p role="status" className="text-sm text-amber-700">Resmi fatura oluşturmak için canlı EDM gönderimi etkin olmalıdır.</p>}
    {tab==="issued"&&<p className="text-sm text-muted-foreground">Taslaklar resmi fatura değildir. Kayıtlı faturaların EDM/GİB geçerliliği ayrıca doğrulanmalıdır.</p>}
    <div className="overflow-auto"><table className="w-full min-w-[650px] text-sm text-left"><thead className="bg-muted"><tr>{["Sipariş","Müşteri","Tarih","Tutar",tab==="pending"?"Durum":"Fatura no / Durum","İşlem"].map(h=><th key={h} className="p-3">{h}</th>)}</tr></thead><tbody>{list.data?.rows.map(r=><tr key={r.id+":"+String(r.invoice_id||"")} className="border-t"><td className="p-3">{r.order_number||r.id}</td><td className="p-3">{r.customer}</td><td className="p-3">{new Date(tab==="issued"?(r.invoice_date||r.created_at):r.created_at).toLocaleDateString("tr-TR")}</td><td className="p-3">{money(Math.round(Number(r.total_amount)*100))}</td><td className="p-3">{tab==="pending"?(r.draft_id?"Taslak hazır":r.payment_status==="bank_confirmed"?"Havale/EFT onaylandı":r.payment_status==="SUCCESS"?"Kart ödemesi başarılı":"Kontrol gerekli"):r.document_state==="official"?<div><div>{r.invoice_number}</div><span className="text-xs font-medium text-emerald-700">EDM gönderimi doğrulandı</span></div>:r.document_state==="submitted"?<div><div>{r.invoice_number||"EDM sonucu bekleniyor"}</div><span className="text-xs font-medium text-amber-700">{r.send_state==="accepted"?"EDM kabul etti · sonuç doğrulanmalı":"Gönderim sonucu belirsiz · tekrar gönderme"}</span></div>:r.document_state==="draft"?<span className="inline-flex rounded-md border border-amber-300 bg-amber-50 px-2 py-1 text-xs font-semibold text-amber-900">Taslak — gönderilmedi</span>:<div><div>{r.invoice_number||"—"}</div><span className="text-xs text-muted-foreground">Kayıtlı fatura · doğrulanmadı</span></div>}</td><td className="p-3">{!!r.excluded_count&&<span className="mb-1 block text-xs font-medium text-amber-700">{r.excluded_count} kalem faturaya yazılmadı</span>}{tab==="pending"?<Button size="sm" onClick={()=>setSelected(r.id)}>{r.draft_id?"Taslağı görüntüle":"Faturasını oluştur"}</Button>:r.document_state==="official"?<a className="underline font-semibold" href={base+"/"+encodeURIComponent(r.id)+"/official-pdf"}>PDF indir</a>:r.document_state==="submitted"?<Button size="sm" variant="outline" onClick={()=>setSelected(r.id)}>Gönderim durumu</Button>:r.document_state==="draft"?<div className="flex flex-wrap items-center gap-2"><Button size="sm" variant="outline" disabled={quickSend.isPending} onClick={()=>setSelected(r.id)}>Taslağı görüntüle</Button><Button size="sm" disabled={quickSend.isPending||!readiness.data?.enabled} title={readiness.data?.enabled?"Kayıtlı taslağı resmi fatura olarak EDM’ye gönder":"Canlı EDM gönderimi henüz etkin değil"} onClick={()=>quickSend.mutate(r.id)}>{quickSend.isPending&&quickSend.variables===r.id?"Oluşturuluyor…":"Faturayı oluştur"}</Button></div>:r.has_document?<a className="underline" target="_blank" rel="noopener noreferrer" href={"/api/admin/orders/"+encodeURIComponent(r.id)+"/invoice/file"}>Kayıtlı PDF</a>:<span>Belge kaydı yok</span>}</td></tr>)}</tbody></table>{list.data?.rows.length===0&&<p className="p-4 text-sm text-center">{tab==="pending"?"Fatura hazırlığı bekleyen ödenmiş sipariş bulunamadı.":"Taslak veya kayıtlı B2B faturası bulunamadı."}</p>}</div>
    <div className="flex items-center justify-between"><Button size="sm" variant="outline" disabled={page===1} onClick={()=>setPage(p=>p-1)}>Önceki</Button><span className="text-sm">Sayfa {page}</span><Button size="sm" variant="outline" disabled={!list.data?.hasMore} onClick={()=>setPage(p=>p+1)}>Sonraki</Button></div>
    <Dialog open={!!selected} onOpenChange={open=>{if(!open)setSelected("");}}><DialogContent className="!inset-auto !left-1/2 !top-1/2 !-translate-x-1/2 !-translate-y-1/2 !w-[calc(100%_-_1rem)] !max-w-[1080px] !max-h-[92dvh] !rounded-xl !overflow-y-auto !p-5 sm:!p-6"><DialogHeader className="pr-8"><DialogTitle className="text-xl text-[#123e78] dark:text-blue-300">B2B sipariş faturası</DialogTitle><DialogDescription>Siparişin kayıtlı fatura adresi ve kalemleri üzerinden hazırlayın.</DialogDescription></DialogHeader>{detail.isLoading&&<p>Yükleniyor...</p>}{detail.isError&&<p role="alert" className="text-destructive">{detail.error.message}</p>}{detail.data&&<DraftForm key={detail.data.id+":"+(detail.data.draft?.id||"new")} detail={detail.data} configured={configured} onSaved={onSaved}/>}</DialogContent></Dialog>
  </CardContent></Card>;
}
