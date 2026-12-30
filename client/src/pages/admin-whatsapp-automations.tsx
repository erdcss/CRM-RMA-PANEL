import {useState} from "react";
import {useQuery,useQueryClient} from "@tanstack/react-query";
import {Button} from "@/components/ui/button";
import {useCaliskanConfirm} from "@/components/caliskan-confirm";
import {toast} from "@/hooks/use-toast";
const API="/api/admin/b2b-whatsapp-inbox";
const statusLabels:Record<string,string>={accepted:"API kabul",handoff:"Yetkiliye aktarım",unknown:"Belirsiz",skipped:"Atlandı",sending:"İşleniyor"};
const descriptions:Record<string,[string,string]>={application_alert:["Yeni firma başvurusu","Yeni üyelik ve yeniden başvurularda firma adı ile telefon numarasını yöneticiye WhatsApp üzerinden iletir. Şablon bekleyen mesajlar 24 saat saklanır."],ai_draft:["AI temsilci — cevap taslağı","Görüşmede AI cevap hazırla. Yönetici kontrol ederek gönderir."],ai_auto:["AI temsilci — otomatik yanıt","Yeni ürün ve karşılama mesajlarına otomatik cevap. Belirsiz veya özel talepler bekleyen görüşmeye aktarılır."],wa_welcome:["Otomatik karşılama","Yeni görüşmede selamlaşan müşteriye bir defa otomatik karşılama."],email_reminder:["İlk giriş hatırlatma e-postası","Açıldıktan sonra onaylanan ve 24 saat içinde ilk şifresini belirlemeyen müşteriye bir hatırlatma. Şifre içermez veya değiştirmez."],marketing_welcome:["İzinli pazarlama karşılama","Mevcut Meta şablonuna ve açık pazarlama iznine bağlı."],bulk:["Toplu mesaj gönderimi","Onaylı şablon, izinli kitle ve yönetici başlatma onayı gerekir. Kapatılırsa kuyruk durur."],cart_reminder:["Sepet hatırlatma","Sepeti 4 saattir bekleyen müşteriye WhatsApp hatırlatması. Yalnızca kampanya izni olan firmalara, 09.00–20.00 arasında, sepet başına bir kez ve müşteri başına haftada en fazla bir kez gider. 72 saatten eski sepetlere gitmez."],approval_whatsapp:["Üyelik onay WhatsApp bildirimi","Mevcut onay şablonu ve müşteri iznine bağlı; şifre gönderilmez."]};
type Data={settings:{key:string;enabled:boolean}[];runs:{key:string;status:string;count:number}[];aiConfigured:boolean;workersEnabled:boolean};
async function request<T>(body?:unknown):Promise<T>{const r=await fetch(API+"/automations",{credentials:"include",cache:"no-store",...(body?{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)}:{})});const d=await r.json().catch(()=>({}));if(!r.ok)throw Error(d.error||"İşlem başarısız");return d;}
export default function WhatsAppAutomations(){
  const q=useQuery({queryKey:[API,"automations"],queryFn:()=>request<Data>(),retry:false,refetchInterval:15000});
  const {confirm,confirmation}=useCaliskanConfirm();
  const qc=useQueryClient();const [busy,setBusy]=useState("");const [error,setError]=useState("");
  async function toggle(key:string,enabled:boolean){
    if(busy)return;
    if(!await confirm(enabled?"Bu otomasyonu etkinleştirmek gerçek müşteri mesajı/e-posta gönderimine veya AI işlemine izin verebilir.":"Devam eden HTTP gönderimi geri alınamaz.",enabled?"Otomasyonu aç":"Otomasyonu kapat",enabled?"Etkinleştir":"Kapat"))return;
    setBusy(key);setError("");try{await request({key,enabled});await qc.invalidateQueries({queryKey:[API,"automations"]});toast({title:enabled?"Otomasyon açıldı":"Otomasyon kapatıldı",description:descriptions[key]?.[0]||key});}catch(e){setError(e instanceof Error?e.message:"Ayar kaydedilemedi");}finally{setBusy("");}
  }
  return <section className="space-y-4 p-4 sm:p-6">{confirmation}<div><h2 className="text-xl font-bold">Otomasyon Merkezi</h2><p className="text-sm text-muted-foreground">Çalışma kuralları, izinler ve işlem geçmişi</p></div>
    <div className="rounded-2xl border bg-background p-4"><h3 className="font-semibold">Üyelik onayı · Tek kullanımlık şifre</h3><p className="mt-1 text-sm text-muted-foreground">Mevcut zorunlu güvenlik akışı: başvuru onayında kayıtlı e-posta adresine tek kullanımlık şifre gönderilir; ilk girişte yeni şifre belirlenir. E-posta başarısızsa hesap etkinleşmez. Bu güvenlik adımı kapatılamaz. Hatırlatma ayrı ayardır.</p></div>
    {q.data&&<p className="text-xs text-muted-foreground">OpenAI: {q.data.aiConfigured?"Yapılandırıldı":"Anahtar eksik"} · Arka plan çalışanları: {q.data.workersEnabled?"Etkin":"Kapalı"}</p>}
    {(error||q.error)&&<p role="alert" className="rounded-lg border border-red-300 p-3 text-red-600">{error||q.error?.message}</p>}
    {q.isLoading&&<p>Yükleniyor...</p>}
    <div className="grid gap-3 lg:grid-cols-2">{q.data?.settings.map(s=><div className="rounded-2xl border bg-background p-5 space-y-3" key={s.key}><div className="flex justify-between gap-3"><h3 className="font-semibold">{descriptions[s.key]?.[0]||s.key}</h3><Button size="sm" variant={s.enabled?"default":"outline"} role="switch" aria-checked={s.enabled} disabled={!!busy} onClick={()=>void toggle(s.key,!s.enabled)}>{busy===s.key?"İşleniyor":s.enabled?"Açık":"Kapalı"}</Button></div><p className="text-sm text-muted-foreground">{descriptions[s.key]?.[1]}</p>{s.key==="application_alert"?<ApplicationTest/>:s.key==="cart_reminder"?<CartReminderInfo enabled={s.enabled}/>:<p className="text-xs text-muted-foreground">{q.data?.runs.filter(x=>x.key===s.key).map(x=>(statusLabels[x.status]||x.status)+": "+x.count).join(" · ")||"Yeni otomasyon işlem kaydı yok"}</p>}</div>)}</div>
    <p className="text-xs text-muted-foreground">AI yalnızca yerel olarak belirlenen genel talep türünü ve herkese açık ürün adlarını işler; müşteri kimliği, ham mesajlar, özel ürünler ve fiyatlar modele gönderilmez. AI yanıtları 24 saatlik pencere ile sınırlıdır. Otomatik gönderimden önce gerçek test ve veri işleme kontrollerini tamamlayın.</p>
  </section>;
}

type CartInfo={template:string;message:string;due:number;counts:{status:string;count:number}[];lastError:string|null};
const cartTemplateLabels:Record<string,string>={APPROVED:"Onaylandı",PENDING:"Meta onayı bekleniyor",REJECTED:"Meta reddetti",PAUSED:"Meta duraklattı",DISABLED:"Meta kapattı",NOT_FOUND:"Otomasyon açılınca Meta onayına gönderilir",CREATE_FAILED:"Meta'ya gönderilemedi",BODY_MISMATCH:"Meta'daki metin farklı",CHECK_FAILED:"Kontrol başarısız",CHECKING:"Kontrol ediliyor",NO_CONFIG:"Bağlantı eksik",NO_ACCOUNT:"İşletme hesabı ID eksik"};
function CartReminderInfo({enabled}:{enabled:boolean}){
  const info=useQuery({queryKey:["/api/admin/b2b-cart-whatsapp"],queryFn:async()=>{
    const res=await fetch("/api/admin/b2b-cart-whatsapp",{credentials:"include",cache:"no-store"});
    if(!res.ok)throw Error("Sepet hatırlatma durumu alınamadı.");
    return await res.json() as CartInfo;
  },refetchInterval:30000,retry:false});
  if(info.error)return <p role="alert" className="text-sm text-destructive">{info.error.message}</p>;
  if(!info.data)return null;
  return <div className="space-y-2 text-sm break-words">
    <p className="rounded-lg border bg-muted/30 p-3 text-xs">{info.data.message.replace("{{1}}","Örnek Firma").replace("{{2}}","3")}</p>
    <p>Mesaj şablonu · <strong>{cartTemplateLabels[info.data.template]||info.data.template}</strong></p>
    <p>{enabled?"Sırada bekleyen":"Şu an uygun sepet"} · <strong>{info.data.due}</strong></p>
    <p className="text-xs text-muted-foreground">{info.data.counts.map(x=>(alertLabels[x.status]||x.status)+": "+x.count).join(" · ")||"Henüz hatırlatma gönderilmedi"}</p>
    {info.data.lastError&&<p className="text-xs text-destructive">Son hata: {info.data.lastError}</p>}
    <p className="text-xs text-muted-foreground">Meta hesabı engelliyse hatırlatmalar harcanmaz, engel kalkana kadar bekler.</p>
  </div>;
}
type AlertInfo={to:string;senderNameState:string;senderNumber:string;template:string;recent:{is_test:boolean;status:string;error_code:string|null;created_at:string}[]};
const alertLabels:Record<string,string>={AVAILABLE_WITHOUT_REVIEW:"İncelenmeden kullanılabilir",PENDING_REVIEW:"Meta incelemesinde",DECLINED:"Reddedildi",NONE:"Onay kaydı yok",EXPIRED:"Süresi doldu",UNAVAILABLE:"Durum alınamadı",APPROVED:"Onaylandı",PENDING:"Meta onayı bekleniyor",CHECKING:"Kontrol ediliyor",REJECTED:"Reddedildi",NO_CONFIG:"Bağlantı eksik",NOT_FOUND:"Şablon bulunamadı",CHECK_FAILED:"Kontrol başarısız",waiting:"Sırada",sending:"Gönderiliyor",accepted:"Meta kabul etti",sent:"Gönderildi",delivered:"Teslim edildi",read:"Okundu",failed:"Başarısız",unknown:"Sonuç belirsiz",expired:"Süresi doldu",skipped:"Atlandı"};
function ApplicationTest(){
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const path=API+"/application-alert";
  const info=useQuery({queryKey:[path],queryFn:async()=>{
    const res=await fetch(path,{credentials:"include",cache:"no-store"});
    if(!res.ok)throw Error("Durum alınamadı");
    return await res.json() as AlertInfo;
  },refetchInterval:10000,retry:false});
  async function test(){
    if(busy)return;
    setBusy(true);setError("");
    try{
      const res=await fetch(path+"/test",{method:"POST",credentials:"include",headers:{"Content-Type":"application/json"},body:JSON.stringify({test:true})});
      const data=await res.json();
      if(!res.ok||!data.ok)throw Error(data.error||"Test sonucu alınamadı.");
      toast({title:"Meta test mesajını kabul etti",description:"Teslim durumu burada güncellenecek."});
    }catch(e){setError(e instanceof Error?e.message:"Test sonucu alınamadı.");}
    finally{setBusy(false);void info.refetch();}
  }
  return <div className="space-y-2 text-sm break-words">
    {info.data&&<><p>Alıcı <strong>{info.data.to}</strong></p>
    <p>Gönderen {info.data.senderNumber} · Görünen ad <strong>{alertLabels[info.data.senderNameState]||info.data.senderNameState}</strong></p>
    <p>Mesaj şablonu · {alertLabels[info.data.template]||info.data.template}</p>
    {info.data.recent.map(x=><p key={String(x.is_test)} aria-live="polite">{x.is_test?"Son test":"Son başvuru"} · {new Date(x.created_at).toLocaleString("tr-TR")} · {alertLabels[x.status]||x.status} {x.error_code==="meta_http_400_error_131037"?"· 131037 — Meta gönderim için ayrıca görünen ad onayı istiyor.":x.error_code}</p>)}</>}
    {info.data&&(["DECLINED","PENDING_REVIEW","EXPIRED","NONE"].includes(info.data.senderNameState)||(["UNAVAILABLE","CHECKING","AVAILABLE_WITHOUT_REVIEW"].includes(info.data.senderNameState)&&info.data.recent.some(x=>x.error_code?.endsWith("_131037"))))&&<p className="rounded-lg border p-3 text-sm">İşletme adını <a className="underline" href="https://business.facebook.com/wa/manage/phone-numbers/" target="_blank" rel="noopener noreferrer">WhatsApp Manager → Telefon numaraları</a> bölümünden kontrol edin. Testler otomatik tekrarlanmaz.</p>}
    <Button type="button" size="sm" disabled={busy||!info.data} onClick={()=>void test()}>{busy?"Gönderiliyor…":"Test mesajı gönder"}</Button>
    <p className="text-xs text-muted-foreground">Test, örnek firma bilgileriyle yalnızca yöneticiye gider. Başvuru oluşturmaz.</p>
    {(error||info.error)&&<p role="alert" className="text-destructive">{error||info.error?.message}</p>}
  </div>;
}
