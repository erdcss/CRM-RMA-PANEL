// Pure rules for the WhatsApp cart reminder. No database or network access.
export const CART_WA_TEMPLATE="caliskan_sepet_hatirlatma_v1";
export const CART_WA_BODY="Merhaba {{1}}, Çalışkan B2B sepetinizde {{2}} çeşit ürün sizi bekliyor. Siparişinizi tamamlamak için sepetinizi açabilirsiniz. Stok ve fiyatlar zamanla değişebilir.";
export const CART_WA_URL="https://b2b.ecalisgan.com/pazaryeri-sepetim";
// Meta classifies abandoned-cart messages as marketing, so marketing consent is required.
export const cartTemplateRequest={name:CART_WA_TEMPLATE,category:"MARKETING",language:"tr",components:[
  {type:"BODY",text:CART_WA_BODY,example:{body_text:[["Örnek Firma","3"]]}},
  {type:"FOOTER",text:"Mesajları durdurmak için DUR yazın."},
  {type:"BUTTONS",buttons:[{type:"URL",text:"Sepetimi aç",url:CART_WA_URL}]},
]};
export function cartTemplateState(list:any[]):string{
  const t=list.find(x=>x?.name===CART_WA_TEMPLATE&&x?.language==="tr");
  if(!t)return "NOT_FOUND";
  return t.components?.find((x:any)=>x.type==="BODY")?.text===CART_WA_BODY?String(t.status||"UNKNOWN"):"BODY_MISMATCH";
}
export function cartReminderComponents(company:unknown,itemCount:number){
  const name=String(company||"").replace(/[\s\u0000-\u001f\u202a-\u202e\u2066-\u2069]+/g," ").trim().slice(0,120)||"değerli müşterimiz";
  return [{type:"body",parameters:[{type:"text",text:name},{type:"text",text:String(Math.max(1,Math.trunc(itemCount)))}]}];
}
/** Customers are only messaged between 09:00 and 20:00 Turkish time. */
export function withinSendingHours(now:Date):boolean{
  const hour=Number(new Intl.DateTimeFormat("en-GB",{timeZone:"Europe/Istanbul",hour:"2-digit",hourCycle:"h23"}).format(now));
  return hour>=9&&hour<20;
}
