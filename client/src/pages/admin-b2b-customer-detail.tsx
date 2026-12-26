import {EdmTurmobLookup} from "@/components/edm-turmob-lookup";
import {CustomerExclusiveProducts} from "@/components/customer-exclusive-products";
import {PreviousPageLink} from "@/components/previous-page-link";
import {useEffect,useMemo,useState} from "react";
import {useQuery,useMutation} from "@tanstack/react-query";
import {Link,useLocation} from "wouter";
import {
  ArrowLeft,ArrowUpRight,Building2,CalendarDays,CheckCircle2,ClipboardList,
  CreditCard,FileText,Headphones,Home,Mail,MapPin,Package,ReceiptText,
  RefreshCw,ShieldCheck,UserRound,WalletCards,RotateCcw,Clock3,
  Activity,AlertCircle,ChevronLeft,ChevronRight,Copy,MessageCircle
} from "lucide-react";
import {Button} from "@/components/ui/button";
import {Input} from "@/components/ui/input";
import {Textarea} from "@/components/ui/textarea";
import {Dialog,DialogContent,DialogHeader,DialogTitle,DialogDescription,DialogFooter} from "@/components/ui/dialog";
import {Badge} from "@/components/ui/badge";
import {Tabs,TabsContent,TabsList,TabsTrigger} from "@/components/ui/tabs";
import {useToast} from "@/hooks/use-toast";
import {useCaliskanConfirm} from "@/components/caliskan-confirm";
import {apiRequest,queryClient} from "@/lib/queryClient";

export type B2BProfile={
  id:number;username:string;email?:string|null;phone?:string|null;companyName?:string|null;
  firstName?:string|null;lastName?:string|null;companyCategory?:string|null;
  taxNumber?:string|null;taxOffice?:string|null;taxVerified:boolean;
  applicationStatus:string;isActive:boolean;mustChangePassword:boolean;
  createdAt?:string|null;approvedAt?:string|null;credentialsSentAt?:string|null;
  rejection?:{id:number;reason:string;rejectedAt?:string|null;
    emailSentAt?:string|null;emailError?:string|null;emailAttempts:number;pushRecorded:boolean}|null;
};
type Item={id:string;order_number?:string;invoice_number?:string;total_amount?:string;
  amount_cents?:string;status?:string;payment_status?:string;payment_method?:string;
  shipping_method?:string;item_count?:number;created_at?:string;
  reason?:string;subject?:string;title?:string;recipient?:string;phone?:string;
  city?:string;district?:string;address_line?:string;postal_code?:string;
  is_default?:boolean;type?:string;description?:string;effective_on?:string;
  voided_at?:string|null;contact_name?:string;source?:string;has_file?:boolean;mail_state?:string|null;mail_sent_at?:string|null;};
const invoiceMailLabel=(state?:string|null,at?:string|null)=>state==="sent"?"Müşteriye e-posta gönderildi"+(at?" · "+trDate(at):"")
  :state==="pending"||state==="retry"?"E-posta gönderiliyor":state==="failed"?"E-posta gönderilemedi":state==="no_email"?"Geçerli e-posta adresi yok":"";
const invoiceSourceLabel=(source?:string)=>source==="edm"?"Resmi e-Fatura / e-Arşiv":source==="dukkan"?"Dükkan satış faturası":"Yüklenen fatura";
type MarketingWhatsAppPreference={optedIn:boolean;source:string|null;agreedAt:string|null;updatedAt:string|null;sendable:boolean};
const marketingSourceLabel=(source:string|null)=>({web_settings:"Web · Ayarlar",mobile_settings:"Mobil uygulama · Ayarlar",web_signup:"Web · Üyelik başvurusu",mobile_signup:"Mobil · Üyelik başvurusu"} as Record<string,string>)[source||""]||"Belirtilmedi";
type ApprovalWhatsAppStatus={
  optedIn:boolean;status:string;errorCode:string|null;updatedAt:string|null;consentSource?:string|null;consentUpdatedAt?:string|null;
  connected:boolean;missing:string[];templateName?:string|null;templateLanguage?:string;canRetry?:boolean;retryReason?:string|null;attemptCount?:number;
};
type Overview={customer:B2BProfile;stats:{
  orderCount:number;orderTotal:number;paidTotal:number;awaitingPayment:number;
  returnCount:number;invoiceCount:number;invoiceTotal:number;supportCount:number;
  openSupport:number;addressCount:number;ledgerEntryCount:number;
};orders:Item[];returns:Item[];invoices:Item[];support:Item[];
  addresses:Item[];ledger:Item[];listLimit?:number};
type Movement={id:string;type:string;title:string;detail:string;amount?:string|null;
  status:string;happened_at:string;};
type Timeline={rows:Movement[];page:number;total:number;hasMore:boolean;};
type Insights={
  periodDays:number;
  summary:{product_views:number;active_days:number;sessions:number;web_sessions:number;mobile_sessions:number;seconds:number;last_seen?:string|null};
  products:{product_id:string;product_name:string|null;views:number;seconds:number;last_seen:string}[];
  daily:{day:string;views:number;sessions:number}[];
  recent:{platform:string;event_type:string;product_id?:string;product_name?:string;duration_seconds:number;created_at:string}[];
  note:string;
};
const formatDuration=(seconds:number)=>seconds<60?seconds+" sn":seconds<3600?Math.round(seconds/60)+" dk":(seconds/3600).toFixed(1)+" saat";
export const trDate=(value?:string|null)=>value?new Date(value).toLocaleString("tr-TR",{dateStyle:"medium",timeStyle:"short"}):"—";
export const tl=(value:unknown)=>Number(value||0).toLocaleString("tr-TR",{style:"currency",currency:"TRY"});
export const statusText=(status?:string|null)=>({
  pending:"Onay bekliyor",approved:"Onaylandı",rejected:"Reddedildi",
  SUCCESS:"Ödeme alındı",bank_confirmed:"Havale onaylandı",
  paid:"Ödendi",pending_payment:"Ödeme bekliyor",
  awaiting_bank_confirmation:"Havale kontrolü",customer_reported_paid:"Ödeme bildirildi",
  open:"Açık",issued:"Düzenlendi",voided:"İptal edilmiş",
} as Record<string,string>)[String(status||"")]||status||"Belirtilmemiş";
const get=<T,>(url:string)=>fetch(url,{credentials:"include",cache:"no-store"})
  .then(async r=>{const data=await r.json().catch(()=>({}));if(!r.ok)throw Error(data.error||"Veriler alınamadı");return data as T;});
const fieldText=(value:unknown)=>value===null||value===undefined||value===""?"—":String(value);
function FieldCopy({label,value}:{label:string;value:unknown}){
  const {toast}=useToast();
  const [copied,setCopied]=useState(false);
  const text=fieldText(value);
  const available=Boolean(text.trim()&&text!=="—");
  useEffect(()=>{
    if(!copied)return;
    const timer=window.setTimeout(()=>setCopied(false),1600);
    return()=>window.clearTimeout(timer);
  },[copied]);
  useEffect(()=>{setCopied(false);},[text]);
  const copy=async()=>{
    if(!available)return;
    try{
      let success=false;
      if(navigator.clipboard?.writeText){
        try{await navigator.clipboard.writeText(text);success=true;}catch{/* Try the legacy fallback below. */}
      }
      if(!success){
        const previous=document.activeElement as HTMLElement|null;
        const el=document.createElement("textarea");
        el.value=text;el.readOnly=true;
        el.style.cssText="position:fixed;left:-9999px;top:0;opacity:0";
        document.body.appendChild(el);
        try{el.select();success=document.execCommand("copy");}finally{el.remove();previous?.focus();}
      }
      if(!success)throw Error("Pano erişimine izin verilmedi.");
      setCopied(true);toast({title:label+" kopyalandı"});
    }catch{toast({title:"Kopyalanamadı",description:"Tarayıcı pano erişimini kontrol edin.",variant:"destructive"});}
  };
  return <Button type="button" size="sm" variant="outline" disabled={!available}
    onClick={()=>void copy()} aria-label={label+" kopyala"} title={available?label+" kopyala":"Kopyalanacak bilgi bulunmuyor"}
    className={"h-8 shrink-0 gap-1.5 px-2 text-xs "+(copied?"border-emerald-300 text-emerald-700":"")}>
    {copied?<CheckCircle2 className="h-3.5 w-3.5"/>:<Copy className="h-3.5 w-3.5"/>}
    {copied?"Kopyalandı":"Kopyala"}
  </Button>;
}
const Field=({label,value}:{label:string;value:unknown})=>
  <div className="min-w-0 rounded-xl border bg-muted/15 p-3">
    <div className="mb-1 text-xs text-muted-foreground">{label}</div>
    <div className="flex items-center justify-between gap-2">
      <div className="min-w-0 flex-1 break-words text-sm font-semibold">{fieldText(value)}</div>
      <FieldCopy label={label} value={value}/>
    </div>
  </div>;
const Tile=({label,value,icon:Icon,description}:{label:string;value:string|number;icon:any;description?:string})=>
  <div className="rounded-2xl border bg-background p-4 shadow-sm">
    <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
      <span>{label}</span><Icon className="h-5 w-5"/>
    </div>
    <div className="mt-3 break-all text-2xl font-black tracking-tight">{value}</div>
    {description?<div className="mt-1 text-xs text-muted-foreground">{description}</div>:null}
  </div>;
const Empty=({text="Bu kategoride kayıtlı hareket bulunmuyor."}:{text?:string})=>
  <div className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">{text}</div>;
function ItemList({items,kind,limit=100}:{items:Item[];kind:string;limit?:number}){
  if(!items.length)return <Empty/>;
  return <div className="overflow-hidden rounded-xl border bg-background">
    <div className="divide-y">{items.map((item)=>(
      <div key={kind+item.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
        <div className="min-w-0 flex-1">
          <div className="font-semibold">
            {kind==="orders"
              ? <Link className="inline-flex items-center gap-1 text-primary hover:underline"
                  href={`/siparisler/${encodeURIComponent(item.id)}`}>{item.order_number||item.id}<ArrowUpRight className="h-3.5 w-3.5"/></Link>
              :kind==="invoices"?item.invoice_number||item.order_number||item.id
              :kind==="ledger"?item.contact_name||"Defter hareketi"
              :kind==="addresses"?item.title||"Adres"
              :kind==="support"?item.subject||"Destek talebi"
              :item.order_number||"İade talebi"}
          </div>
          <div className="mt-1 text-xs text-muted-foreground">
            {kind==="orders"?`${item.item_count||0} ürün · ${item.payment_method||"Ödeme yöntemi belirtilmemiş"} · ${statusText(item.payment_status||item.status)}`
              :kind==="addresses"?[item.recipient,item.phone,item.city,item.district,item.address_line,item.postal_code].filter(Boolean).join(" · ")
              :kind==="ledger"?[statusText(item.type),item.description,item.voided_at?"İptal edilmiş":""].filter(Boolean).join(" · ")
              :kind==="returns"?item.reason||statusText(item.status)
              :kind==="invoices"?[invoiceSourceLabel(item.source),item.order_number||"Sipariş bağlantısı yok"].join(" · ")
              :statusText(item.status)}
          </div>
          <div className="mt-1 text-xs text-muted-foreground">{trDate(item.created_at)}</div>
          {kind==="invoices"&&invoiceMailLabel(item.mail_state,item.mail_sent_at)?<div className={"mt-1 text-xs font-medium "+(item.mail_state==="sent"?"text-emerald-700":["failed","no_email"].includes(item.mail_state||"")?"text-red-700":"text-muted-foreground")}>
            {invoiceMailLabel(item.mail_state,item.mail_sent_at)}
          </div>:null}
        </div>
        <div className="text-right">
          {["orders","invoices","ledger"].includes(kind)?<div className="font-bold">
            {tl(kind==="ledger"?Number(item.amount_cents||0)/100:item.total_amount)}
          </div>:null}
          {kind==="orders"?<Badge variant="secondary">{statusText(item.status)}</Badge>
            :kind==="invoices"?(item.has_file?<a className="mt-1 inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline"
                href={`/api/admin/b2b/invoices/${encodeURIComponent(item.id)}/file`} target="_blank" rel="noopener noreferrer">
                <FileText className="h-3.5 w-3.5"/>PDF aç</a>:<Badge variant="outline">PDF yok</Badge>)
            :kind==="addresses"&&item.is_default?<Badge>Varsayılan</Badge>
            :kind!=="ledger"?<Badge variant="outline">{statusText(item.status)}</Badge>:null}
        </div>
      </div>))}</div>
    {items.length>=limit?<div className="border-t bg-muted/20 p-3 text-xs text-muted-foreground">
      İlk {limit} kayıt gösteriliyor. Tam geçmiş için Hareketler sekmesini açın.
    </div>:null}
  </div>;
}
const approvalMessageFor=(customer:B2BProfile)=>{
  const company=(customer.companyName||"Değerli iş ortağımız").trim();
  const email=(customer.email||customer.username||"").trim();
  const intro=[
    `Merhaba ${company},`,
    "",
    "Çalışkan B2B'ye yapmış olduğunuz firma üyelik başvurunuz başarıyla onaylanmıştır.",
    "",
  ];
  const access=customer.mustChangePassword
    ?[`Hesabınıza ilk girişte kullanacağınız tek kullanımlık şifreniz, kayıtlı ${email} e-posta adresinize gönderilmiştir.`,
      "", "E-posta adresinizi kontrol ederek hesabınıza giriş yapabilir ve şifrenizi oluşturabilirsiniz."]
    :["Çalışkan B2B hesabınız aktiftir. Kayıtlı e-posta adresinizle mevcut şifrenizi kullanarak giriş yapabilirsiniz."];
  return [...intro,...access,"","Çalışkan B2B ailesine hoş geldiniz!","","Çalışkan B2B Ekibi","https://b2b.ecalisgan.com"].join("\n");
};
const whatsappNumberFor=(phone?:string|null)=>{
  const digits=String(phone||"").replace(/\D/g,"");
  const international=digits.startsWith("00")?digits.slice(2)
    :digits.startsWith("0")&&digits.length===11?"90"+digits.slice(1)
    :digits.length===10?"90"+digits:digits;
  return /^\d{11,15}$/.test(international)?international:null;
};

export default function AdminB2BCustomerDetail({id,source="customer"}:{id:string;source?:"application"|"customer"}){
  const [,navigate]=useLocation();
  const {toast}=useToast();
  const {confirm:confirmApprovalRetry,confirmation:approvalRetryConfirmation}=useCaliskanConfirm();
  const [page,setPage]=useState(1);
  const [taxNumberDraft,setTaxNumberDraft]=useState("");
  const [taxNumberEditing,setTaxNumberEditing]=useState(false);
  const taxNumberUpdate=useMutation({
    mutationFn:async()=>{const r=await apiRequest("PATCH",`/api/admin/b2b-customer-center/${encodeURIComponent(id)}/tax-number`,{taxNumber:taxNumberDraft});return r.json();},
    onSuccess:async()=>{
      setTaxNumberEditing(false);
      await Promise.all([queryClient.invalidateQueries({queryKey:["/api/admin/b2b-customer-center",id]}),queryClient.invalidateQueries({queryKey:["/api/admin/b2b-applications"]})]);
      toast({title:"Vergi numarası güncellendi",description:"Yeni numarayı TÜRMOB ile doğrulayın."});
    },
    onError:(e:Error)=>toast({title:"Vergi numarası kaydedilemedi",description:e.message,variant:"destructive"}),
  });
  const [phoneDraft,setPhoneDraft]=useState("");
  const [phoneEditing,setPhoneEditing]=useState(false);
  const phoneUpdate=useMutation({mutationFn:async()=>{const r=await apiRequest("PATCH",`/api/admin/b2b-customer-center/${encodeURIComponent(id)}/phone`,{phone:phoneDraft});return r.json();},onSuccess:async()=>{setPhoneEditing(false);await queryClient.invalidateQueries({queryKey:["/api/admin/b2b-customer-center",id]});await queryClient.invalidateQueries({queryKey:["/api/admin/b2b-customers"]});toast({title:"Telefon numarası güncellendi"});},onError:(e:Error)=>toast({title:"Telefon kaydedilemedi",description:e.message,variant:"destructive"})});
  const [tab,setTab]=useState("overview");
  const [taxOfficeDraft,setTaxOfficeDraft]=useState("");
  const [taxVerifiedDraft,setTaxVerifiedDraft]=useState(false);
  const [taxNote,setTaxNote]=useState("");
  const [emailDraft,setEmailDraft]=useState("");
  const [emailConfirm,setEmailConfirm]=useState(false);
  const [rejectOpen,setRejectOpen]=useState(false);
  const [edmOpen,setEdmOpen]=useState(false);
  const [review,setReview]=useState({taxNumber:"",taxOffice:"",companyName:"",city:"",district:"",addressLine:"",saveCompany:false,saveAddress:false,confirmed:false});
  const edmLookup=useMutation({mutationFn:async(taxId:string)=>{
    const status=await get<{mode:string;configured:boolean}>("/api/admin/edm/status");
    if(status.mode!=="production"||!status.configured)throw new Error("Canlı EDM hesabı etkin değil.");
    const r=await apiRequest("POST","/api/admin/edm/check-user",{taxId,expectedMode:"production"});
    const result=await r.json() as {mode:string;taxId:string;mailboxes:{title:string;alias:string}[]};
    if(result.mode!=="production"||result.taxId!==taxId||!Array.isArray(result.mailboxes))throw Error("EDM yanıtı doğrulanamadı.");
    return result;
  }});
  const [reviewSaved,setReviewSaved]=useState(false);
  const reviewApproval=useMutation({mutationFn:async()=>{
    setReviewSaved(false);
    await apiRequest("PATCH",`/api/admin/b2b-customer-center/${encodeURIComponent(id)}/tax-review`,review);
    setReviewSaved(true);
    await apiRequest("POST",`/api/admin/b2b-applications/${encodeURIComponent(id)}/approve`);
  },onSuccess:async()=>{
    setEdmOpen(false);toast({title:"Firma onaylandı",description:"Manuel vergi teyidi kaydedildi. Hesap onaylandı ve mevcut bildirim akışı çalıştırıldı."});
    await Promise.all([queryClient.invalidateQueries({queryKey:["/api/admin/b2b-applications"]}),queryClient.invalidateQueries({queryKey:["/api/admin/b2b-customers"]}),queryClient.invalidateQueries({queryKey:["/api/admin/b2b-customer-center",id]})]);void refetch();
  },onError:()=>{void refetch();}});
  const [rejectionReason,setRejectionReason]=useState("");
  const {data, isLoading,isError,error,refetch}=useQuery<Overview>({
    queryKey:["/api/admin/b2b-customer-center",id],
    queryFn:()=>get<Overview>(`/api/admin/b2b-customer-center/${encodeURIComponent(id)}`),
    retry:false,
  });
  const {data:approvalWhatsApp,isError:approvalWhatsAppError,refetch:refetchApprovalWhatsApp}=useQuery<ApprovalWhatsAppStatus>({
    queryKey:["/api/admin/b2b-approval-whatsapp",id],
    queryFn:()=>get<ApprovalWhatsAppStatus>(`/api/admin/b2b-approval-whatsapp/${encodeURIComponent(id)}`),
    enabled:data?.customer.applicationStatus==="approved",
    staleTime:0,refetchOnMount:"always",refetchOnWindowFocus:true,refetchInterval:5000,
    retry:1,
  });
  const marketingWhatsApp=useQuery<MarketingWhatsAppPreference>({
    queryKey:["/api/admin/b2b-whatsapp-marketing/customers",id,"preference"],
    queryFn:()=>get<MarketingWhatsAppPreference>(`/api/admin/b2b-whatsapp-marketing/customers/${encodeURIComponent(id)}/preference`),
    enabled:!!data?.customer,
    staleTime:0,refetchOnMount:"always",refetchOnWindowFocus:true,refetchInterval:5000,retry:1,
  });
  const retryApprovalWhatsApp=useMutation({
    mutationFn:async()=>{await apiRequest("POST",`/api/admin/b2b-approval-whatsapp/${encodeURIComponent(id)}/retry`,{});},
    onSuccess:()=>{toast({title:"WhatsApp bildirimi tekrar kuyruğa alındı",description:"Meta kabul ve teslimat durumunu takip edin."});void refetchApprovalWhatsApp();},
    onError:(e:Error)=>toast({title:"Tekrar gönderilemedi",description:e.message,variant:"destructive"}),
  });
  const {data:timeline,isLoading:historyLoading,isError:historyError}=useQuery<Timeline>({
    queryKey:["/api/admin/b2b-customer-center",id,"activity",page],
    queryFn:()=>get<Timeline>(`/api/admin/b2b-customer-center/${encodeURIComponent(id)}/activity?page=${page}`),
    enabled:!!data && data.customer.applicationStatus==="approved"&&tab==="activity",
    retry:1,
  });
  const {data:insights,isLoading:insightsLoading,isError:insightsError}=useQuery<Insights>({
    queryKey:["/api/admin/b2b-customer-center",id,"insights"],
    queryFn:()=>get<Insights>(`/api/admin/b2b-customer-center/${encodeURIComponent(id)}/insights`),
    enabled:tab==="insights"&&data?.customer.applicationStatus==="approved",
    retry:1,
  });
  useEffect(()=>{
    setTaxOfficeDraft(data?.customer.taxOffice||"");
    setTaxVerifiedDraft(Boolean(data?.customer.taxVerified));
  },[data?.customer.taxOffice,data?.customer.taxVerified]);
  useEffect(()=>{
    setEmailDraft(data?.customer.email||data?.customer.username||"");
    setEmailConfirm(false);
  },[data?.customer.id,data?.customer.email,data?.customer.username]);
  const taxUpdate=useMutation({
    mutationFn:async()=>{
      const result=await apiRequest("PATCH",`/api/admin/b2b-customer-center/${id}/tax`,{
        taxOffice:taxOfficeDraft.trim(),taxVerified:taxVerifiedDraft,note:taxNote.trim(),
      });
      return result.json();
    },
    onSuccess:async()=>{
      await queryClient.invalidateQueries({queryKey:["/api/admin/b2b-customer-center",id]});
      setTaxNote("");
      toast({title:"Manuel vergi bilgisi kaydedildi",description:"Değişiklik yetkili yönetici geçmişine işlendi."});
    },
    onError:(error:Error)=>toast({title:"Kaydedilemedi",description:error.message,variant:"destructive"}),
  });
  const emailUpdate=useMutation({
    mutationFn:async()=>{
      const response=await apiRequest("POST",
        `/api/admin/b2b-customers/${encodeURIComponent(id)}/change-email`,{
          email:emailDraft.trim().toLowerCase(),confirmed:true
        });
      return response.json() as Promise<{email:string;message:string}>;
    },
    onSuccess:async(result)=>{
      setEmailConfirm(false);
      await Promise.all([
        queryClient.invalidateQueries({queryKey:["/api/admin/b2b-customer-center",id]}),
        queryClient.invalidateQueries({queryKey:["/api/admin/b2b-customers"]}),
        queryClient.invalidateQueries({queryKey:["/api/admin/b2b-applications"]}),
      ]);
      toast({title:"Müşteri e-postası değiştirildi",description:result.message});
      void refetch();
    },
    onError:(error:Error)=>{
      setEmailConfirm(false);
      toast({title:"E-posta değiştirilemedi",description:error.message,variant:"destructive"});
    },
  });
  const action=useMutation({
    mutationFn:async(input:{type:"approve"|"reject"|"resend-password"|"resend-rejection";reason?:string})=>{
      const r=await apiRequest("POST",`/api/admin/b2b-applications/${id}/${input.type}`,
        input.type==="reject"?{reason:input.reason?.trim()}:undefined);
      return r.json().catch(()=>({})) as Promise<{message?:string;emailSent?:boolean}>;
    },
    onSuccess:async(payload,input)=>{
      if(input.type==="reject"){setRejectOpen(false);setRejectionReason("");}
      await Promise.all([
        queryClient.invalidateQueries({queryKey:["/api/admin/b2b-applications"]}),
        queryClient.invalidateQueries({queryKey:["/api/admin/b2b-customers"]}),
        queryClient.invalidateQueries({queryKey:["/api/admin/b2b-customer-center",id]}),
      ]);
      toast({title:"İşlem tamamlandı",description:payload.message||"Firma kaydı güncellendi."});
      void refetch();
    },
    onError:(e:Error)=>toast({title:"İşlem yapılamadı",description:e.message,variant:"destructive"}),
  });
  const customer=data?.customer;
  const stats=data?.stats;
  const fullName=useMemo(()=>[customer?.firstName,customer?.lastName].filter(Boolean).join(" "),[customer]);
  const back=source==="application"?"/basvurular":"/b2b-musteriler";
  const approvalReady=customer?.applicationStatus==="approved"&&customer.isActive
    &&Boolean(customer.credentialsSentAt)&&Boolean(customer.email);
  const approvalMessage=customer?approvalMessageFor(customer):"";
  const whatsappNumber=whatsappNumberFor(customer?.phone);
  const copyApprovalMessage=async()=>{
    if(!approvalReady)return;
    try{
      if(navigator.clipboard?.writeText){
        await navigator.clipboard.writeText(approvalMessage);
      }else{
        const field=document.getElementById("b2b-approval-message") as HTMLTextAreaElement|null;
        if(!field)throw Error("Metin alanı bulunamadı");
        field.focus();
        field.select();
        if(!document.execCommand("copy"))throw Error("Kopyalama engellendi");
      }
      toast({title:"Onay mesajı kopyalandı",description:"Müşterinize gönderebilirsiniz."});
    }catch{
      toast({title:"Mesaj kopyalanamadı",description:"Metni kutudan seçerek kopyalayabilirsiniz.",variant:"destructive"});
    }
  };
  if(isLoading)return <div className="p-8 text-muted-foreground">Firma bilgileri yükleniyor…</div>;
  if(isError||!data||!customer)return <div className="p-8"><div className="font-semibold text-destructive">
    {(error as Error)?.message||"Firma bulunamadı"}</div><Link href={back} className="mt-4 inline-block text-primary underline">Listeye dön</Link></div>;
  const approved=customer.applicationStatus==="approved";
  const rejected=customer.applicationStatus==="rejected";
  // Rejected applications can be verified again without waiting for a reapplication.
  const reviewable=customer.applicationStatus==="pending"||rejected;
  const canOpenTaxReview=/^\d{10,11}$/.test(customer.taxNumber||"")&&!action.isPending&&!reviewApproval.isPending&&!taxNumberEditing;
  const openTaxReview=()=>{const taxNumber=customer.taxNumber||"";setReview({taxNumber,taxOffice:customer.taxOffice||"",companyName:customer.companyName||"",city:"",district:"",addressLine:"",saveCompany:false,saveAddress:false,confirmed:false});setReviewSaved(false);reviewApproval.reset();edmLookup.reset();setEdmOpen(true);edmLookup.mutate(taxNumber);};
  return <div className="h-full overflow-y-auto bg-muted/20">
    <div className="mx-auto max-w-7xl space-y-5 p-4 sm:p-7">
      <PreviousPageLink href={back} className="inline-flex items-center gap-2 text-sm font-semibold text-muted-foreground hover:text-foreground">
        <ArrowLeft className="h-4 w-4"/> {source==="application"?"Başvurulara dön":"B2B Müşterilere dön"}
      </PreviousPageLink>
      <div className="overflow-hidden rounded-2xl border bg-background shadow-sm">
        <div className="bg-slate-950 p-5 text-white sm:p-7">
          <div className="flex flex-wrap items-start gap-4">
            <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-white/10">
              <Building2 className="h-7 w-7"/>
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-2xl font-black tracking-tight sm:text-3xl">{customer.companyName||"Firma"}</h1>
                <span className={`rounded-full px-3 py-1 text-xs font-bold ${approved?"bg-emerald-500/20 text-emerald-200":customer.applicationStatus==="rejected"?"bg-red-500/20 text-red-200":"bg-amber-500/20 text-amber-100"}`}>
                  {statusText(customer.applicationStatus)}
                </span>
              </div>
              <div className="mt-2 flex flex-wrap gap-x-5 gap-y-2 text-sm text-slate-300">
                <span className="inline-flex items-center gap-1"><UserRound className="h-4 w-4"/>{fullName||"Yetkili belirtilmemiş"}</span>
                <span className="inline-flex items-center gap-1"><Mail className="h-4 w-4"/>{customer.email||customer.username}</span>
                <span className="inline-flex items-center gap-1"><CalendarDays className="h-4 w-4"/>{trDate(customer.createdAt)}</span>
              </div>
              <p className="mt-3 text-xs text-slate-400">Firma kimliği #{customer.id} · {customer.companyCategory||"Kategori belirtilmemiş"}</p>
            </div>
            <Button variant="secondary" size="sm" onClick={()=>void refetch()}><RefreshCw className="mr-1.5 h-4 w-4"/>Yenile</Button>
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 p-4">
          <div className="flex items-center gap-2 text-sm">
            <ShieldCheck className={customer.taxVerified?"h-4 w-4 text-emerald-600":"h-4 w-4 text-amber-600"}/>
            {customer.taxVerified?"Vergi doğrulandı":"Vergi doğrulaması bekleniyor / mevcut değil"}
          </div>
          <div className="flex flex-wrap gap-2">
            {customer.applicationStatus==="pending"?<>
              <Button onClick={()=>{if(window.confirm("Firma başvurusunu onaylayıp e-posta ile tek kullanımlık şifre göndermek istiyor musunuz?"))action.mutate({type:"approve"});}}
                disabled={action.isPending}><CheckCircle2 className="mr-2 h-4 w-4"/>Onayla</Button>
              <Button variant="destructive" onClick={()=>setRejectOpen(true)}
                disabled={action.isPending}>Reddet</Button>
            </>:null}
            {rejected?<Button type="button" onClick={openTaxReview} disabled={!canOpenTaxReview}>
              <ShieldCheck className="mr-2 h-4 w-4"/>Tekrar Doğrula
            </Button>:null}
            {approved&&customer.mustChangePassword?<Button variant="outline" disabled={action.isPending}
              onClick={()=>{if(window.confirm("Henüz ilk şifresini belirlemeyen kullanıcıya yeni tek kullanımlık şifre gönderilsin mi?"))action.mutate({type:"resend-password"});}}>
              <Mail className="mr-2 h-4 w-4"/>Geçici Şifreyi Yenile
            </Button>:null}
            {source==="application"&&approved?<Button variant="outline" onClick={()=>navigate(`/b2b-musteriler/${customer.id}`)}>
              Müşteri Dashboard'u <ArrowUpRight className="ml-2 h-4 w-4"/>
            </Button>:null}
          </div>
        </div>
      </div>

      <section className="rounded-2xl border bg-background p-4 shadow-sm sm:p-5" aria-label="WhatsApp kampanya bildirim izni">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="flex items-center gap-2 text-base font-bold"><MessageCircle className="h-5 w-5"/> WhatsApp Kampanya Bildirimleri</h2>
          <Badge variant="outline" className={marketingWhatsApp.isError?"":marketingWhatsApp.data?.optedIn?"border-emerald-300 bg-emerald-50 text-emerald-700":""}>
            {marketingWhatsApp.isError?"Durum alınamadı":!marketingWhatsApp.data?"Kontrol ediliyor":marketingWhatsApp.data.optedIn?"İzin açık":"İzin kapalı"}
          </Badge>
        </div>
        <p className="mt-2 text-sm">{marketingWhatsApp.isError?"Kampanya izni okunamadı. Durumu yenileyin.":!marketingWhatsApp.data?"Müşterinin güncel tercihi kontrol ediliyor…":marketingWhatsApp.data.optedIn?"Müşteri WhatsApp üzerinden yeni ürün, indirim ve kampanya bildirimleri almayı kabul ediyor.":"Müşterinin WhatsApp kampanya bildirimi izni kapalı."}</p>
        {marketingWhatsApp.data&&!marketingWhatsApp.isError&&<div className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-xs text-muted-foreground"><span>İzin kaynağı: {marketingSourceLabel(marketingWhatsApp.data.source)}</span><span>Son güncelleme: {trDate(marketingWhatsApp.data.updatedAt)}</span><span>Kampanya gönderimine uygun: {marketingWhatsApp.data.sendable?"Evet":"Hayır"}</span></div>}
        <p className="mt-2 text-xs text-muted-foreground">Web ve mobildeki kampanya tercihi burada gösterilir. Firma onay bildirimi izni ayrı değerlendirilir.</p>
        <Button type="button" className="mt-3" variant="outline" size="sm" disabled={marketingWhatsApp.isFetching} onClick={()=>void marketingWhatsApp.refetch()}><RefreshCw className="mr-2 h-4 w-4"/>Durumu yenile</Button>
      </section>
      {approvalRetryConfirmation}
      {approved?<section className="rounded-2xl border bg-background p-4 shadow-sm sm:p-5" aria-label="Otomatik WhatsApp bildirim durumu">
        <h2 className="flex items-center gap-2 text-base font-bold">
          <MessageCircle className="h-5 w-5"/> Otomatik WhatsApp Onay Bildirimi
        </h2>
        <div className="mt-2 text-sm">
          {approvalWhatsAppError?"Gönderim durumu alınamadı; bağlantıyı kontrol edin."
            :!approvalWhatsApp?"Gönderim kaydı kontrol ediliyor…"
            :!approvalWhatsApp.optedIn?"Firma onay bildirimi için ayrı izin bulunmuyor. Bu durum kampanya izninden bağımsızdır; otomatik onay mesajı gönderilmez."
            :({
              not_queued:"WhatsApp onay mesajı henüz kuyruğa alınmadı.",
              pending:approvalWhatsApp.connected?"WhatsApp onay mesajı gönderim sırasında bekliyor.":"WhatsApp Cloud API ayarları eksik; mesaj beklemede.",
              sending:"WhatsApp Cloud API'ye gönderim deneniyor.",
              accepted:"Meta mesajı kabul etti, teslimat bildirimi bekleniyor.",
              sent:"Mesaj WhatsApp üzerinden gönderildi.",
              delivered:"Mesaj müşterinin WhatsApp hesabına teslim edildi.",
              read:"Mesaj müşteri tarafından okundu.",
              failed:"WhatsApp mesajı gönderilemedi. Meta bağlantısını ve şablonu kontrol edin.",
              unknown:"Gönderim sonucu kesinleşmedi; çift mesajı önlemek için otomatik tekrar denenmez.",
              expired:"Mesaj 24 saat içinde gönderilemediği için süresi doldu.",
              skipped:"Hesap veya izin bilgisi geçersiz olduğu için mesaj gönderilmedi."
            } as Record<string,string>)[approvalWhatsApp.status]||"WhatsApp durumu: "+approvalWhatsApp.status}
        </div>
        {approvalWhatsApp&&!approvalWhatsAppError&&<div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground"><span className={approvalWhatsApp.optedIn?"font-bold text-emerald-700":""}>Firma onay izni: {approvalWhatsApp.optedIn?"Açık":"Kapalı"}</span><span>İzin kaynağı: {marketingSourceLabel(approvalWhatsApp.consentSource??null)}</span><span>İzin güncelleme: {trDate(approvalWhatsApp.consentUpdatedAt)}</span></div>}
        {approvalWhatsApp?.optedIn&&approvalWhatsApp.missing.length>0?
          <p className="mt-2 text-xs text-amber-700">Eksik sunucu ayarları: {approvalWhatsApp.missing.join(", ")}</p>:null}
        {approvalWhatsApp?.templateName&&<p className="mt-2 text-xs text-muted-foreground">Utility şablonu: {approvalWhatsApp.templateName} ({approvalWhatsApp.templateLanguage||"tr"})</p>}
        {approvalWhatsApp?.errorCode&&<div className="mt-2 rounded-lg border p-3 text-sm text-red-600"><p>{approvalWhatsApp.errorCode==="approval_utility_template_not_approved_or_incompatible"||approvalWhatsApp.errorCode==="meta_http_400_error_132001"?"Meta'da onaylı, iki numaralı gövde değişkeni içeren Utility şablonunu kontrol edin.":approvalWhatsApp.errorCode==="meta_http_400_error_131037"||approvalWhatsApp.errorCode==="meta_http_400_error_141010"?"Meta işletme adı veya işletme doğrulaması nedeniyle gönderimi kısıtlıyor.":approvalWhatsApp.errorCode==="approval_template_check_failed"?"Meta şablon durumu doğrulanamadı.": "WhatsApp gönderim hatası."}</p><p className="mt-1 break-all text-xs">Hata kodu: {approvalWhatsApp.errorCode}</p><a className="mt-2 inline-block text-xs underline" href="https://business.facebook.com/wa/manage/message-templates/" target="_blank" rel="noreferrer">Meta şablonlarını aç</a></div>}
        <div className="mt-3 flex flex-wrap gap-2"><Button variant="outline" size="sm" onClick={()=>{void refetchApprovalWhatsApp();void marketingWhatsApp.refetch();}}><RefreshCw className="mr-2 h-4 w-4"/>Durumu yenile</Button>{<Button size="sm" disabled={!approvalWhatsApp?.canRetry||retryApprovalWhatsApp.isPending} title={approvalWhatsApp?.retryReason||"WhatsApp onay bildirimi tekrar gönder"} onClick={async()=>{if(await confirmApprovalRetry("Bu firmaya onay bildirimi tekrar gönderim kuyruğuna alınacak. Meta ücretleri uygulanabilir.","WhatsApp onay bildirimi","Tekrar gönder"))retryApprovalWhatsApp.mutate();}}><MessageCircle className="mr-2 h-4 w-4"/>{retryApprovalWhatsApp.isPending?"Kuyruğa alınıyor…":"WhatsApp Bildirimini Tekrar Gönder"}</Button>}</div>
        {approvalWhatsApp?.retryReason&&<p className="mt-2 text-xs text-muted-foreground">{approvalWhatsApp.retryReason}</p>}
        {!!approvalWhatsApp?.attemptCount&&<p className="mt-2 text-xs text-muted-foreground">Gönderim denemesi: {approvalWhatsApp.attemptCount}</p>}
        {approvalWhatsApp?.updatedAt?
          <p className="mt-2 text-xs text-muted-foreground">Son durum: {trDate(approvalWhatsApp.updatedAt)}</p>:null}
        <p className="mt-2 text-xs text-muted-foreground">
          WhatsApp şablon mesajı Meta onayı ve ayrıca müşteri izni gerektirir. API kabulü teslim garantisi değildir.
        </p>
      </section>:null}

      {approvalReady?<section className="rounded-2xl border bg-background p-4 shadow-sm sm:p-5" aria-label="Firma onay mesajı">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold">Firma Onay Mesajı</h2>
            <p className="mt-1 text-xs text-muted-foreground">
              {customer.mustChangePassword
                ?`Geçici şifre e-postası gönderim kaydı: ${trDate(customer.credentialsSentAt)}`
                :"Müşteri ilk giriş şifresini belirlemiş; mesajda geçici şifre iddiası yer almaz."}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={()=>void copyApprovalMessage()}>
              <Copy className="mr-2 h-4 w-4"/>Onay Mesajını Kopyala
            </Button>
            {whatsappNumber?<Button size="sm" variant="outline"
              onClick={()=>window.open(`https://wa.me/${whatsappNumber}?text=${encodeURIComponent(approvalMessage)}`,"_blank","noopener,noreferrer")}>
              <MessageCircle className="mr-2 h-4 w-4"/>WhatsApp'tan Gönder
            </Button>:null}
          </div>
        </div>
        <Textarea id="b2b-approval-message" aria-label="Kopyalanabilir firma onay mesajı"
          className="mt-4 min-h-56 resize-y bg-muted/15 text-sm leading-6" readOnly value={approvalMessage}/>
        <p className="mt-2 text-xs text-muted-foreground">
          Firma adı ve kayıtlı e-posta otomatik doldurulur. WhatsApp seçeneği mesajı açar; gönderim müşteriye onay verdiğinizde yapılır.
        </p>
      </section>:null}

      <Dialog open={edmOpen} onOpenChange={open=>{if(!reviewApproval.isPending)setEdmOpen(open);}}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader><DialogTitle>EDM vergi sorgulaması ve başvuru onayı</DialogTitle><DialogDescription>EDM kaydını başvuruyla karşılaştırın. CheckUser e-Fatura posta kutularını, TÜRMOB ise kayıtlı firma ve adres bilgilerini sorgular. Sonuçları inceleyin; başvuru onayı ayrı bir işlemdir.</DialogDescription></DialogHeader>
          <div className="space-y-3">
            <div className="rounded-lg border p-3 text-sm space-y-1"><strong>Başvuru: {customer.companyName}</strong><p>VKN / TCKN: {review.taxNumber}</p>
              {edmLookup.isPending&&<p>Canlı EDM sorgulanıyor…</p>}
              {edmLookup.isError&&<p role="alert" className="text-destructive">{edmLookup.error.message} — Bu sonuç vergi numarasının geçersiz olduğunu göstermez.</p>}
              {edmLookup.data&&<><p>{edmLookup.data.mailboxes.length?"e-Fatura posta kutusu bulundu":"Aktif posta kutusu dönmedi. Mükellefiyet ve e-Arşiv uygunluğu ayrıca kontrol edilmeli."}</p>{edmLookup.data.mailboxes.map((m,i)=><div key={i} className="rounded border p-2"><p className="font-semibold">{m.title||"Unvan yok"}</p><p className="break-all text-xs">{m.alias}</p>{m.title&&<Button type="button" size="sm" variant="outline" disabled={reviewApproval.isPending} onClick={()=>setReview(old=>({...old,companyName:m.title,saveCompany:true,confirmed:false}))}>Bu unvanı seç</Button>}</div>)}</>}
              <Button type="button" size="sm" variant="outline" disabled={edmLookup.isPending||reviewApproval.isPending} onClick={()=>edmLookup.mutate(review.taxNumber)}>EDM sorgusunu yenile</Button>
            </div>
            {edmOpen&&<EdmTurmobLookup taxId={review.taxNumber} disabled={edmLookup.isPending||reviewApproval.isPending} onApply={v=>setReview(old=>({...old,companyName:v.name.slice(0,240)||old.companyName,taxOffice:v.taxOffice.slice(0,180)||old.taxOffice,city:v.city.slice(0,100)||old.city,district:v.district.slice(0,100)||old.district,addressLine:v.address||old.addressLine,saveCompany:old.saveCompany||!!v.name,saveAddress:old.saveAddress||!!(v.city&&v.district&&v.address),confirmed:false}))}/>}
            <fieldset disabled={reviewApproval.isPending} className="space-y-3">
              <label className="block text-sm">Firma unvanı<Input value={review.companyName} maxLength={240} onChange={e=>setReview(old=>({...old,companyName:e.target.value,confirmed:false}))}/></label>
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={review.saveCompany} onChange={e=>setReview(old=>({...old,saveCompany:e.target.checked,confirmed:false}))}/> Seçilen unvanı müşteri hesabına kaydet</label>
              <label className="block text-sm">Vergi dairesi (manuel teyit)<Input value={review.taxOffice} maxLength={180} onChange={e=>setReview(old=>({...old,taxOffice:e.target.value,confirmed:false}))}/></label>
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={review.saveAddress} onChange={e=>setReview(old=>({...old,saveAddress:e.target.checked,confirmed:false}))}/> Teyit edilen vergi adresini hesaba ekle</label>
              {review.saveAddress&&<div className="grid gap-2 sm:grid-cols-2"><label className="text-sm">İl<Input value={review.city} maxLength={100} onChange={e=>setReview(old=>({...old,city:e.target.value,confirmed:false}))}/></label><label className="text-sm">İlçe<Input value={review.district} maxLength={100} onChange={e=>setReview(old=>({...old,district:e.target.value,confirmed:false}))}/></label><label className="sm:col-span-2 text-sm">Açık adres<Textarea value={review.addressLine} maxLength={700} onChange={e=>setReview(old=>({...old,addressLine:e.target.value,confirmed:false}))}/></label></div>}
              <label className="flex items-start gap-2 rounded-lg border p-3 text-sm"><input type="checkbox" checked={review.confirmed} onChange={e=>setReview(old=>({...old,confirmed:e.target.checked}))}/> Vergi bilgilerini güvenilir belgeyle manuel kontrol ettim ve bu firmanın başvurusunu onaylamak istiyorum.</label>
            </fieldset>
            {reviewApproval.isError&&<p role="alert" className="text-sm text-destructive">{reviewSaved?"Vergi bilgileri kaydedildi ancak hesap onayı tamamlanmadı. ":""}{reviewApproval.error.message}</p>}
          </div>
          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" disabled={reviewApproval.isPending} onClick={()=>setEdmOpen(false)}>Vazgeç</Button>
            {!rejected&&<Button type="button" variant="destructive" disabled={reviewApproval.isPending||action.isPending||customer.applicationStatus!=="pending"} onClick={()=>{setEdmOpen(false);setRejectOpen(true);}}>Reddet</Button>}
            <Button type="button" disabled={edmLookup.isPending||reviewApproval.isPending||action.isPending||!reviewable||!review.confirmed||review.taxOffice.trim().length<2||(review.saveCompany&&review.companyName.trim().length<2)||(review.saveAddress&&(!review.city.trim()||!review.district.trim()||review.addressLine.trim().length<5))} onClick={()=>reviewApproval.mutate()}>{reviewApproval.isPending?"İşleniyor…":"Hesabı doğrula ve onayla"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={rejectOpen} onOpenChange={open=>{if(!action.isPending)setRejectOpen(open);}}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Firma başvurusunu reddet</DialogTitle>
            <DialogDescription>
              Red nedenini yazın. Başvuru reddedildiğinde gerekçe, yeniden başvuru bağlantısıyla
              birlikte firma e-posta adresine otomatik olarak gönderilir. Bildirim kaydı da oluşturulur.
            </DialogDescription>
          </DialogHeader>
          <label htmlFor="b2b-rejection-reason" className="text-sm font-semibold">Red nedeni (zorunlu)</label>
          <Textarea id="b2b-rejection-reason" rows={5} maxLength={1000}
            placeholder="Örn. Vergi dairesi bilgileri eksik veya firma unvanı ile VKN uyuşmuyor. Lütfen güncelleyerek tekrar başvurun."
            value={rejectionReason} onChange={event=>setRejectionReason(event.target.value)}
            disabled={action.isPending}/>
          <div className="text-xs text-muted-foreground">{rejectionReason.trim().length}/1000 karakter · En az 10 karakter</div>
          <DialogFooter>
            <Button variant="outline" onClick={()=>setRejectOpen(false)} disabled={action.isPending}>Vazgeç</Button>
            <Button variant="destructive" disabled={action.isPending||rejectionReason.trim().length<10}
              onClick={()=>action.mutate({type:"reject",reason:rejectionReason})}>
              {action.isPending?"Kaydediliyor…":"Reddet ve Kullanıcıyı Bilgilendir"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {customer.applicationStatus==="rejected"&&<section className="rounded-xl border border-red-200 bg-red-50 p-5 text-sm text-red-950">
        <h2 className="font-bold">Firma başvurusu reddedildi</h2>
        <p className="mt-2 whitespace-pre-wrap break-words"><strong>Red nedeni:</strong> {customer.rejection?.reason||"Önceki red işleminde gerekçe kaydedilmemiş."}</p>
        <div className="mt-3 text-xs">
          <p>Red tarihi: {trDate(customer.rejection?.rejectedAt)}</p>
          <p>E-posta bildirimi: {customer.rejection?.emailSentAt
            ?`Gönderildi (${trDate(customer.rejection.emailSentAt)})`
            :"Gönderilemedi veya henüz gönderilmedi"}</p>
          {customer.rejection?.emailError?<p className="mt-1">Gönderim sorunu: {customer.rejection.emailError}</p>:null}
        </div>
        <p className="mt-3">Firma aynı e-posta adresi ve vergi numarasıyla yeniden başvurabilir.</p>
        {customer.rejection&&<Button className="mt-3" variant="outline" disabled={action.isPending}
          onClick={()=>action.mutate({type:"resend-rejection"})}>
          <Mail className="mr-2 h-4 w-4"/>Red Bildirimini Yeniden Gönder
        </Button>}
      </section>}

      {approved&&stats?<div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Tile icon={Package} label="Sipariş sayısı" value={stats.orderCount}/>
        <Tile icon={CreditCard} label="Toplam sipariş tutarı" value={tl(stats.orderTotal)} description="Başarısız ödemeler hariç"/>
        <Tile icon={WalletCards} label="Tahsilatı onaylanan" value={tl(stats.paidTotal)} description="Sipariş ödeme durumlarına göre"/>
        <Tile icon={Clock3} label="Ödeme bekleyen siparişler" value={stats.awaitingPayment}/>
        <Tile icon={ReceiptText} label="Fatura sayısı" value={stats.invoiceCount}/>
        <Tile icon={RotateCcw} label="İade kaydı" value={stats.returnCount}/>
        <Tile icon={Headphones} label="Açık destek talebi" value={stats.openSupport}/>
        <Tile icon={Activity} label="Defter hareketi" value={stats.ledgerEntryCount} description="Müşteri tarafından girilen özel kayıtlar"/>
      </div>:null}

      <Tabs value={tab} onValueChange={setTab} className="space-y-4">
        <TabsList className="h-auto flex-wrap justify-start gap-1 bg-transparent p-0">
          <TabsTrigger value="overview">Firma Bilgileri</TabsTrigger>
          {approved?<>
            <TabsTrigger value="orders">Siparişler</TabsTrigger>
            <TabsTrigger value="invoices">Faturalar</TabsTrigger>
            <TabsTrigger value="returns">İadeler</TabsTrigger>
            <TabsTrigger value="support">Destek</TabsTrigger>
            <TabsTrigger value="addresses">Adresler</TabsTrigger>
            <TabsTrigger value="ledger">Defter</TabsTrigger>
            <TabsTrigger value="activity">Tüm Hareketler</TabsTrigger>
            <TabsTrigger value="insights">Kullanım Analizi</TabsTrigger>
            <TabsTrigger value="exclusive-products">İşletmeye Özel Ürün</TabsTrigger>
          </>:null}
        </TabsList>
        <TabsContent value="overview" className="space-y-4">
          <div className="rounded-2xl border bg-background p-5">
            <h2 className="mb-4 text-lg font-bold">Firma ve yetkili bilgileri</h2>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <Field label="Firma adı" value={customer.companyName}/>
              <Field label="Firma yetkilisi" value={fullName}/>
              <Field label="Üyelik e-postası" value={customer.email}/>
              <div className="min-w-0 rounded-xl border bg-muted/15 p-3"><div className="mb-1 text-xs text-muted-foreground">Cep telefonu</div>{phoneEditing?<div className="space-y-2"><Input type="tel" value={phoneDraft} onChange={e=>setPhoneDraft(e.target.value)} placeholder="+90 5XX XXX XX XX"/><p className="text-xs text-muted-foreground">Numara değişirse eski pazarlama izni yeni numaraya aktarılmaz.</p><div className="flex gap-2"><Button size="sm" disabled={phoneUpdate.isPending} onClick={()=>phoneUpdate.mutate()}>Kaydet</Button><Button size="sm" variant="outline" disabled={phoneUpdate.isPending} onClick={()=>setPhoneEditing(false)}>Vazgeç</Button></div></div>:<div className="flex flex-wrap items-center justify-between gap-2"><strong className="min-w-0 flex-1 break-words text-sm">{customer.phone||"—"}</strong><div className="flex shrink-0 items-center gap-1.5"><FieldCopy label="Cep telefonu" value={customer.phone}/><Button type="button" size="sm" variant="outline" onClick={()=>{setPhoneDraft(customer.phone||"");setPhoneEditing(true);}}>Düzenle</Button></div></div>}</div>
              <Field label="Kullanıcı adı" value={customer.username}/>
              <Field label="Firma kategorisi" value={customer.companyCategory}/>
              <div className="min-w-0 rounded-xl border bg-muted/15 p-3"><div className="mb-1 text-xs text-muted-foreground">Vergi numarası</div>{reviewable&&taxNumberEditing?<form className="space-y-2" onSubmit={e=>{e.preventDefault();taxNumberUpdate.mutate();}}>
                <Input value={taxNumberDraft} inputMode="numeric" maxLength={14} autoFocus aria-label="Yeni vergi numarası" placeholder="10 haneli VKN veya 11 haneli TCKN" disabled={taxNumberUpdate.isPending} onChange={e=>setTaxNumberDraft(e.target.value)}/>
                <p className="text-xs text-muted-foreground">Numara değişince eski vergi dairesi ve doğrulama silinir.</p>
                <div className="flex gap-2"><Button type="submit" size="sm" disabled={taxNumberUpdate.isPending||!/^\d{10,11}$/.test(taxNumberDraft.replace(/[\s.-]/g,""))}>{taxNumberUpdate.isPending?"Kaydediliyor…":"Kaydet"}</Button><Button type="button" size="sm" variant="outline" disabled={taxNumberUpdate.isPending} onClick={()=>setTaxNumberEditing(false)}>Vazgeç</Button></div>
              </form>:<div className="flex flex-wrap items-center gap-2"><strong className="min-w-0 flex-1 break-words text-sm">{fieldText(customer.taxNumber)}</strong><FieldCopy label="Vergi numarası" value={customer.taxNumber}/>{reviewable&&<Button type="button" size="sm" variant="outline" disabled={action.isPending||reviewApproval.isPending} onClick={()=>{setTaxNumberDraft(customer.taxNumber||"");setTaxNumberEditing(true);}}>Düzenle</Button>}{reviewable&&<Button size="sm" type="button" disabled={!canOpenTaxReview} onClick={openTaxReview}><ShieldCheck className="mr-1 h-4 w-4"/>{rejected?"Tekrar Doğrula":"Doğrula"}</Button>}</div>}</div>
              <Field label="Vergi dairesi" value={customer.taxOffice}/>
              <Field label="Vergi doğrulaması" value={customer.taxVerified?"Doğrulandı":"Doğrulanmadı"}/>
              <Field label="Başvuru durumu" value={statusText(customer.applicationStatus)}/>
              <Field label="Başvuru tarihi" value={trDate(customer.createdAt)}/>
              <Field label="Onay tarihi" value={trDate(customer.approvedAt)}/>
              <Field label="Son şifre gönderimi" value={trDate(customer.credentialsSentAt)}/>
              <Field label="Hesap erişimi" value={customer.isActive?"Aktif":"Pasif"}/>
              <Field label="İlk şifre durumu" value={customer.mustChangePassword?"Yeni şifre bekleniyor":"Yeni şifre zorunluluğu yok"}/>
            </div>
          </div>
          {approved&&customer.isActive?<div className="rounded-2xl border bg-background p-5 space-y-4">
            <div>
              <h2 className="flex items-center gap-2 font-bold"><Mail className="h-4 w-4"/> Üyelik e-postasını değiştir</h2>
              <p className="mt-1 text-xs text-muted-foreground">
                Yeni adres hesabın giriş e-postası ve kullanıcı adı olur. O adrese tek kullanımlık şifre gönderilir.
                Kullanıcı ilk girişte yeni şifresini belirlemek zorundadır. Önceki şifre geçersiz kalır.
              </p>
            </div>
            <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
              <label className="space-y-1 text-sm">
                <span className="font-medium">Yeni e-posta adresi</span>
                <Input type="email" autoComplete="off" placeholder="yeni@firma.com" maxLength={254}
                  value={emailDraft} disabled={emailUpdate.isPending}
                  onChange={event=>{setEmailDraft(event.target.value);setEmailConfirm(false);}}/>
              </label>
              <Button type="button" disabled={emailUpdate.isPending||
                  !/^\S+@\S+\.\S+$/.test(emailDraft.trim())||
                  emailDraft.trim().toLowerCase()===(customer.email||customer.username||"").toLowerCase()}
                onClick={()=>setEmailConfirm(true)}>
                <Mail className="mr-2 h-4 w-4"/> E-postayı Değiştir ve Şifre Gönder
              </Button>
            </div>
            {emailConfirm&&<div className="space-y-3 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
              <p><b>Bu değişiklik mevcut şifreyi geçersiz kılacak.</b> Tek kullanımlık giriş şifresi
                <b> {emailDraft.trim().toLowerCase()}</b> adresine gönderilecek. E-postanın firmaya ait olduğunu kontrol edin.</p>
              <div className="flex flex-wrap gap-2">
                <Button type="button" disabled={emailUpdate.isPending} onClick={()=>emailUpdate.mutate()}>
                  {emailUpdate.isPending?"Gönderiliyor…":"Onayla ve Geçici Şifre Gönder"}
                </Button>
                <Button type="button" variant="outline" disabled={emailUpdate.isPending} onClick={()=>setEmailConfirm(false)}>
                  Vazgeç
                </Button>
              </div>
            </div>}
            <p className="text-xs text-muted-foreground">
              E-posta gönderimi başarısız olursa eski adres ve mevcut şifre korunur. İşlem yönetici kimliğiyle kaydedilir.
            </p>
          </div>:null}
          <div className="rounded-2xl border bg-background p-5 space-y-4">
            <div>
              <h2 className="font-bold">Vergi bilgileri ve manuel teyit</h2>
              <p className="text-xs text-muted-foreground mt-1">Yönetici tarafından işaretlenen teyit, resmî vergi servisi doğrulaması yerine geçmez. Değişiklikler yönetici kimliğiyle kaydedilir.</p>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="space-y-1 text-sm">
                <span className="font-medium">Vergi dairesi</span>
                <Input value={taxOfficeDraft} maxLength={180} onChange={e=>setTaxOfficeDraft(e.target.value)} placeholder="Vergi dairesi adı"/>
              </label>
              <label className="flex items-center gap-3 rounded-xl border p-3 text-sm">
                <input type="checkbox" className="h-4 w-4" checked={taxVerifiedDraft} onChange={e=>setTaxVerifiedDraft(e.target.checked)}/>
                <span>Vergi bilgilerini manuel kontrol ettim</span>
              </label>
            </div>
            <Input value={taxNote} onChange={e=>setTaxNote(e.target.value)} maxLength={500} placeholder="İç not (isteğe bağlı)"/>
            <div>
              <Button type="button" disabled={taxUpdate.isPending||taxVerifiedDraft&&!taxOfficeDraft.trim()}
                onClick={()=>{if(window.confirm("Vergi dairesi ve manuel kontrol durumunu kaydetmek istiyor musunuz?"))taxUpdate.mutate();}}>
                {taxUpdate.isPending?"Kaydediliyor…":"Vergi bilgilerini kaydet"}
              </Button>
            </div>
          </div>
          <div className="rounded-xl border bg-background p-4 text-sm text-muted-foreground">
            {approved
              ?"Bu dashboard, müşterinin B2B hesabıyla ilişkilendirilmiş işlemleri gösterir. Mevcut olmayan hareketler sıfır görünür; onaysız tahsilat tutarı ödenmiş kabul edilmez."
              :customer.applicationStatus==="rejected"
                ?"Bu başvuru reddedilmiş. Tekrar Doğrula ile TÜRMOB sorgusunu yenileyip onaylayabilirsiniz. Firma aynı e-posta ve vergi numarasıyla yeniden başvuru da yapabilir."
                :"Başvuru beklemede. Firma onaylandığında müşteri hareketleri ve dashboard bu sayfada açılır."}
          </div>
        </TabsContent>
        <TabsContent value="exclusive-products"><CustomerExclusiveProducts key={customer.id} id={customer.id} company={customer.companyName||customer.email||"Müşteri"}/></TabsContent>
        <TabsContent value="orders"><ItemList items={data.orders} kind="orders"/></TabsContent>
        <TabsContent value="invoices"><ItemList items={data.invoices} kind="invoices"/></TabsContent>
        <TabsContent value="returns"><ItemList items={data.returns} kind="returns"/></TabsContent>
        <TabsContent value="support"><ItemList items={data.support} kind="support"/></TabsContent>
        <TabsContent value="addresses"><ItemList items={data.addresses} kind="addresses" limit={50}/></TabsContent>
        <TabsContent value="ledger">
          <p className="mb-3 text-xs text-muted-foreground">Müşterinin manuel girdiği defter hareketleridir; resmî muhasebe veya firma alacağı olarak değerlendirilmez.</p>
          <ItemList items={data.ledger} kind="ledger"/>
        </TabsContent>
        <TabsContent value="insights" className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-lg font-bold">Müşteri kullanım analizi</h2>
              <p className="text-sm text-muted-foreground">Son 30 gün · Yalnızca giriş yapmış kullanıcıların yeni kayıtları</p>
            </div>
            <Button variant="outline" size="sm" onClick={()=>void queryClient.invalidateQueries({queryKey:["/api/admin/b2b-customer-center",id,"insights"]})}>Yenile</Button>
          </div>
          {insightsLoading?<div className="rounded-xl border p-6">Kullanım bilgileri yükleniyor…</div>
          :insightsError?<div className="rounded-xl border p-6 text-destructive">Kullanım verileri alınamadı.</div>
          :insights?<>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Tile icon={Activity} label="Ürün görüntüleme" value={insights.summary.product_views||0}/>
              <Tile icon={Clock3} label="Aktif ürün inceleme" value={formatDuration(insights.summary.seconds||0)}/>
              <Tile icon={CalendarDays} label="Aktif gün" value={insights.summary.active_days||0}/>
              <Tile icon={UserRound} label="Toplam oturum" value={insights.summary.sessions||0}/>
              <Tile icon={Home} label="Web oturumları" value={insights.summary.web_sessions||0}/>
              <Tile icon={Package} label="Mobil uygulama oturumları" value={insights.summary.mobile_sessions||0}/>
              <Tile icon={RefreshCw} label="Son kullanım" value={trDate(insights.summary.last_seen)}/>
              <Tile icon={Activity} label="Günlük ortalama oturum" value={((insights.summary.sessions||0)/30).toFixed(1)}/>
            </div>
            <div className="rounded-xl border bg-background p-5">
              <h3 className="mb-3 font-bold">En çok incelenen ürünler</h3>
              {!insights.products.length?<Empty text="Henüz bu müşteriye ait ürün görüntüleme kaydı yok."/>:
              <div className="overflow-x-auto"><table className="w-full text-left text-sm">
                <thead><tr className="border-b text-xs text-muted-foreground"><th className="py-2">Ürün</th><th>Görüntüleme</th><th>İnceleme süresi</th><th>Son görüntüleme</th></tr></thead>
                <tbody>{insights.products.map(p=><tr key={p.product_id} className="border-b last:border-0">
                  <td className="py-3 pr-3 font-medium">{p.product_name||p.product_id}</td>
                  <td>{p.views||0}</td><td>{formatDuration(p.seconds||0)}</td>
                  <td className="whitespace-nowrap">{trDate(p.last_seen)}</td>
                </tr>)}</tbody>
              </table></div>}
            </div>
            <div className="rounded-xl border bg-background p-5">
              <h3 className="mb-3 font-bold">Son 14 gün ürün ilgisi</h3>
              {!insights.daily.length?<Empty text="Henüz günlük kullanım kaydı yok."/>:
              <div className="space-y-2">
                {insights.daily.map(day=><div key={day.day} className="flex items-center gap-3 text-sm">
                  <span className="w-24 shrink-0 text-muted-foreground">{day.day}</span>
                  <div className="h-2 flex-1 overflow-hidden rounded-full bg-muted">
                    <div className="h-full rounded-full bg-primary" style={{width:Math.max(2,100*day.views/Math.max(1,...insights.daily.map(d=>d.views)))+"%"}}/>
                  </div>
                  <span className="w-24 text-right">{day.views} ürün · {day.sessions} oturum</span>
                </div>)}
              </div>}
            </div>
            <div className="rounded-xl border bg-background p-5">
              <h3 className="mb-3 font-bold">Son kullanım hareketleri</h3>
              <div className="divide-y">{insights.recent.map((event,i)=><div key={event.created_at+i} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
                <div className="min-w-0">
                  <div className="font-medium">{event.event_type==="session"?"Uygulama kullanımı":event.event_type==="product_view"?"Ürün görüntülendi":"Ürün incelendi"}</div>
                  <p className="text-xs text-muted-foreground">{event.product_name||"—"} · {event.platform==="mobile"?"Mobil uygulama":"Web"} {event.event_type==="product_duration"?"· "+formatDuration(event.duration_seconds):""}</p>
                </div>
                <span className="text-xs text-muted-foreground">{trDate(event.created_at)}</span>
              </div>)}</div>
              {!insights.recent.length?<Empty/>:null}
            </div>
            <p className="text-xs text-muted-foreground">{insights.note} Geçmişte izlenmemiş süreler tahmin edilmez. Bu rapor müşteri hizmetleri içindir.</p>
          </>:null}
        </TabsContent>
        <TabsContent value="activity" className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div><h2 className="font-bold">Hareket geçmişi</h2>
              <p className="text-xs text-muted-foreground">Sipariş, fatura, iade, destek, adres ve defter hareketleri · Sayfa {page}</p></div>
            <div className="flex items-center gap-2">
              <Button variant="outline" size="sm" disabled={page===1||historyLoading} onClick={()=>setPage(x=>Math.max(1,x-1))}>
                <ChevronLeft className="mr-1 h-4 w-4"/>Önceki</Button>
              <Button variant="outline" size="sm" disabled={!timeline?.hasMore||historyLoading} onClick={()=>setPage(x=>x+1)}>
                Sonraki<ChevronRight className="ml-1 h-4 w-4"/></Button>
            </div>
          </div>
          {historyLoading?<div className="p-6 text-sm text-muted-foreground">Hareketler yükleniyor…</div>
            :historyError?<div className="p-6 text-sm text-destructive">Hareketler alınamadı. Yeniden deneyin.</div>
            :!timeline?.rows.length?<Empty/>
            :<div className="overflow-hidden rounded-xl border bg-background">
              <div className="divide-y">{timeline.rows.map((event)=>(
                <div key={event.type+event.id} className="flex items-center gap-3 p-4">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-muted">
                    <Activity className="h-4 w-4"/>
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="font-semibold">{event.title} <span className="ml-1 text-xs font-normal text-muted-foreground">{statusText(event.status)}</span></div>
                    <div className="truncate text-xs text-muted-foreground">{event.detail||"Kayıt"}</div>
                    <div className="mt-1 text-xs text-muted-foreground">{trDate(event.happened_at)}</div>
                  </div>
                  {event.amount!==null&&event.amount!==undefined?<div className="font-semibold">{tl(event.amount)}</div>:null}
                </div>))}</div>
              <div className="border-t bg-muted/20 p-3 text-xs text-muted-foreground">
                Toplam {timeline.total} hareket · {page}. sayfa
              </div>
            </div>}
        </TabsContent>
      </Tabs>
    </div>
  </div>;
}
