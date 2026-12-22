// Pure helpers: describe a Meta template for the campaign screen and build its send payload.
export type CampaignSlot={place:"body"|"header"|"url"|"copy_code";label:string;max:number;name?:string;button?:number};
export type CampaignShape={body:string;count:number;image:boolean;slots:CampaignSlot[]};
export type CampaignTemplateResult={shape:CampaignShape;reason?:undefined}|{shape:null;reason:string};

const CATEGORIES=["MARKETING","UTILITY"];
const no=(reason:string):CampaignTemplateResult=>({shape:null,reason});
const tokens=(text:string)=>Array.from(new Set(Array.from(text.matchAll(/\{\{([^{}]*)\}\}/g),(m:RegExpMatchArray)=>m[1].trim())));

/** Body slots always come first, so {{n}} in the returned body equals values[n-1]. */
export function describeCampaignTemplate(t:any):CampaignTemplateResult{
  if(t?.status!=="APPROVED")return no("Meta onayı yok");
  if(!CATEGORIES.includes(t.category))return no("Bu kategori toplu mesajda kullanılamaz");
  if(!Array.isArray(t.components))return no("Şablon içeriği okunamadı");
  const named=t.parameter_format==="NAMED";
  const bodySlots:CampaignSlot[]=[],headerSlots:CampaignSlot[]=[],buttonSlots:CampaignSlot[]=[];
  let body="",image=false,seenBody=false,seenHeader=false;
  for(const x of t.components){
    if(x?.type==="BODY"&&!seenBody&&typeof x.text==="string"){
      seenBody=true;body=x.text;
      const found=tokens(body);
      if(named){
        if(found.some(n=>!/^[a-z0-9_]+$/.test(n)))return no("Metin değişkenleri okunamadı");
        body=body.replace(/\{\{([^{}]*)\}\}/g,(_m:string,n:string)=>"{{"+(found.indexOf(n.trim())+1)+"}}");
        for(const name of found)bodySlots.push({place:"body",label:name,max:700,name});
      }else{
        const numbers=found.map(Number).sort((a,b)=>a-b);
        if(numbers.some((n,i)=>n!==i+1))return no("Metin değişkenleri okunamadı");
        for(const n of numbers)bodySlots.push({place:"body",label:"Şablon alanı "+n,max:700});
      }
      if(found.length>20)return no("Metin değişkeni sayısı çok fazla");
    }else if(x?.type==="HEADER"&&!seenHeader){
      seenHeader=true;
      if(x.format==="IMAGE")image=true;
      else if(x.format==="TEXT"&&typeof x.text==="string"){
        const found=tokens(x.text);
        if(found.length>1)return no("Başlık değişkenleri okunamadı");
        if(found.length)headerSlots.push({place:"header",label:"Başlık alanı",max:60,...(named?{name:found[0]}:{})});
      }else return no("Başlık türü desteklenmiyor: "+String(x.format||"bilinmiyor"));
    }else if(x?.type==="FOOTER"&&typeof x.text==="string"){
      // Footers are static in Meta templates and need no parameters.
    }else if(x?.type==="BUTTONS"&&Array.isArray(x.buttons)){
      for(const [i,b] of x.buttons.entries()){
        if(b?.type==="URL"&&typeof b.url==="string"){
          if(b.url.includes("{{"))buttonSlots.push({place:"url",label:"Buton bağlantısı: "+b.url.replace(/\{\{[^{}]*\}\}/g,"…"),max:700,button:i});
        }else if(b?.type==="COPY_CODE")buttonSlots.push({place:"copy_code",label:"Kupon kodu",max:15,button:i});
        else if(b?.type!=="PHONE_NUMBER"&&b?.type!=="QUICK_REPLY")return no("Buton türü desteklenmiyor: "+String(b?.type||"bilinmiyor"));
      }
    }else return no("Şablon bölümü desteklenmiyor: "+String(x?.type||"bilinmiyor"));
  }
  if(!seenBody)return no("Şablonun gövde metni yok");
  const slots=[...bodySlots,...headerSlots,...buttonSlots];
  return {shape:{body,count:slots.length,image,slots}};
}

export function validCampaignValues(shape:CampaignShape,values:unknown):values is string[]{
  return Array.isArray(values)&&values.length===shape.count&&values.every((v,i)=>
    typeof v==="string"&&!!v.trim()&&v.length<=shape.slots[i].max&&!/[\r\n\t]| {5}/.test(v));
}

/** imageHeader is the already prepared Meta image parameter for IMAGE headers. */
export function buildCampaignComponents(shape:CampaignShape,values:string[],imageHeader?:unknown):any[]{
  const filled=shape.slots.map((slot,i)=>({slot,value:values[i]}));
  const text=({slot,value}:{slot:CampaignSlot;value:string})=>({type:"text",...(slot.name?{parameter_name:slot.name}:{}),text:value});
  const header=filled.filter(x=>x.slot.place==="header").map(text);
  const body=filled.filter(x=>x.slot.place==="body").map(text);
  const components:any[]=[];
  if(shape.image)components.push({type:"header",parameters:[imageHeader]});
  else if(header.length)components.push({type:"header",parameters:header});
  if(body.length)components.push({type:"body",parameters:body});
  for(const {slot,value} of filled){
    if(slot.place==="url")components.push({type:"button",sub_type:"url",index:String(slot.button),parameters:[{type:"text",text:value}]});
    if(slot.place==="copy_code")components.push({type:"button",sub_type:"copy_code",index:String(slot.button),parameters:[{type:"coupon_code",coupon_code:value}]});
  }
  return components;
}
