// Meta reports the real reason for an accepted-but-undelivered message only in the
// status webhook. Keep the code (never the message text or phone) so admins can act on it.
export function deliveryErrorCode(status:any):string{
  const code=Number(status?.errors?.[0]?.code);
  return Number.isSafeInteger(code)&&code>0?"meta_delivery_error_"+code:"meta_delivery_failed";
}
const reasons:Record<string,string>={
  "131042":"WhatsApp hesabının ödeme yönteminde sorun var. WhatsApp Yöneticisi'nde bu hesaba geçerli bir ödeme yöntemi ekleyin veya kontrol edin.",
  "131037":"Gönderen numaranın görünen adı onaylı değil.",
  "131031":"WhatsApp işletme hesabı Meta tarafından kilitlenmiş veya kısıtlanmış.",
  "368":"WhatsApp işletme hesabı ilke ihlali nedeniyle geçici olarak engellenmiş.",
  "130497":"İşletme hesabının bu ülkedeki kullanıcılara mesaj göndermesi kısıtlı.",
  "131026":"Mesaj bu alıcıya teslim edilemiyor (WhatsApp kullanmıyor veya sürümü eski olabilir).",
  "131049":"Meta, alıcının aldığı pazarlama mesajı sınırı nedeniyle teslim etmedi.",
  "131050":"Alıcı bu işletmeden pazarlama mesajı almayı durdurmuş.",
  "131048":"Spam oranı sınırı nedeniyle gönderim kısıtlandı.",
  "130429":"Gönderim hızı sınırı aşıldı.",
  "132001":"Şablon bu WhatsApp hesabında veya bu dilde bulunamadı.",
  "133010":"Gönderen telefon numarası Cloud API'ye kayıtlı değil.",
  "190":"WhatsApp erişim anahtarı geçersiz veya süresi dolmuş.",
};
export function describeDeliveryError(value:unknown):string{
  const text=String(value||"");
  const code=text.match(/_error_(\d+)$/)?.[1];
  if(code)return "Meta "+code+": "+(reasons[code]||"Meta mesajı teslim etmedi. Bu kodu Meta hata kodları listesinden kontrol edin.");
  if(text==="meta_delivery_failed")return "Meta mesajı teslim etmedi (neden kodu kaydedilmemiş).";
  return "Gönderim sonucu doğrulanamadı.";
}
/** Reduce Meta's health_status response to the fields shown in the panel. */
export function summarizeHealth(health:any){
  const state=(v:unknown)=>["AVAILABLE","LIMITED","BLOCKED"].includes(String(v))?String(v):"UNKNOWN";
  const clip=(v:unknown)=>typeof v==="string"?v.slice(0,300):"";
  return {status:state(health?.can_send_message),
    problems:(Array.isArray(health?.entities)?health.entities:[]).slice(0,10).flatMap((e:any)=>{
      const errors=(Array.isArray(e?.errors)?e.errors:[]).slice(0,5).map((x:any)=>({
        entity:clip(e.entity_type),code:Number(x?.error_code)||null,description:clip(x?.error_description),solution:clip(x?.possible_solution)}));
      return errors.length||state(e?.can_send_message)==="AVAILABLE"?errors:[{entity:clip(e?.entity_type),code:null,description:state(e?.can_send_message),solution:""}];
    })};
}
