// Pure helpers: turn the admin template form into Meta components, and read a Meta template back into the form.
export type TemplateForm={header:string;body:string;footer:string;buttonText:string;buttonUrl:string;examples:string[]};
type Built={components:any[];error?:undefined}|{components:null;error:string};
const fail=(error:string):Built=>({components:null,error});
const text=(v:unknown)=>typeof v==="string"?v.replace(/\r\n?/g,"\n").trim():"";
export const EDITABLE_STATUSES=["APPROVED","REJECTED","PAUSED"];

/** Distinct {{n}} numbers, or null when a placeholder is malformed or the numbers are not 1..n. */
export function templateVariables(body:string):number[]|null{
  const found=Array.from(body.matchAll(/\{\{([^{}]*)\}\}/g),m=>m[1]);
  if(found.some(x=>!/^[1-9]\d?$/.test(x))||/[{}]/.test(body.replace(/\{\{\d+\}\}/g,"")))return null;
  const numbers=Array.from(new Set(found.map(Number))).sort((a,b)=>a-b);
  return numbers.every((n,i)=>n===i+1)?numbers:null;
}
export function buildTemplateComponents(input:any):Built{
  const header=text(input?.header),body=text(input?.body),footer=text(input?.footer);
  const buttonText=text(input?.buttonText),buttonUrl=text(input?.buttonUrl);
  if(!body)return fail("Mesaj metni gerekli.");
  if(body.length>1024)return fail("Mesaj metni en fazla 1024 karakter olabilir.");
  if(/\n{3,}/.test(body))return fail("Mesaj metninde art arda birden fazla boş satır kullanılamaz.");
  if(header.length>60||/[\n{}]/.test(header))return fail("Başlık tek satır, en fazla 60 karakter ve değişkensiz olmalı.");
  if(footer.length>60||/[\n{}]/.test(footer))return fail("Alt bilgi tek satır, en fazla 60 karakter ve değişkensiz olmalı.");
  const variables=templateVariables(body);
  if(!variables)return fail("Değişkenleri {{1}}, {{2}} biçiminde ve sırayla kullanın.");
  if(variables.length>10)return fail("En fazla 10 değişken kullanılabilir.");
  if(/^\{\{\d+\}\}|\{\{\d+\}\}$/.test(body))return fail("Mesaj metni değişkenle başlayamaz veya bitemez.");
  if(/\}\}\s*\{\{/.test(body))return fail("İki değişken arasına metin ekleyin.");
  const examples=Array.isArray(input?.examples)?input.examples.map(text):[];
  if(examples.length!==variables.length||examples.some((x:string)=>!x||x.length>200||/[\n{}]/.test(x)))return fail("Her değişken için tek satırlık bir örnek yazın.");
  if(Boolean(buttonText)!==Boolean(buttonUrl))return fail("Buton için hem yazı hem bağlantı girin.");
  if(buttonText.length>25||/[\n{}]/.test(buttonText))return fail("Buton yazısı en fazla 25 karakter olabilir.");
  if(buttonUrl){
    let url:URL|undefined;try{url=new URL(buttonUrl);}catch{}
    if(!url||url.protocol!=="https:"||buttonUrl.length>2000||/[\s{}]/.test(buttonUrl))return fail("Buton bağlantısı https:// ile başlayan sabit bir adres olmalı.");
  }
  const components:any[]=[];
  if(header)components.push({type:"HEADER",format:"TEXT",text:header});
  components.push({type:"BODY",text:body,...(variables.length?{example:{body_text:[examples]}}:{})});
  if(footer)components.push({type:"FOOTER",text:footer});
  if(buttonUrl)components.push({type:"BUTTONS",buttons:[{type:"URL",text:buttonText,url:buttonUrl}]});
  return {components};
}
/** Meta replaces every component on edit, so anything the form cannot represent must block editing. */
export function readTemplateForm(t:any):{form:TemplateForm;reason?:undefined}|{form:null;reason:string}{
  const no=(reason:string)=>({form:null,reason});
  if(!EDITABLE_STATUSES.includes(t?.status))return no("Meta incelemesi bitmeden düzenlenemez");
  if(!["MARKETING","UTILITY"].includes(t.category)||!Array.isArray(t.components))return no("Bu şablon türü panelden düzenlenemez");
  const form:TemplateForm={header:"",body:"",footer:"",buttonText:"",buttonUrl:"",examples:[]};
  for(const x of t.components){
    if(x?.type==="HEADER"&&x.format==="TEXT"&&typeof x.text==="string"&&!x.text.includes("{{"))form.header=x.text;
    else if(x?.type==="BODY"&&typeof x.text==="string"){
      const variables=templateVariables(x.text);
      if(!variables)return no("Değişken biçimi panelden düzenlenemez");
      form.body=x.text;
      const saved=x.example?.body_text?.[0];
      form.examples=variables.map((_,i)=>typeof saved?.[i]==="string"?saved[i]:"");
    }
    else if(x?.type==="FOOTER"&&typeof x.text==="string")form.footer=x.text;
    else if(x?.type==="BUTTONS"&&x.buttons?.length===1&&x.buttons[0]?.type==="URL"&&typeof x.buttons[0].url==="string"&&!x.buttons[0].url.includes("{{")){
      form.buttonText=String(x.buttons[0].text||"");form.buttonUrl=x.buttons[0].url;
    }
    else return no("Görsel veya özel buton içeriyor; Meta'da düzenleyin");
  }
  return form.body?{form}:no("Şablon metni okunamadı");
}
