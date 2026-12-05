import {useState} from "react";
import {useQuery,useQueryClient} from "@tanstack/react-query";
import {Button} from "@/components/ui/button";
import {useCaliskanConfirm} from "@/components/caliskan-confirm";
import {toast} from "@/hooks/use-toast";
const API="/api/admin/b2b-whatsapp-inbox";
const statusLabels:Record<string,string>={accepted:"API kabul",handoff:"Yetkiliye aktarım",unknown:"Belirsiz",skipped:"Atlandı",sending:"İşleniyor"};
const descriptions:Record<string,[string,string]>={ai_draft:["AI temsilci — cevap taslağı","Görüşmede AI cevap hazırla. Yönetici kontrol ederek gönderir."],ai_auto:["AI temsilci — otomatik yanıt","Yeni ürün ve karşılama mesajlarına otomatik cevap. Belirsiz veya özel talepler bekleyen görüşmeye aktarılır."],wa_welcome:["Otomatik karşılama","Yeni görüşmede selamlaşan müşteriye bir defa otomatik karşılama."],email_reminder:["İlk giriş hatırlatma e-postası","Açıldıktan sonra onaylanan ve 24 saat içinde ilk şifresini belirlemeyen müşteriye bir hatırlatma. Şifre içermez veya değiştirmez."],marketing_welcome:["İzinli pazarlama karşılama","Mevcut Meta şablonuna ve açık pazarlama iznine bağlı."],bulk:["Toplu mesaj gönderimi","Onaylı şablon, izinli kitle ve yönetici başlatma onayı gerekir. Kapatılırsa kuyruk durur."],approval_whatsapp:["Üyelik onay WhatsApp bildirimi","Mevcut onay şablonu ve müşteri iznine bağlı; şifre gönderilmez."]};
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
    <div className="grid gap-3 lg:grid-cols-2">{q.data?.settings.map(s=><div className="rounded-2xl border bg-background p-5 space-y-3" key={s.key}><div className="flex justify-between gap-3"><h3 className="font-semibold">{descriptions[s.key]?.[0]||s.key}</h3><Button size="sm" variant={s.enabled?"default":"outline"} role="switch" aria-checked={s.enabled} disabled={!!busy} onClick={()=>void toggle(s.key,!s.enabled)}>{busy===s.key?"İşleniyor":s.enabled?"Açık":"Kapalı"}</Button></div><p className="text-sm text-muted-foreground">{descriptions[s.key]?.[1]}</p><p className="text-xs text-muted-foreground">{q.data?.runs.filter(x=>x.key===s.key).map(x=>(statusLabels[x.status]||x.status)+": "+x.count).join(" · ")||"Yeni otomasyon işlem kaydı yok"}</p></div>)}</div>
    <p className="text-xs text-muted-foreground">Yeni otomasyonlar varsayılan kapalıdır. AI yalnızca yerel olarak belirlenen genel talep türünü ve herkese açık ürün adlarını işler; müşteri kimliği, ham mesajlar, özel ürünler ve fiyatlar modele gönderilmez. AI yanıtları 24 saatlik pencere ile sınırlıdır. Otomatik gönderimden önce gerçek test ve veri işleme kontrollerini tamamlayın.</p>
  </section>;
}
