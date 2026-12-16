// Read-only reconciliation. An EDM document must match the saved order,
// buyer, scenario, currency and payable total before being linked.
const uuidPattern=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
export const officialUuidValid=(v:unknown):v is string=>typeof v==="string"&&uuidPattern.test(v);
const xmlDecode=(s:string)=>s.replace(/&(?:amp|lt|gt|quot|apos|#\d{1,7}|#x[\da-fA-F]{1,6});/g,e=>{
 const named:Record<string,string>={"&amp;":"&","&lt;":"<","&gt;":">","&quot;":'"',"&apos;":"'"};
 if(named[e])return named[e];const n=e.startsWith("&#x")?parseInt(e.slice(3,-1),16):Number(e.slice(2,-1));return n>0&&n<=0x10ffff&&!(n>=0xd800&&n<=0xdfff)?String.fromCodePoint(n):"";
});
const elements=(s:string,n:string)=>Array.from(s.matchAll(new RegExp("<((?:[\\w.-]+:)?)"+n+"(?:\\s[^<>]*?)?(?<!/)>([\\s\\S]*?)<\\/\\1"+n+"\\s*>","g")),m=>m[2]);
const field=(s:string,n:string)=>{const a=elements(s,n);return a.length===1&&!a[0].includes("<")?xmlDecode(a[0].trim()):"";};
const moneyMinor=(s:string)=>{if(!/^\d{1,12}(?:\.\d{1,2})?$/.test(s))return -1;const [w,f=""]=s.split(".");return Number(w)*100+Number(f.padEnd(2,"0"));};
export type EdmLinkHeader={uuid:string;number:string;status:string;receiver:string;sender:string;profile:string};
export function verifyB2BOfficialXml(bytes:Buffer,header:EdmLinkHeader,expected:{orderNumber:string;taxId:string;profile:string;totalMinor:number}){
 if(bytes.length>16*1024*1024||!officialUuidValid(header.uuid)||!expected.orderNumber||!/^\d{10,11}$/.test(expected.taxId)||!Number.isSafeInteger(expected.totalMinor)||expected.totalMinor<1)return false;
 const xml=(bytes[0]===255&&bytes[1]===254?bytes.toString("utf16le"):bytes[0]===254&&bytes[1]===255&&bytes.length%2===0?Buffer.from(bytes).swap16().toString("utf16le"):bytes.toString("utf8")).replace(/^\uFEFF/,"").trim();
 if(/<!DOCTYPE|<!ENTITY/i.test(xml)||! /^(?:<\?xml[^?]*\?>\s*)?<(?:[\w.-]+:)?Invoice(?:\s|>)/.test(xml))return false;
 // Strip embedded signature and style attachments before reading business fields.
 const cleaned=xml.replace(/<((?:[\w.-]+:)?)UBLExtensions(?:\s[^>]*)?>[\s\S]*?<\/\1UBLExtensions\s*>/g,"").replace(/<((?:[\w.-]+:)?)AdditionalDocumentReference(?:\s[^>]*)?>[\s\S]*?<\/\1AdditionalDocumentReference\s*>/g,"");
 const monetary=elements(cleaned,"LegalMonetaryTotal");
 const recipient=elements(cleaned,"AccountingCustomerParty");
 const supplier=elements(cleaned,"AccountingSupplierParty");
 const ids=(party:string)=>elements(party,"PartyIdentification").map(p=>field(p,"ID"));
 const orderRefs=elements(cleaned,"OrderReference").map(p=>field(p,"ID"));
 const notes=elements(cleaned,"Note").filter(n=>!n.includes("<")).map(n=>xmlDecode(n.trim()));
 // A specific order reference is mandatory; matching only amount or buyer is insufficient.
 const hasOrder=orderRefs.includes(expected.orderNumber)||notes.includes("B2B sipariş: "+expected.orderNumber);
 const hasIdentity=(party:string,id:string)=>ids(party).filter(v=>/^\d{10,11}$/.test(v)).length===1&&ids(party).includes(id);
 return header.receiver===expected.taxId&&header.profile===expected.profile&&header.status==="SEND - SUCCEED"&&
  field(cleaned,"UUID").toLowerCase()===header.uuid.toLowerCase()&&
  // ID is not globally unique within UBL; use the root-level ID before UUID.
  field(cleaned.split(/<(?:[\w.-]+:)?UUID(?:\s|>)/)[0],"ID")===header.number&&
  field(cleaned,"ProfileID")===expected.profile&&field(cleaned,"InvoiceTypeCode")==="SATIS"&&field(cleaned,"DocumentCurrencyCode")==="TRY"&&
  monetary.length===1&&moneyMinor(field(monetary[0],"PayableAmount"))===expected.totalMinor&&
  recipient.length===1&&hasIdentity(recipient[0],expected.taxId)&&supplier.length===1&&hasIdentity(supplier[0],header.sender)&&hasOrder;
}
