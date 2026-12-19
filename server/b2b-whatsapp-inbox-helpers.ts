export function normalizeWaId(value:unknown):string|null {
  return typeof value==="string" && /^\d{7,15}$/.test(value) ? value : null;
}
export function waTimestamp(value:unknown,now=Date.now()):Date|null{
  const seconds=typeof value==="string"||typeof value==="number"?Number(value):NaN;
  const ms=seconds*1000;
  return Number.isSafeInteger(ms)&&ms>0&&ms<=now ? new Date(ms):null;
}
export function isWaWindowOpen(value:unknown,now=Date.now()):boolean{
  const at=value instanceof Date?value.getTime():typeof value==="string"?Date.parse(value):NaN;
  return Number.isFinite(at)&&at<=now&&now-at<24*60*60*1000;
}
export function waBody(m:any):string{
  const text=m?.text?.body??m?.button?.text??m?.interactive?.button_reply?.title??m?.interactive?.list_reply?.title??m?.image?.caption??m?.document?.caption??m?.video?.caption;
  if(typeof text==="string"&&text.trim())return text.slice(0,4096);
  const labels:Record<string,string>={image:"Görsel",document:"Belge",audio:"Ses",video:"Video",sticker:"Çıkartma",location:"Konum",contacts:"Kişi",reaction:"Tepki"};
  return "["+(labels[String(m?.type)]||"Desteklenmeyen mesaj türü")+"]";
}
