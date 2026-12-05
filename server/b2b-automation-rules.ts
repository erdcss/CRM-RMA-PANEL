export function staticMarketingTemplate(t:any):boolean{
  if(t?.status!=="APPROVED"||t?.category!=="MARKETING"||!Array.isArray(t.components)||!t.components.some((x:any)=>x.type==="BODY"))return false;
  return t.components.every((x:any)=>{
    if(!x||typeof x!=="object")return false;
    if(x.type==="HEADER")return x.format==="TEXT"&&typeof x.text==="string"&&!x.text.includes("{{");
    if(x.type==="BODY"||x.type==="FOOTER")return typeof x.text==="string"&&!x.text.includes("{{");
    if(x.type==="BUTTONS")return Array.isArray(x.buttons)&&x.buttons.every((b:any)=>(b.type==="URL"&&typeof b.url==="string"&&!b.url.includes("{{"))||b.type==="PHONE_NUMBER");
    return false;
  });
}
