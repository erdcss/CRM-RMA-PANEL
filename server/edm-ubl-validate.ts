import {createRequire} from "node:module";
import {resolve} from "node:path";
import {validCarrierVkn} from "../shared/edm-carrier-vkn";

// Local, read-only UBL-TR checks run before any EDM call. They cover the
// GİB UBL-TR schematron rules and arithmetic this generator relies on; they do
// not replace EDM's own validation. No network, no XSLT, no DTD or entities.
export type UblIssue={level:"error"|"warning";code:string;message:string;path:string};
type Node={name:string;ns:string;attrs:Record<string,string>;children:Node[];text:string};
const UBL={inv:"urn:oasis:names:specification:ubl:schema:xsd:Invoice-2",cbc:"urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2",cac:"urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2"};
type Sax={onopentag?:(t:{local:string;uri:string;attributes:Record<string,{local:string;value:string;prefix:string}>})=>void;onclosetag?:()=>void;ontext?:(v:string)=>void;oncdata?:(v:string)=>void;onerror?:(e:Error)=>void;ondoctype?:()=>void;write:(x:string)=>Sax;close:()=>Sax};
export function parseUblTree(xml:string):Node{
  if(xml.length>8_000_000)throw Error("XML_SIZE");
  if(/<!DOCTYPE|<!ENTITY/i.test(xml))throw Error("XML_DTD");
  const req=createRequire(import.meta.url.startsWith("data:")?resolve(process.cwd(),"package.json"):import.meta.url);
  const {parser}=req("sax") as {parser:(strict:boolean,o:Record<string,boolean>)=>Sax};
  const p=parser(true,{xmlns:true,strictEntities:true,trim:false,normalize:false});
  const root:Node={name:"",ns:"",attrs:{},children:[],text:""};
  const stack=[root];let count=0;
  p.onopentag=t=>{
    if(++count>50000||stack.length>60)throw Error("XML_LIMIT");
    const attrs:Record<string,string>={};
    for(const a of Object.values(t.attributes))if(a.prefix!=="xmlns"&&!(a.prefix===""&&a.local==="xmlns"))attrs[a.local]=a.value;
    const n:Node={name:t.local,ns:t.uri,attrs,children:[],text:""};
    stack[stack.length-1].children.push(n);stack.push(n);
  };
  p.onclosetag=()=>{stack.pop();};
  p.ontext=p.oncdata=v=>{stack[stack.length-1].text+=v;};
  p.ondoctype=()=>{throw Error("XML_DTD");};
  p.onerror=e=>{throw Error("XML_INVALID: "+String(e.message).split("\n")[0].slice(0,120));};
  p.write(xml.replace(/^\uFEFF/,"")).close();
  if(stack.length!==1||root.children.length!==1)throw Error("XML_INVALID");
  return root.children[0];
}
const kids=(n:Node|undefined,name:string,ns=UBL.cac)=>(n?.children||[]).filter(c=>c.name===name&&c.ns===ns);
const kid=(n:Node|undefined,name:string,ns=UBL.cac)=>kids(n,name,ns)[0];
const cbc=(n:Node|undefined,name:string)=>kid(n,name,UBL.cbc);
const txt=(n:Node|undefined)=>(n?.text||"").trim();
const minor=(n:Node|undefined)=>{const s=txt(n);if(!/^-?\d{1,15}(?:\.\d{1,2})?$/.test(s))return NaN;const neg=s.startsWith("-"),[w,f=""]=s.replace("-","").split(".");return (neg?-1:1)*(Number(w)*100+Number(f.padEnd(2,"0")));};
// UBL 2.1 / UBL-TR 1.2 element sequences for the aggregates this generator writes.
const ORDER:Record<string,string[]>={
  Invoice:["UBLExtensions","UBLVersionID","CustomizationID","ProfileID","ID","CopyIndicator","UUID","IssueDate","IssueTime","InvoiceTypeCode","Note","TaxPointDate","DocumentCurrencyCode","TaxCurrencyCode","PricingCurrencyCode","PaymentCurrencyCode","PaymentAlternativeCurrencyCode","AccountingCostCode","AccountingCost","LineCountNumeric","BuyerReference","InvoicePeriod","OrderReference","BillingReference","DespatchDocumentReference","ReceiptDocumentReference","OriginatorDocumentReference","ContractDocumentReference","AdditionalDocumentReference","ProjectReference","Signature","AccountingSupplierParty","AccountingCustomerParty","BuyerCustomerParty","SellerSupplierParty","TaxRepresentativeParty","Delivery","PaymentMeans","PaymentTerms","PrepaidPayment","AllowanceCharge","TaxExchangeRate","PricingExchangeRate","PaymentExchangeRate","PaymentAlternativeExchangeRate","TaxTotal","WithholdingTaxTotal","LegalMonetaryTotal","InvoiceLine"],
  Party:["WebsiteURI","EndpointID","IndustryClassificationCode","PartyIdentification","PartyName","PostalAddress","PhysicalLocation","PartyTaxScheme","PartyLegalEntity","Contact","Person","AgentParty"],
  PostalAddress:["ID","Postbox","Room","StreetName","BlockName","BuildingName","BuildingNumber","CitySubdivisionName","CityName","PostalZone","Region","District","Country"],
  InvoiceLine:["ID","Note","InvoicedQuantity","LineExtensionAmount","OrderLineReference","DespatchLineReference","ReceiptLineReference","Delivery","AllowanceCharge","TaxTotal","WithholdingTaxTotal","Item","Price","SubInvoiceLine"],
  TaxTotal:["TaxAmount","TaxSubtotal"],
  TaxSubtotal:["TaxableAmount","TaxAmount","CalculationSequenceNumeric","TransactionCurrencyTaxAmount","Percent","BaseUnitMeasure","PerUnitAmount","TaxCategory"],
  TaxCategory:["Name","TaxExemptionReasonCode","TaxExemptionReason","TaxScheme"],
  TaxScheme:["ID","Name","TaxTypeCode"],
  LegalMonetaryTotal:["LineExtensionAmount","TaxExclusiveAmount","TaxInclusiveAmount","AllowanceTotalAmount","ChargeTotalAmount","PayableRoundingAmount","PayableAmount"],
  AllowanceCharge:["ChargeIndicator","AllowanceChargeReason","MultiplierFactorNumeric","SequenceNumeric","Amount","BaseAmount","PerUnitAmount"],
  Signature:["ID","SignatoryParty","DigitalSignatureAttachment"],
  AdditionalDocumentReference:["ID","IssueDate","DocumentTypeCode","DocumentType","Attachment","ValidityPeriod","IssuerParty"],
  OrderReference:["ID","SalesOrderID","IssueDate","DocumentReference"],
};
// GİB code lists (UBL-TR 1.2.1 Kod Listeleri) limited to what the B2B flow can emit.
const UNIT_CODES=new Set(["C62","BX","PA","KGM","GRM","LTR","MTR","MTK","SET","PR","NIU","CT"]);
const TAX_TYPES=new Set(["0015"]);
const PAYMENT_METHODS=new Set(["KREDIKARTI/BANKAKARTI","EFT/HAVALE","KAPIDAODEME","ODEMEARACISI","DIGER"]);
export function validateB2BInvoiceXml(xml:string,expected:{uuid:string;profile:string;senderTaxId:string;receiverTaxId:string;totalMinor?:number;issueDate?:string},internetHeader=""):UblIssue[]{
  const issues:UblIssue[]=[];
  const err=(code:string,message:string,path:string)=>issues.push({level:"error",code,message,path});
  const warn=(code:string,message:string,path:string)=>issues.push({level:"warning",code,message,path});
  let root:Node;
  try{root=parseUblTree(xml);}catch(e){err("XML_PARSE","XML okunamadı: "+String((e as Error).message).slice(0,140),"/");return issues;}
  if(root.name!=="Invoice"||root.ns!==UBL.inv){err("ROOT","Kök eleman UBL Invoice-2 ad alanında Invoice olmalıdır.","/");return issues;}
  const checkOrder=(n:Node,kind:string,path:string)=>{
    const order=ORDER[kind];if(!order)return;
    let last=-1;
    for(const c of n.children){
      const i=order.indexOf(c.name);
      if(i<0){err("SCHEMA_UNKNOWN",`${path} altında beklenmeyen eleman: ${c.name}.`,path+"/"+c.name);continue;}
      if(i<last)err("SCHEMA_ORDER",`${path} altında eleman sırası UBL-TR şemasına uymuyor: ${c.name}.`,path+"/"+c.name);
      last=Math.max(last,i);
    }
  };
  checkOrder(root,"Invoice","Invoice");
  // EDM support (11047): ext:UBLExtensions/UBLExtension/ExtensionContent must be the first child.
  const EXT="urn:oasis:names:specification:ubl:schema:xsd:CommonExtensionComponents-2";
  const first=root.children[0];
  const extContent=first&&first.name==="UBLExtensions"&&first.ns===EXT?first.children.find(c=>c.name==="UBLExtension"&&c.ns===EXT)?.children.find(c=>c.name==="ExtensionContent"&&c.ns===EXT):undefined;
  if(!extContent)err("UBL_EXTENSIONS","Invoice'un ilk elemanı ext:UBLExtensions > ext:UBLExtension > ext:ExtensionContent olmalıdır (EDM imza alanı).","Invoice/UBLExtensions");
  const rootDecl=xml.match(/<(?:[\w.-]+:)?Invoice\b[^>]*>/)?.[0]||"";
  for(const [prefix,uri] of [["cbc",UBL.cbc],["cac",UBL.cac],["ext",EXT],["ds","http://www.w3.org/2000/09/xmldsig#"],["xades","http://uri.etsi.org/01903/v1.3.2#"],["xsi","http://www.w3.org/2001/XMLSchema-instance"]] as const)
    if(!rootDecl.includes('xmlns:'+prefix+'="'+uri+'"'))err("ROOT_NAMESPACE",`Invoice kök elemanında xmlns:${prefix} tanımı eksik.`,"Invoice/@xmlns:"+prefix);
  if(!/xsi:schemaLocation="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2 UBL-Invoice-2\.1\.xsd"/.test(rootDecl))err("ROOT_SCHEMA_LOCATION","Invoice kök elemanında xsi:schemaLocation tanımı eksik.","Invoice/@xsi:schemaLocation");
  const one=(name:string,ns=UBL.cbc)=>{const a=kids(root,name,ns);if(a.length!==1)err("SCHEMA_CARDINALITY",`Invoice/${name} tam olarak bir kez bulunmalıdır.`,"Invoice/"+name);return a[0];};
  if(txt(one("UBLVersionID"))!=="2.1")err("UBL_VERSION","UBLVersionID 2.1 olmalıdır.","Invoice/UBLVersionID");
  if(txt(one("CustomizationID"))!=="TR1.2")err("CUSTOMIZATION","CustomizationID TR1.2 olmalıdır.","Invoice/CustomizationID");
  const profile=txt(one("ProfileID"));
  if(!["TEMELFATURA","TICARIFATURA","EARSIVFATURA"].includes(profile)||profile!==expected.profile)err("PROFILE","ProfileID seçilen senaryo ile eşleşmiyor.","Invoice/ProfileID");
  const id=txt(one("ID"));
  if(!/^[A-Z0-9]{3}20\d{2}\d{9}$/.test(id))err("INVOICE_ID","Fatura numarası GİB biçiminde (ABC2009123456789) olmalıdır.","Invoice/ID");
  if(txt(one("CopyIndicator"))!=="false")err("COPY","CopyIndicator false olmalıdır.","Invoice/CopyIndicator");
  const uuid=txt(one("UUID"));
  if(!/^[a-fA-F0-9]{8}-[a-fA-F0-9]{4}-[a-fA-F0-9]{4}-[a-fA-F0-9]{4}-[a-fA-F0-9]{12}$/.test(uuid)||uuid.toLowerCase()!==expected.uuid.toLowerCase())err("UUID","UUID (ETTN) geçersiz veya kayıtlı ETTN ile eşleşmiyor.","Invoice/UUID");
  const issueDate=txt(one("IssueDate"));
  const today=new Date().toLocaleDateString("sv-SE",{timeZone:"Europe/Istanbul"});
  if(!/^\d{4}-\d{2}-\d{2}$/.test(issueDate)||issueDate>today)err("ISSUE_DATE","Fatura tarihi geçersiz veya ileri tarihli.","Invoice/IssueDate");
  if(!/^\d{2}:\d{2}:\d{2}$/.test(txt(cbc(root,"IssueTime"))))err("ISSUE_TIME","Fatura saati SS:DD:ss biçiminde olmalıdır.","Invoice/IssueTime");
  if(txt(one("InvoiceTypeCode"))!=="SATIS")err("TYPE","InvoiceTypeCode SATIS olmalıdır.","Invoice/InvoiceTypeCode");
  if(txt(one("DocumentCurrencyCode"))!=="TRY")err("CURRENCY","Belge para birimi TRY olmalıdır.","Invoice/DocumentCurrencyCode");
  const lines=kids(root,"InvoiceLine");
  if(txt(cbc(root,"LineCountNumeric"))!==String(lines.length))err("LINE_COUNT","LineCountNumeric satır sayısıyla eşleşmiyor.","Invoice/LineCountNumeric");
  // Signature (GİB SignatureCheck).
  const sigs=kids(root,"Signature");
  if(sigs.length!==1)err("SIGNATURE","cac:Signature elemanı tam olarak bir kez bulunmalıdır.","Invoice/Signature");
  for(const s of sigs){
    checkOrder(s,"Signature","Signature");
    const sid=cbc(s,"ID");
    if(sid?.attrs.schemeID!=="VKN_TCKN")err("SIGNATURE_SCHEME","cac:Signature içindeki cbc:ID elemanının schemeID değeri 'VKN_TCKN' olmalıdır (GİB şematron kuralı).","Invoice/Signature/ID/@schemeID");
    if(!/^\d{10,11}$/.test(txt(sid))||txt(sid)!==expected.senderTaxId)err("SIGNATURE_ID","İmza kimliği satıcı VKN/TCKN ile aynı olmalıdır.","Invoice/Signature/ID");
    if(!kid(s,"SignatoryParty")||!kid(s,"DigitalSignatureAttachment"))err("SIGNATURE_PARTS","İmza bilgisinde SignatoryParty ve DigitalSignatureAttachment bulunmalıdır.","Invoice/Signature");
  }
  const party=(wrapper:string,taxId:string)=>{
    const path="Invoice/"+wrapper+"/Party";
    const w=kids(root,wrapper);
    if(w.length!==1){err("PARTY",wrapper+" tam olarak bir kez bulunmalıdır.",path);return;}
    const p=kid(w[0],"Party");
    if(!p){err("PARTY",path+" bulunamadı.",path);return;}
    checkOrder(p,"Party",path);
    const ids=kids(p,"PartyIdentification").map(x=>cbc(x,"ID")).filter((x):x is Node=>!!x);
    for(const i of ids)if(!["TCKN","VKN","HIZMETNO","MUSTERINO","TESISATNO","TELEFONNO","DISTRIBUTORNO","TICARETSICILNO","TAPDKNO","BAYINO","ABONENO","SAYACNO","MERSISNO","ARACIKURUMVKN","ARACIKURUMETIKET","EPDKNO","SUBENO","PASAPORTNO"].includes(i.attrs.schemeID||""))err("PARTY_SCHEME",`Geçersiz kimlik schemeID değeri: ${i.attrs.schemeID||"(boş)"}.`,path+"/PartyIdentification/ID");
    const tax=ids.filter(i=>i.attrs.schemeID==="VKN"||i.attrs.schemeID==="TCKN");
    if(tax.length!==1){err("PARTY_TAX_ID","Tarafta VKN veya TCKN türünde tam olarak bir kimlik bulunmalıdır.",path);return;}
    const scheme=tax[0].attrs.schemeID,value=txt(tax[0]);
    if(scheme==="VKN"&&!/^\d{10}$/.test(value)||scheme==="TCKN"&&!/^\d{11}$/.test(value))err("PARTY_TAX_LENGTH","VKN 10, TCKN 11 haneli olmalıdır.",path+"/PartyIdentification/ID");
    if(value!==taxId)err("PARTY_TAX_MATCH","Taraf VKN/TCKN değeri zarf bilgisiyle (SENDER/RECEIVER) eşleşmiyor.",path+"/PartyIdentification/ID");
    if(scheme==="VKN"&&!txt(cbc(kid(p,"PartyName"),"Name")))err("PARTY_NAME","VKN kullanan tarafta PartyName/Name dolu olmalıdır.",path+"/PartyName");
    if(scheme==="TCKN"){const person=kid(p,"Person");if(!txt(cbc(person,"FirstName"))||!txt(cbc(person,"FamilyName")))err("PARTY_PERSON","TCKN kullanan tarafta Person/FirstName ve FamilyName dolu olmalıdır.",path+"/Person");}
    const addr=kid(p,"PostalAddress");
    if(!addr)err("ADDRESS","PostalAddress zorunludur.",path+"/PostalAddress");
    else{
      checkOrder(addr,"PostalAddress",path+"/PostalAddress");
      if(!txt(cbc(addr,"CitySubdivisionName"))||!txt(cbc(addr,"CityName"))||!txt(cbc(kid(addr,"Country"),"Name")))err("ADDRESS_FIELDS","Adreste ilçe (CitySubdivisionName), il (CityName) ve ülke adı dolu olmalıdır.",path+"/PostalAddress");
    }
    if(!txt(cbc(kid(kid(p,"PartyTaxScheme"),"TaxScheme"),"Name")))warn("TAX_OFFICE","Vergi dairesi adı boş.",path+"/PartyTaxScheme");
  };
  party("AccountingSupplierParty",expected.senderTaxId);
  party("AccountingCustomerParty",expected.receiverTaxId);
  // Taxes.
  const taxTotals=kids(root,"TaxTotal");
  if(taxTotals.length!==1)err("TAX_TOTAL","Belge düzeyinde tek TaxTotal bulunmalıdır.","Invoice/TaxTotal");
  const checkTaxTotal=(t:Node,path:string)=>{
    checkOrder(t,"TaxTotal",path);
    const subs=kids(t,"TaxSubtotal");
    if(!subs.length)err("TAX_SUBTOTAL","TaxSubtotal bulunmalıdır.",path);
    let sum=0;
    for(const s of subs){
      checkOrder(s,"TaxSubtotal",path+"/TaxSubtotal");
      const cat=kid(s,"TaxCategory"),scheme=kid(cat,"TaxScheme");
      if(cat)checkOrder(cat,"TaxCategory",path+"/TaxSubtotal/TaxCategory");
      if(scheme)checkOrder(scheme,"TaxScheme",path+"/TaxSubtotal/TaxCategory/TaxScheme");
      const code=txt(cbc(scheme,"TaxTypeCode"));
      if(!TAX_TYPES.has(code))err("TAX_TYPE","Vergi türü kodu 0015 (KDV) olmalıdır.",path+"/TaxSubtotal/TaxCategory/TaxScheme/TaxTypeCode");
      const taxable=minor(cbc(s,"TaxableAmount")),amount=minor(cbc(s,"TaxAmount")),pct=Number(txt(cbc(s,"Percent")));
      if(!Number.isFinite(taxable)||!Number.isFinite(amount)||!Number.isFinite(pct))err("TAX_AMOUNT","Vergi matrahı, tutarı veya oranı okunamadı.",path+"/TaxSubtotal");
      else{
        if(amount===0&&code==="0015"&&!txt(cbc(cat,"TaxExemptionReason")))err("TAX_EXEMPTION","KDV tutarı 0 ise TaxExemptionReason zorunludur.",path+"/TaxSubtotal/TaxCategory");
        if(Math.abs(Math.round(taxable*pct/100)-amount)>Math.max(1,lines.length))err("TAX_CALC",`KDV tutarı matrah × %${pct} ile tutarlı değil.`,path+"/TaxSubtotal");
        sum+=amount;
      }
    }
    const total=minor(cbc(t,"TaxAmount"));
    if(!Number.isFinite(total)||total!==sum)err("TAX_SUM","TaxTotal/TaxAmount alt toplamların toplamına eşit olmalıdır.",path+"/TaxAmount");
    return total;
  };
  const docTax=taxTotals[0]?checkTaxTotal(taxTotals[0],"Invoice/TaxTotal"):NaN;
  // Lines.
  let sumLine=0,sumGross=0,sumAllowance=0,sumLineTax=0;
  lines.forEach((l,i)=>{
    const path=`Invoice/InvoiceLine[${i+1}]`;
    checkOrder(l,"InvoiceLine",path);
    if(txt(cbc(l,"ID"))!==String(i+1))warn("LINE_ID","Satır numaraları 1'den başlayarak sıralı olmalıdır.",path+"/ID");
    const q=cbc(l,"InvoicedQuantity"),qty=Number(txt(q));
    if(!UNIT_CODES.has(q?.attrs.unitCode||""))err("UNIT_CODE",`Birim kodu GİB listesinde değil: ${q?.attrs.unitCode||"(boş)"}.`,path+"/InvoicedQuantity/@unitCode");
    if(!(qty>0))err("QUANTITY","Miktar sıfırdan büyük olmalıdır.",path+"/InvoicedQuantity");
    const price=Number(txt(cbc(kid(l,"Price"),"PriceAmount")));
    const ext=minor(cbc(l,"LineExtensionAmount"));
    const allowances=kids(l,"AllowanceCharge").reduce((s,a)=>{checkOrder(a,"AllowanceCharge",path+"/AllowanceCharge");return s+(txt(cbc(a,"ChargeIndicator"))==="false"?minor(cbc(a,"Amount")):-minor(cbc(a,"Amount")));},0);
    const gross=Math.round(qty*price*100);
    if(!Number.isFinite(ext)||!Number.isFinite(price)||gross-allowances!==ext)err("LINE_AMOUNT","Satır tutarı miktar × birim fiyat − iskonto ile eşleşmiyor.",path+"/LineExtensionAmount");
    for(const a of kids(l,"AllowanceCharge")){const base=minor(cbc(a,"BaseAmount"));if(Number.isFinite(base)&&base!==gross)warn("ALLOWANCE_BASE","İskonto matrahı satır brüt tutarıyla eşleşmiyor.",path+"/AllowanceCharge/BaseAmount");}
    const lt=kids(l,"TaxTotal");
    if(lt.length!==1)err("LINE_TAX","Her satırda tek TaxTotal bulunmalıdır.",path+"/TaxTotal");
    else{const t=checkTaxTotal(lt[0],path+"/TaxTotal");sumLineTax+=t;const taxable=minor(cbc(kid(lt[0],"TaxSubtotal"),"TaxableAmount"));if(taxable!==ext)err("LINE_TAXABLE","Satır KDV matrahı satır tutarına eşit olmalıdır.",path+"/TaxTotal/TaxSubtotal/TaxableAmount");}
    if(!txt(cbc(kid(l,"Item"),"Name")))err("ITEM_NAME","Mal/hizmet adı boş olamaz.",path+"/Item/Name");
    sumLine+=ext;sumGross+=gross;sumAllowance+=allowances;
  });
  if(!lines.length)err("LINES","En az bir fatura satırı bulunmalıdır.","Invoice/InvoiceLine");
  if(Number.isFinite(docTax)&&sumLineTax!==docTax)err("TAX_LINES","Belge KDV toplamı satır KDV toplamlarına eşit olmalıdır.","Invoice/TaxTotal/TaxAmount");
  const m=kids(root,"LegalMonetaryTotal");
  if(m.length!==1)err("MONETARY","LegalMonetaryTotal tam olarak bir kez bulunmalıdır.","Invoice/LegalMonetaryTotal");
  else{
    checkOrder(m[0],"LegalMonetaryTotal","Invoice/LegalMonetaryTotal");
    const v=(n:string)=>minor(cbc(m[0],n));
    const lineExt=v("LineExtensionAmount"),excl=v("TaxExclusiveAmount"),incl=v("TaxInclusiveAmount"),allow=cbc(m[0],"AllowanceTotalAmount")?v("AllowanceTotalAmount"):0,payable=v("PayableAmount");
    if([lineExt,excl,incl,allow,payable].some(x=>!Number.isFinite(x)))err("MONETARY_FORMAT","Toplam tutarlar iki ondalıklı sayı olmalıdır.","Invoice/LegalMonetaryTotal");
    else{
      if(lineExt!==sumGross)err("MONETARY_LINE_EXT","Mal/hizmet toplamı (LineExtensionAmount) satırların miktar × birim fiyat toplamına eşit olmalıdır.","Invoice/LegalMonetaryTotal/LineExtensionAmount");
      if(allow!==sumAllowance)err("MONETARY_ALLOWANCE","Toplam iskonto satır iskontolarının toplamına eşit olmalıdır.","Invoice/LegalMonetaryTotal/AllowanceTotalAmount");
      if(excl!==lineExt-allow||excl!==sumLine)err("MONETARY_EXCLUSIVE","Vergi hariç tutar, mal/hizmet toplamı − iskonto ve satır tutarları toplamı ile eşleşmiyor.","Invoice/LegalMonetaryTotal/TaxExclusiveAmount");
      if(Number.isFinite(docTax)&&incl!==excl+docTax)err("MONETARY_INCLUSIVE","Vergi dahil tutar, vergi hariç tutar + KDV olmalıdır.","Invoice/LegalMonetaryTotal/TaxInclusiveAmount");
      if(payable!==incl)err("MONETARY_PAYABLE","Ödenecek tutar vergi dahil tutara eşit olmalıdır.","Invoice/LegalMonetaryTotal/PayableAmount");
      if(expected.totalMinor!==undefined&&payable!==expected.totalMinor)err("MONETARY_ORDER","Ödenecek tutar sipariş tahsilat tutarıyla eşleşmiyor.","Invoice/LegalMonetaryTotal/PayableAmount");
    }
    for(const a of root.children.flatMap(function walk(n:Node):Node[]{return [n,...n.children.flatMap(walk)];}))if(a.attrs.currencyID!==undefined&&a.attrs.currencyID!=="TRY")err("AMOUNT_CURRENCY","Tüm tutarlarda currencyID TRY olmalıdır.","Invoice//"+a.name);
  }
  for(const n of kids(root,"AdditionalDocumentReference"))checkOrder(n,"AdditionalDocumentReference","Invoice/AdditionalDocumentReference");
  for(const n of kids(root,"OrderReference"))checkOrder(n,"OrderReference","Invoice/OrderReference");
  if(profile==="EARSIVFATURA"){
    const sending=kids(root,"AdditionalDocumentReference").filter(r=>txt(cbc(r,"DocumentTypeCode"))==="SendingType");
    if(sending.length!==1||!["ELEKTRONIK","KAGIT"].includes(txt(cbc(sending[0],"DocumentType"))))err("EARCHIVE_SENDING","e-Arşiv faturada tek SendingType (ELEKTRONIK/KAGIT) belge referansı bulunmalıdır.","Invoice/AdditionalDocumentReference");
    issues.push(...validateInternetSalesHeader(internetHeader,issueDate));
  }else if(internetHeader)err("INTERNET_HEADER","İnternet satış bilgisi yalnız e-Arşiv faturada gönderilir.","HEADER/INTERNETSALESDETAILS");
  return issues;
}
// INTERNETSALESDETAILS is part of the SOAP HEADER, not the UBL. Same parser rules.
export function validateInternetSalesHeader(header:string,issueDate:string):UblIssue[]{
  const issues:UblIssue[]=[];
  const err=(code:string,message:string,path:string)=>issues.push({level:"error",code,message,path});
  const base="HEADER/INTERNETSALESDETAILS";
  if(!header){err("INTERNET_MISSING","e-Arşiv internet satışında INTERNETSALESDETAILS zorunludur.",base);return issues;}
  let n:Node;
  try{n=parseUblTree(header);}catch{err("INTERNET_PARSE","İnternet satış bilgisi XML olarak okunamadı.",base);return issues;}
  const T="http://tempuri.org/";
  const c=(p:Node|undefined,name:string)=>(p?.children||[]).filter(x=>x.name===name&&x.ns===T);
  if(n.name!=="INTERNETSALESDETAILS"||n.ns!==""){err("INTERNET_ROOT","INTERNETSALESDETAILS ad alanı boş olmalıdır.",base);return issues;}
  const order=["webAdresi","odemeSekli","odemeTarihi","gonderiBilgileri"];
  let last=-1;for(const x of n.children){const i=order.indexOf(x.name);if(i<0||x.ns!==T)err("INTERNET_ELEMENT",`Beklenmeyen veya ad alanı hatalı eleman: ${x.name}.`,base+"/"+x.name);else{if(i<last)err("INTERNET_ORDER","İnternet satış elemanlarının sırası WSDL ile uyumsuz.",base+"/"+x.name);last=i;}}
  const one=(p:Node|undefined,name:string,path:string)=>{const a=c(p,name);if(a.length!==1)err("INTERNET_FIELD",`${name} tam olarak bir kez bulunmalıdır.`,path+"/"+name);return a[0];};
  const web=txt(one(n,"webAdresi",base));
  if(!/^https?:\/\/[a-z0-9.-]+\.[a-z]{2,}(?:\/\S*)?$/i.test(web))err("INTERNET_WEB","webAdresi geçerli bir site adresi olmalıdır.",base+"/webAdresi");
  if(!PAYMENT_METHODS.has(txt(one(n,"odemeSekli",base))))err("INTERNET_PAYMENT","odemeSekli GİB listesindeki değerlerden biri olmalıdır.",base+"/odemeSekli");
  const date=(v:string)=>/^\d{4}-\d{2}-\d{2}$/.test(v)&&new Date(v+"T00:00:00Z").toISOString().slice(0,10)===v;
  const pay=txt(one(n,"odemeTarihi",base));
  if(!date(pay)||pay>issueDate)err("INTERNET_PAYMENT_DATE","odemeTarihi YYYY-AA-GG biçiminde ve fatura tarihinden sonra olmamalıdır.",base+"/odemeTarihi");
  const g=one(n,"gonderiBilgileri",base),gp=base+"/gonderiBilgileri";
  const ship=txt(one(g,"gonderimTarihi",gp));
  if(!date(ship)||ship>issueDate)err("INTERNET_SHIP_DATE","gonderimTarihi YYYY-AA-GG biçiminde ve fatura tarihinden sonra olmamalıdır.",gp+"/gonderimTarihi");
  const t=one(g,"gonderiTasiyan",gp),tk=one(t,"tuzelKisi",gp+"/gonderiTasiyan");
  const vkn=txt(one(tk,"vkn",gp+"/gonderiTasiyan/tuzelKisi")),unvan=txt(one(tk,"unvan",gp+"/gonderiTasiyan/tuzelKisi"));
  if(!validCarrierVkn(vkn))err("INTERNET_CARRIER_VKN","Taşıyıcı VKN 10 haneli ve kontrol hanesi geçerli olmalıdır.",gp+"/gonderiTasiyan/tuzelKisi/vkn");
  if(!unvan||unvan.length>200)err("INTERNET_CARRIER_NAME","Taşıyıcı unvanı boş olamaz.",gp+"/gonderiTasiyan/tuzelKisi/unvan");
  return issues;
}
