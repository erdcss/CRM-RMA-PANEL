import {validCarrierVkn} from "../shared/edm-carrier-vkn";
import {z} from "zod";
import {vatMatchesNet,type calculateB2BInvoice} from "../shared/edm-b2b-billing";
import {officialUuidValid} from "./edm-official-link";

const text=(max:number)=>z.string().trim().min(1).max(max);
const partySchema=z.object({name:text(200),taxId:z.string().regex(/^\d{10,11}$/),taxOffice:text(100),city:text(100),district:text(100),address:text(500),firstName:text(100).optional(),lastName:text(100).optional()}).superRefine((p,ctx)=>{if(p.taxId.length===11&&(!p.firstName||!p.lastName))ctx.addIssue({code:"custom",message:"Şahıs için ad ve soyad ayrı girilmeli."});});
const aliasSchema=text(250).refine(v=>!/[<>\r\n]/.test(v));
export const issuerSchema=z.object({party:partySchema,alias:aliasSchema});
const dateSchema=z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(s=>Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s);
export const sendInputSchema=z.object({confirmed:z.literal(true),buyerFirstName:z.string().trim().max(100).optional(),buyerLastName:z.string().trim().max(100).optional(),receiverAlias:z.string().trim().max(250).optional(),internet:z.object({paymentDate:dateSchema,shippingDate:dateSchema,carrierName:text(200),carrierTaxId:z.string().refine(validCarrierVkn)}).optional()});
export function configuredIssuer(){
 try{const parsed=issuerSchema.safeParse(JSON.parse(process.env.EDM_B2B_ISSUER_JSON||"null"));return parsed.success?parsed.data:null;}catch{return null;}
}
export const b2bSendEnabled=()=>process.env.EDM_B2B_SEND_ENABLED==="true"&&process.env.EDM_MODE==="production"&&!!configuredIssuer();
export type Party=z.infer<typeof partySchema>;
export type Issuer=z.infer<typeof issuerSchema>;
export type SendInput=z.infer<typeof sendInputSchema>;
type Totals=NonNullable<ReturnType<typeof calculateB2BInvoice>>;
const esc=(v:string)=>v.replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&apos;"}[c]!));
const tag=(name:string,value:string)=>"<cbc:"+name+">"+esc(value)+"</cbc:"+name+">";
const agg=(name:string,value:string)=>"<cac:"+name+">"+value+"</cac:"+name+">";
const amount=(name:string,n:number)=>{if(!Number.isSafeInteger(n)||n<0)throw Error("Geçersiz fatura tutarı.");return '<cbc:'+name+' currencyID="TRY">'+(n/100).toFixed(2)+"</cbc:"+name+">";};
const country=agg("Country",tag("Name","Türkiye"));
const address=(p:Party)=>agg("PostalAddress",tag("StreetName",p.address)+tag("CitySubdivisionName",p.district)+tag("CityName",p.city)+country);
const identification=(p:Party)=>agg("PartyIdentification",'<cbc:ID schemeID="'+(p.taxId.length===10?"VKN":"TCKN")+'">'+p.taxId+"</cbc:ID>");
const party=(p:Party)=>agg("Party",identification(p)+(p.taxId.length===10?agg("PartyName",tag("Name",p.name)):"")+address(p)+agg("PartyTaxScheme",agg("TaxScheme",tag("Name",p.taxOffice)))+(p.taxId.length===11?agg("Person",tag("FirstName",p.firstName!)+tag("FamilyName",p.lastName!)):""));
const taxCategory=agg("TaxCategory",agg("TaxScheme",tag("Name","KDV")+tag("TaxTypeCode","0015")));
const taxSubtotal=(net:number,tax:number,vat:number)=>agg("TaxSubtotal",amount("TaxableAmount",net)+amount("TaxAmount",tax)+tag("Percent",String(vat))+taxCategory);
export function buildB2BInvoiceUbl(input:{uuid:string;date:string;time:string;orderNumber:string;orderDate:string;issuer:Issuer;recipient:unknown;profile:string;totals:Totals;paymentMethod:string;internet?:SendInput["internet"];shippingNote?:string}){
 const {uuid,date,time,orderNumber,orderDate,totals}=input;
 const issuer=issuerSchema.parse(input.issuer);
 const recipient=partySchema.parse(input.recipient);
 const profile=input.profile;
 if(!officialUuidValid(uuid)||!dateSchema.safeParse(date).success||!dateSchema.safeParse(orderDate).success||orderDate>date||!/^\d{2}:\d{2}:\d{2}$/.test(time)||!orderNumber||orderNumber.length>200||!["TEMELFATURA","TICARIFATURA","EARSIVFATURA"].includes(profile))throw Error("Belge kimliği veya senaryo geçersiz.");
 if(!totals.lines.length||totals.lines.length>100||totals.netMinor+totals.taxMinor!==totals.totalMinor||totals.netBeforeMinor-totals.discountNetMinor!==totals.netMinor)throw Error("Fatura toplamları eşleşmiyor.");
 const taxGroups=new Map<number,{net:number,tax:number}>();
 let sumNet=0,sumTax=0,sumBefore=0,sumDiscount=0;
 const lineXml=totals.lines.map((l,i)=>{
   if(!l.name||!Number.isSafeInteger(l.quantity)||l.quantity<1||![1,10,20].includes(l.vat)||!/^\d+\.\d{8}$/.test(l.unitPrice)||Math.round(Number(l.unitPrice)*l.quantity*100)!==l.originalNetMinor||l.originalNetMinor-l.discountNetMinor!==l.netMinor||!vatMatchesNet(l.netMinor,l.vat,l.taxMinor)||l.netMinor+l.taxMinor!==l.grossMinor)throw Error("Satır tutarları eşleşmiyor.");
   sumNet+=l.netMinor;sumTax+=l.taxMinor;sumBefore+=l.originalNetMinor;sumDiscount+=l.discountNetMinor;
   const group=taxGroups.get(l.vat)||{net:0,tax:0};group.net+=l.netMinor;group.tax+=l.taxMinor;taxGroups.set(l.vat,group);
   const allowance=l.discountNetMinor?agg("AllowanceCharge",tag("ChargeIndicator","false")+tag("AllowanceChargeReason","Havale/EFT iskontosu")+amount("Amount",l.discountNetMinor)+amount("BaseAmount",l.originalNetMinor)):"";
   return agg("InvoiceLine",tag("ID",String(i+1))+'<cbc:InvoicedQuantity unitCode="'+(l.unit==="adet"?"C62":"BX")+'">'+l.quantity+"</cbc:InvoicedQuantity>"+amount("LineExtensionAmount",l.netMinor)+allowance+agg("TaxTotal",amount("TaxAmount",l.taxMinor)+taxSubtotal(l.netMinor,l.taxMinor,l.vat))+agg("Item",tag("Name",l.name))+agg("Price",'<cbc:PriceAmount currencyID="TRY">'+l.unitPrice+"</cbc:PriceAmount>"));
 }).join("");
 if(sumNet!==totals.netMinor||sumTax!==totals.taxMinor||sumBefore!==totals.netBeforeMinor||sumDiscount!==totals.discountNetMinor)throw Error("Satır ve belge toplamları eşleşmiyor.");
 let internetHeader="",internetNote="",internetReferences="";
 if(profile==="EARSIVFATURA"){
   const internet=input.internet;
   if(!internet||!sendInputSchema.shape.internet.safeParse(internet).success||internet.paymentDate>date||internet.shippingDate>date||internet.paymentDate<orderDate||internet.shippingDate<orderDate)throw Error("e-Arşiv internet satışı için gerçek ödeme tarihi, gönderim tarihi ve taşıyıcı bilgisi gerekir.");
   const payment=input.paymentMethod==="bank_transfer"?"EFT/HAVALE":input.paymentMethod==="card"||input.paymentMethod==="credit_card"?"KREDIKARTI/BANKAKARTI":"";
   if(!payment)throw Error("İnternet satış ödeme türü doğrulanamadı.");
   const web="https://b2b.ecalisgan.com";
   internetNote=tag("Note","Bu satış internet üzerinden yapılmıştır.")+tag("Note","Web: "+web+" | Ödeme: "+payment+" / "+internet.paymentDate+" | Gönderim: "+internet.shippingDate+" | Taşıyıcı: "+internet.carrierName+" / "+internet.carrierTaxId);
   internetReferences=agg("AdditionalDocumentReference",tag("ID","ELEKTRONIK")+tag("IssueDate",date)+tag("DocumentTypeCode","SendingType")+tag("DocumentType","ELEKTRONIK"));
   // The WSDL leaves INTERNETSALESDETAILS unqualified but qualifies its descendants.
   internetHeader='<INTERNETSALESDETAILS xmlns:edm="http://tempuri.org/">'+
     '<edm:webAdresi>'+esc(web)+'</edm:webAdresi><edm:odemeSekli>'+payment+'</edm:odemeSekli>'+
     '<edm:odemeTarihi>'+internet.paymentDate+'</edm:odemeTarihi>'+
     '<edm:gonderiBilgileri><edm:gonderimTarihi>'+internet.shippingDate+'</edm:gonderimTarihi>'+
     '<edm:gonderiTasiyan><edm:tuzelKisi><edm:vkn>'+internet.carrierTaxId+'</edm:vkn>'+
     '<edm:unvan>'+esc(internet.carrierName)+'</edm:unvan></edm:tuzelKisi></edm:gonderiTasiyan>'+
     '</edm:gonderiBilgileri></INTERNETSALESDETAILS>';
 }
 // GİB UBL-TR schematron (SignatureCheck): cac:Signature/cbc:ID schemeID must be VKN_TCKN.
 const signature=agg("Signature",'<cbc:ID schemeID="VKN_TCKN">'+issuer.party.taxId+"</cbc:ID>"+agg("SignatoryParty",identification(issuer.party)+agg("PartyName",tag("Name",issuer.party.name))+address(issuer.party))+agg("DigitalSignatureAttachment",agg("ExternalReference",tag("URI","#Signature_"+uuid))));
 // EDM performs signing and assigns the actual serial; no fake signature or official number is produced locally.
 // EDM support (21.12.2026, 11047): the root must declare these namespaces and
 // carry an empty ext:UBLExtensions block before UBLVersionID; EDM signs into it.
 const root='<Invoice xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2" xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2" xmlns:xades="http://uri.etsi.org/01903/v1.3.2#" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:ext="urn:oasis:names:specification:ubl:schema:xsd:CommonExtensionComponents-2" xmlns:ds="http://www.w3.org/2000/09/xmldsig#" xsi:schemaLocation="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2 UBL-Invoice-2.1.xsd" xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2">';
 const extensions='<ext:UBLExtensions><ext:UBLExtension><ext:ExtensionContent/></ext:UBLExtension></ext:UBLExtensions>';
 const xml='<?xml version="1.0" encoding="UTF-8"?>'+root+extensions+tag("UBLVersionID","2.1")+tag("CustomizationID","TR1.2")+tag("ProfileID",profile)+tag("ID","ABC2009123456789")+tag("CopyIndicator","false")+tag("UUID",uuid)+tag("IssueDate",date)+tag("IssueTime",time)+tag("InvoiceTypeCode","SATIS")+tag("Note","B2B sipariş: "+orderNumber)+internetNote+(input.shippingNote?tag("Note",input.shippingNote):"")+tag("DocumentCurrencyCode","TRY")+tag("LineCountNumeric",String(totals.lines.length))+agg("OrderReference",tag("ID",orderNumber)+tag("IssueDate",orderDate))+internetReferences+signature+agg("AccountingSupplierParty",party(issuer.party))+agg("AccountingCustomerParty",party(recipient))+agg("TaxTotal",amount("TaxAmount",totals.taxMinor)+[...taxGroups].sort(([a],[b])=>a-b).map(([v,g])=>taxSubtotal(g.net,g.tax,v)).join(""))+agg("LegalMonetaryTotal",amount("LineExtensionAmount",totals.netBeforeMinor)+amount("TaxExclusiveAmount",totals.netMinor)+amount("TaxInclusiveAmount",totals.totalMinor)+amount("AllowanceTotalAmount",totals.discountNetMinor)+amount("PayableAmount",totals.totalMinor))+lineXml+"</Invoice>";
 return {xml,internetHeader,recipient,issuer,profile,uuid};
}
