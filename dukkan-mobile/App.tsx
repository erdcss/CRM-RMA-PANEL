import React,{useCallback,useEffect,useState} from "react";
import * as SecureStore from "expo-secure-store";
import {pickAiDocument} from "./ai-document";
import {Image} from "react-native";
import {productImageSource} from "./product-images";
import {ProductThumbnail} from "./product-thumbnail";
import {CariMovements} from "./cari-movements";
import {login,availableStores,setStoreSession,clearStoreSession,list,summary,report,settings,add,setStatus,getSaleDocument,getEditableInvoice,importAiProducts,type AiDocumentSection,type StoreInfo} from "./remote-db";
import {shareSalesInvoicePdf} from "./invoice-pdf";
import {DUKKAN_THEME} from "./design-system";
import {DukkanMobileHeader,DukkanDrawerNavigation,DukkanBottomNavigation,DukkanDashboardOverview,invoiceSections,type InvoiceFilter,type DukkanTab} from "./dukkan-home";
import {ActivityIndicator,Alert,Modal,Keyboard,InputAccessoryView,KeyboardAvoidingView,Platform,Pressable,SafeAreaView,ScrollView,StatusBar,StyleSheet,Text,TextInput,View} from "react-native";
import {StatusBar as ExpoStatusBar} from "expo-status-bar";
import {today,type Collection,type Form,type Line,type RecordRow} from "./local-db";


type Tab=DukkanTab;
type SelectedParty={id:number|string;name:string;balance:number;source_cari_no:string|null;code:string|null};
type Field={key:string;label:string;kind?:"text"|"number"|"choice"|"party"|"product"|"bank";options?:string[];required?:boolean};
const TABS:{key:Tab;title:string}[]=[
 {key:"dashboard",title:"Genel Bakış"},{key:"invoices",title:"Faturalar / İadeler"},{key:"products",title:"Ürün ve Stok"},
 {key:"movements",title:"Stok Hareketleri"},{key:"parties",title:"Cari Hesaplar"},{key:"ledger",title:"Cari Hareketler"},
 {key:"orders",title:"Siparişler"},{key:"banks",title:"Bankalar"},{key:"cash_movements",title:"Kasa"},
 {key:"payments",title:"Tahsilat / Ödeme"},{key:"instruments",title:"Çek / Senet"},{key:"report",title:"Raporlar"},{key:"settings",title:"Ayarlar / Yedek"}
];
const LABEL:Record<string,string>={sale:"Satış",purchase:"Alış",sale_return:"Satış İadesi",purchase_return:"Alış İadesi",customer:"Müşteri",supplier:"Tedarikçi",both:"Her İkisi",collection:"Tahsilat",payment:"Ödeme",cash:"Kasa",bank:"Banka",cheque:"Çek",note:"Senet",received:"Alınan",issued:"Verilen",pending:"Bekliyor",collected:"Tahsil edildi",bounced:"Karşılıksız",cancelled:"İptal",completed:"Tamamlandı",open:"Açık",increase:"Stok Girişi",decrease:"Stok Çıkışı",in:"Giriş",out:"Çıkış"};
const money=(c:unknown)=> (Number(c||0)/100).toLocaleString("tr-TR",{style:"currency",currency:"TRY"});
const qty=(v:unknown)=> (Number(v||0)/1000).toLocaleString("tr-TR",{maximumFractionDigits:3});
const val=(v:unknown)=>v===null||v===undefined||v===""?"—":String(LABEL[String(v)]||v);
const f={white:"#ffffff",bg:"#f1f5fb",ink:"#112444",muted:"#7688a3",amber:"#67d5f5",border:"#e0e9f5",green:"#128a71",blue:"#1b64ca",deep:"#0b1e3c"};
const FIELDS:Record<string,Field[]>={
 party:[{key:"name",label:"Cari adı",required:true},{key:"kind",label:"Cari türü",kind:"choice",options:["customer","supplier","both"]},{key:"tax",label:"Vergi / TC no"},{key:"phone",label:"Telefon"},{key:"email",label:"E-posta"},{key:"address",label:"Adres"}],
 productEdit:[{key:"code",label:"Stok kodu",required:true},{key:"barcode",label:"Barkod"},{key:"name",label:"Ürün adı",required:true},{key:"unit",label:"Birim",kind:"choice",options:["Adet","Koli","Paket","Kg","Metre"]},{key:"purchase",label:"Alış fiyatı (TL)",kind:"number",required:true},{key:"sale",label:"Satış fiyatı (TL)",kind:"number",required:true}],
 product:[{key:"code",label:"Stok kodu",required:true},{key:"barcode",label:"Barkod"},{key:"name",label:"Ürün adı",required:true},{key:"unit",label:"Birim",kind:"choice",options:["Adet","Koli","Paket","Kg","Metre"]},{key:"purchase",label:"Alış fiyatı (TL)",kind:"number",required:true},{key:"sale",label:"Satış fiyatı (TL)",kind:"number",required:true}],
 invoice:[{key:"kind",label:"Fatura türü",kind:"choice",options:["sale","purchase","sale_return","purchase_return"]},{key:"date",label:"Tarih (YYYY-AA-GG)",required:true},{key:"partyId",label:"Cari hesap",kind:"party",required:true},{key:"notes",label:"Açıklama"}],
 stock:[{key:"productId",label:"Ürün",kind:"product",required:true},{key:"direction",label:"Hareket",kind:"choice",options:["increase","decrease"]},{key:"qty",label:"Miktar",kind:"number",required:true},{key:"notes",label:"Açıklama"}],
 order:[{key:"kind",label:"Sipariş türü",kind:"choice",options:["sale","purchase"]},{key:"number",label:"Sipariş numarası",required:true},{key:"date",label:"Tarih (YYYY-AA-GG)",required:true},{key:"partyId",label:"Cari hesap",kind:"party",required:true},{key:"notes",label:"Açıklama"}],
 payment:[{key:"kind",label:"İşlem",kind:"choice",options:["collection","payment"]},{key:"partyId",label:"Cari hesap",kind:"party",required:true},{key:"method",label:"Ödeme aracı",kind:"choice",options:["cash","bank"]},{key:"bankId",label:"Banka hesabı",kind:"bank"},{key:"amount",label:"Tutar (TL)",kind:"number",required:true},{key:"date",label:"Tarih (YYYY-AA-GG)",required:true},{key:"notes",label:"Açıklama"}],
 bank:[{key:"name",label:"Banka / hesap adı",required:true},{key:"iban",label:"IBAN"}],
 bankMovement:[{key:"bankId",label:"Banka hesabı",kind:"bank",required:true},{key:"direction",label:"İşlem",kind:"choice",options:["in","out"]},{key:"amount",label:"Tutar (TL)",kind:"number",required:true},{key:"notes",label:"Açıklama",required:true}],
 cashMovement:[{key:"direction",label:"İşlem",kind:"choice",options:["in","out"]},{key:"amount",label:"Tutar (TL)",kind:"number",required:true},{key:"notes",label:"Açıklama",required:true}],
 instrument:[{key:"kind",label:"Belge türü",kind:"choice",options:["cheque","note"]},{key:"direction",label:"İşlem",kind:"choice",options:["received","issued"]},{key:"partyId",label:"Cari hesap",kind:"party",required:true},{key:"number",label:"Evrak numarası",required:true},{key:"amount",label:"Tutar (TL)",kind:"number",required:true},{key:"dueDate",label:"Vade (YYYY-AA-GG)",required:true},{key:"bankName",label:"Banka"},{key:"notes",label:"Açıklama"}],
 settings:[{key:"company",label:"İşletme unvanı",required:true},{key:"tax",label:"Vergi numarası"},{key:"phone",label:"Telefon"},{key:"address",label:"Adres"}]
};
const ACTIONS:Record<Tab,{kind:string;label:string}[]>={
 dashboard:[{kind:"invoice",label:"Yeni Satış"},{kind:"product",label:"Ürün Ekle"},{kind:"party",label:"Cari Ekle"},{kind:"payment",label:"Tahsilat"}],
 invoices:[{kind:"invoice",label:"Yeni Fatura"}],products:[{kind:"product",label:"Yeni Ürün"},{kind:"stock",label:"Stok Düzelt"}],
 movements:[{kind:"stock",label:"Stok Düzelt"}],parties:[{kind:"party",label:"Yeni Cari"}],ledger:[{kind:"payment",label:"Tahsilat / Ödeme"}],
 orders:[{kind:"order",label:"Yeni Sipariş"}],banks:[{kind:"bank",label:"Banka Ekle"},{kind:"bankMovement",label:"Banka Hareketi"}],
 cash_movements:[{kind:"cashMovement",label:"Nakit Giriş / Çıkış"}],payments:[{kind:"payment",label:"Tahsilat / Ödeme"}],
 instruments:[{kind:"instrument",label:"Yeni Çek / Senet"}],report:[],settings:[{kind:"settings",label:"Bilgileri Düzenle"}]
};
const LABELS:Record<string,string>={invoices:"Fatura",products:"Ürün",movements:"Stok",parties:"Cari",ledger:"Cari Hareket",orders:"Sipariş",banks:"Banka",cash_movements:"Kasa",payments:"Ödeme",instruments:"Evrak"};
function moneyStyle(n:number){return n<0?{color:"#bd524e"}:{color:f.green};}

function SearchPicker({rows,value,onSelect,placeholder,describe,searchFields}:{rows:RecordRow[];value:string;onSelect:(row:RecordRow)=>void;placeholder:string;describe:(row:RecordRow)=>string;searchFields:string[]}){
 const [query,setQuery]=useState("");
 const [expanded,setExpanded]=useState(!value);
 const normalize=(v:unknown)=>String(v??"").toLocaleLowerCase("tr-TR").normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/ı/g,"i");
 const selected=rows.find(row=>String(row.id)===value);
 const matches=rows.filter(row=>normalize(query).trim().split(/\s+/).every(word=>searchFields.some(key=>normalize(row[key]).includes(word))));
 return <View>
  {selected&&!expanded?<Pressable style={styles.secondary} onPress={()=>{setQuery("");setExpanded(true);}}><Text style={styles.secondaryText}>{selected.name} · Değiştir</Text></Pressable>:<>
   <TextInput style={styles.input} value={query} onChangeText={setQuery} returnKeyType="done" onSubmitEditing={()=>Keyboard.dismiss()} placeholder={placeholder} placeholderTextColor="#97a4b5" autoCorrect={false} autoCapitalize="none"/>
   {matches.slice(0,20).map(row=><Pressable key={String(row.id)} accessibilityRole="button" onPress={()=>{onSelect(row);Keyboard.dismiss();setQuery("");setExpanded(false);}} style={{padding:12,borderBottomWidth:1,borderBottomColor:f.border}}><Text style={{color:f.ink,fontWeight:"600"}}>{row.name}</Text><Text style={styles.hint}>{describe(row)}</Text></Pressable>)}
   {!matches.length&&<Text style={styles.hint}>Sonuç bulunamadı.</Text>}
   {matches.length>20&&<Text style={styles.hint}>İlk 20 sonuç. Aramayı daraltın.</Text>}
   {selected&&<Pressable onPress={()=>setExpanded(false)}><Text style={styles.secondaryText}>Vazgeç</Text></Pressable>}
  </>}
 </View>;
}

function StoreApp({session,onLogout,onSwitch}:{session:ActiveSession;onLogout:()=>void;onSwitch:(store:StoreInfo)=>void}){
 const [tab,setTab]=useState<Tab>("dashboard");
 const [invoiceFilter,setInvoiceFilter]=useState<InvoiceFilter>("all");
 const [drawerOpen,setDrawerOpen]=useState(false);
 const [records,setRecords]=useState<RecordRow[]>([]);
 const [parties,setParties]=useState<RecordRow[]>([]);
 const [products,setProducts]=useState<RecordRow[]>([]);
 const [banks,setBanks]=useState<RecordRow[]>([]);
 const [sums,setSums]=useState<any>({});
 const [monthly,setMonthly]=useState<RecordRow[]>([]);
 const [company,setCompany]=useState("İşletmem");
 const [existingSettings,setExistingSettings]=useState<Record<string,string>>({});
 const [ready,setReady]=useState(false);
 const [busy,setBusy]=useState(false);
 const [formType,setFormType]=useState<string|null>(null);
 const [data,setData]=useState<Form>({});
 const [lines,setLines]=useState<Line[]>([{productId:"",qty:"1",price:"0",vat:"20"}]);
 const [filter,setFilter]=useState("");
 const [error,setError]=useState("");
 const [refresh,setRefresh]=useState(0);
 const [pdfBusy,setPdfBusy]=useState<number|null>(null);
 const [aiBusy,setAiBusy]=useState(false);
 const [previewProduct,setPreviewProduct]=useState<RecordRow|null>(null);
 const [previewFailed,setPreviewFailed]=useState(false);
 const [selectedParty,setSelectedParty]=useState<SelectedParty|null>(null);
 const openInvoicePdf=async(invoice:RecordRow)=>{
   const invoiceId=Number(invoice.id);
   if(!Number.isSafeInteger(invoiceId)||invoiceId<1||pdfBusy!==null)return;
   setPdfBusy(invoiceId);
   try{
     const document=await getSaleDocument(invoiceId);
     await shareSalesInvoicePdf(document);
   }catch(e){Alert.alert("PDF hazırlanamadı",(e as Error).message);}
   finally{setPdfBusy(null);}
 };

 const reload=useCallback(async()=>{
  try{
   const cashier=session.store.role==="cashier";
   const [p,pr,b,s,sets]=await Promise.all([list("parties"),list("products"),cashier?Promise.resolve([]):list("banks"),cashier?Promise.resolve({}):summary(),settings()]);
   setParties(p);setProducts(pr);setBanks(b);
   const finance={...s,receivables:0,payables:0};
   if(!cashier){
     const balances=p.map(row=>Number(row.balance)||0);
     finance.receivables=balances.filter(value=>value>0).reduce((sum,value)=>sum+value,0);
     finance.payables=-balances.filter(value=>value<0).reduce((sum,value)=>sum+value,0);
   }
   setSums(finance);setExistingSettings(sets);setCompany(sets.company||"İşletmem");
   if(tab==="report")setMonthly((await report()).monthly);
   else if(tab==="dashboard")setRecords((await list("invoices")).slice(0,10));
   else if(tab==="settings")setRecords([]);
   else setRecords(await list(tab as Collection));
   setError("");
  }catch(e){setError((e as Error).message);}finally{setReady(true);}
 },[tab,refresh,session.store.id]);
 useEffect(()=>{void reload();},[reload]);
 const push=(field:string,value:string)=>setData(old=>({...old,[field]:value}));
 const open=(kind:string)=>{
  if(["invoice","order"].includes(kind)&&products.length===0)return Alert.alert("Önce ürün ekleyin","Sipariş ve fatura için ürün kartı oluşturmalısınız.");
  if(["invoice","order","payment","instrument"].includes(kind)&&parties.length===0)return Alert.alert("Önce cari hesap ekleyin","Bu işlem için cari hesap gerekiyor.");
  setFormType(kind);
  const defaults:Record<string,Form>={
   invoice:{kind:tab==="invoices"&&invoiceFilter!=="all"&&session.store.role!=="cashier"?invoiceFilter:"sale",date:today()},order:{kind:"sale",date:today()},product:{unit:"Adet",purchase:"0",sale:"0"},
   party:{kind:"customer"},stock:{direction:"increase",qty:"1"},
   payment:{kind:"collection",method:"cash",date:today()},
   cashMovement:{direction:"in"},bankMovement:{direction:"in"},instrument:{kind:"cheque",direction:"received",dueDate:today()},
   settings:existingSettings
  };
  setData(defaults[kind]||{});
  setLines([{productId:"",qty:"1",price:"0",vat:"20"}]);
 };
 const analyzeAi=async(section:AiDocumentSection)=>{
  if(aiBusy)return;
  setAiBusy(true);
  try{
   const result=await pickAiDocument(section);
   if(!result)return;
   const fields=result.fields||{};
   if(section==="products"&&result.products.length>1){
    const summary=result.products.slice(0,6).map(p=>p.name+" · "+p.sku).join("\n");
    Alert.alert("Ürün Listesi: "+result.products.length,summary+"\n\nTüm ürünleri kayıt etmeden önce stok kodlarını kontrol ediniz.",[
      {text:"Vazgeç",style:"cancel"},
      {text:"Onayla",onPress:()=>{void importAiProducts(result.products).then(r=>{
        Alert.alert("Aktarıldı",r.created+" ürün kaydedildi");setRefresh(v=>v+1);
       }).catch(e=>Alert.alert("Aktarım hatası",(e as Error).message));}}
    ]);
    return;
   }
   if(section==="products"){
    const p=result.products[0]||fields;
    setFormType("product");setData({name:p.name||"",code:p.sku||"",barcode:p.barcode||"",unit:p.unit||"Adet",purchase:p.purchasePrice||"0",sale:p.salePrice||"0"});
   }else if(section==="stock"){
    const delta=Number(fields.delta||0);
    setFormType("stock");setData({productId:fields.productId||"",direction:delta<0?"decrease":"increase",qty:String(Math.abs(delta)||""),notes:fields.note||""});
   }else if(section==="parties"){
    setFormType("party");setData({name:fields.name||fields.partyName||"",kind:["customer","supplier","both"].includes(fields.kind)?fields.kind:"customer",tax:fields.partyTaxNumber||""});
   }else if(section==="instruments"){
    setFormType("instrument");setData({partyId:fields.partyId||"",kind:fields.kind==="promissory"?"note":"cheque",direction:fields.direction==="issued"?"issued":"received",
      number:fields.number||"",amount:fields.amount||"",dueDate:fields.dueDate||"",notes:fields.note||""});
   }else{
    setFormType("invoice");setData({partyId:fields.partyId||"",date:fields.date||today(),kind:section==="purchases"?"purchase":"sale"});
    setLines(result.lines.length?result.lines.map(l=>({productId:l.productId||"",qty:l.quantity||"1",price:l.unitPrice||"0",vat:l.taxRate||"20"})):
     [{productId:"",qty:"1",price:"0",vat:"20"}]);
   }
   Alert.alert("AI Taslağı Hazır","Belgeden alınan alanları düzeltip İşlemi Kaydet düğmesine basın."+
    (result.warnings?.length?"\n\n"+result.warnings.slice(0,4).join("\n"):""));
  }catch(e){Alert.alert("AI belge işlenemedi",(e as Error).message);}
  finally{setAiBusy(false);}
 };
 const startAi=()=>{
  if(tab==="invoices"&&invoiceFilter==="sale")return void analyzeAi("sales");
  if(tab==="invoices"&&invoiceFilter==="purchase"&&session.store.role!=="cashier")return void analyzeAi("purchases");
  if(tab==="invoices"&&session.store.role==="cashier")return void analyzeAi("sales");
  if(tab==="invoices")return Alert.alert("Belge Türü","Belgeyi hangi bölüme aktaralım?",[
   {text:"Satış",onPress:()=>void analyzeAi("sales")},
   {text:"Satın Alma",onPress:()=>void analyzeAi("purchases")},
   {text:"İptal",style:"cancel"}
  ]);
  const section:Partial<Record<Tab,AiDocumentSection>>={products:"products",movements:"stock",parties:"parties",instruments:"instruments"};
  if(section[tab])void analyzeAi(section[tab]!);
 };
 const editInvoice=async(r:RecordRow)=>{
  if(busy)return;
  setBusy(true);
  try{
   const doc=await getEditableInvoice(Number(r.id));
   setData({id:String(doc.invoice.id),revision:String(doc.invoice.revision),kind:doc.invoice.kind,partyId:String(doc.invoice.party_id),date:String(doc.invoice.issued_at).slice(0,10)});
   setLines(doc.lines.map(l=>({productId:String(l.product_id),qty:String(l.quantity),price:String(l.unit_price),vat:String(l.tax_rate)})));
   setFormType("invoiceEdit");
  }catch(e){Alert.alert("Fatura açılamadı",(e as Error).message);}finally{setBusy(false);}
 };
 const canEditInvoice=(r:RecordRow)=>tab==="invoices"&&String(r.status)==="posted"&&["sale","purchase"].includes(String(r.kind))&&["owner","manager","accountant"].includes(session.store.role);
 const submit=async()=>{
  if(!formType||busy)return;
  if(["invoice","invoiceEdit","order"].includes(formType)){
   if(lines.some(x=>!x.productId||Number(x.qty)<=0))return Alert.alert("Ürün satırlarını doldurun","Her ürün için miktar ve fiyat seçilmelidir.");
  }
  if(formType==="payment"&&data.method==="bank"&&!data.bankId)return Alert.alert("Banka seçiniz");
  setBusy(true);
  try{
   const payload={...data,lines};
   const saved=await add(formType,payload);
   setFormType(null);setRefresh(x=>x+1);
   Alert.alert("Başarılı",formType==="invoiceEdit"?"Fatura güncellendi.":formType==="invoice"?"Fatura kaydedildi. Otomatik 14 haneli numara: "+saved.invoice_no:"İşlem ortak mağaza veritabanına kaydedildi.");
  }catch(e){Alert.alert("İşlem kaydedilemedi",(e as Error).message);}
  finally{setBusy(false);}
 };
 const statusAction=(kind:"order"|"instrument",r:RecordRow)=>{
  Alert.alert("Durum değiştir","İşlemi kapatmak kayıtları silmez; tahsilat ayrıca girilmelidir.",[
   {text:"Vazgeç",style:"cancel"},
   {text:"Tamamlandı",onPress:async()=>{try{await setStatus(kind,Number(r.id),kind==="order"?"completed":"collected");setRefresh(x=>x+1);}catch(e){Alert.alert("Hata",(e as Error).message);}}},
   {text:"İptal",style:"destructive",onPress:async()=>{try{await setStatus(kind,Number(r.id),"cancelled");setRefresh(x=>x+1);}catch(e){Alert.alert("Hata",(e as Error).message);}}}
  ]);
 };
 const doExport=async()=>Alert.alert("Merkezi kayıtlar","Kayıtlar yetkili mağazanın sunucusunda tutulur. Eski yerel SQLite yedekleri otomatik aktarılmaz.");
 const doImport=async()=>Alert.alert("Yedek aktarımı","Eski mobil/Windows SQLite yedeğini saklayın. Doğrulanmış aktarım tamamlanmadan kayıtlar merkezi sisteme yüklenmez.");
 const shown=records.filter(r=>(tab!=="invoices"||invoiceFilter==="all"||String(r.kind)===invoiceFilter)&&(!filter||Object.values(r).some(v=>String(v??"").toLocaleLowerCase("tr-TR").includes(filter.toLocaleLowerCase("tr-TR")))));
 const rowTitle=(r:RecordRow)=>{
  if(tab==="dashboard"||tab==="invoices")return String(r.number)+" · "+val(r.kind);
  if(tab==="products")return String(r.name);
  if(tab==="parties")return String(r.name);
  if(tab==="banks")return String(r.name);
  if(tab==="instruments")return String(r.number)+" · "+val(r.kind);
  if(tab==="orders")return String(r.number)+" · "+val(r.kind);
  if(tab==="payments")return val(r.kind)+" · "+val(r.party_name);
  if(tab==="movements")return String(r.product_name);
  if(tab==="ledger")return String(r.party_name);
  return String(r.description||r.created_at||"Kayıt");
 };
 const rowSubtitle=(r:RecordRow)=>[r.party_name,r.code,r.date,r.due_date,r.created_at,r.kind&&LABEL[String(r.kind)]].filter(Boolean).join(" · ");
 const rowAmount=(r:RecordRow)=>{
  if(tab==="products")return qty(r.stock_milli)+" "+val(r.unit);
  if(tab==="parties"||tab==="banks")return money(r.balance);
  if(tab==="movements")return qty(r.delta_milli);
  if("total_cents" in r)return money(r.total_cents);
  if("amount_cents" in r)return money(r.amount_cents);
  return "";
 };
 const actionStyles=styles.primary;
 const cashier=session.store.role==="cashier";
 const canManage=["owner","manager"].includes(session.store.role);
 const isWriter=session.store.role!=="viewer";
 const visibleTabs=TABS.filter(t=>t.key!=="cash_movements"&&(cashier?!["products","movements","ledger","banks","payments","instruments","report","settings"].includes(t.key):true));
 const visibleActions=(selected:Tab)=>!isWriter?[]:ACTIONS[selected].filter(a=>!["settings","cashMovement"].includes(a.kind)&&(!cashier||!["product","stock","bank","bankMovement","instrument"].includes(a.kind))&&(!["product","stock"].includes(a.kind)||canManage));
 const editProduct=(item:RecordRow)=>{if(!canManage)return;setData({id:item.id,code:item.code,name:item.name,barcode:item.barcode,unit:item.unit,purchase:Number(item.purchase_cents)/100,sale:Number(item.sale_cents)/100});setFormType("productEdit");};
 const navigate=(destination:Tab)=>{if(!visibleTabs.some(item=>item.key===destination))return;
   setTab(destination);setInvoiceFilter("all");setFilter("");setFormType(null);};
 const selectInvoiceSection=(kind:InvoiceFilter)=>{if(session.store.role==="cashier"&&kind.startsWith("purchase"))return;setTab("invoices");setInvoiceFilter(kind);setFilter("");setFormType(null);};
 const confirmLogout=()=>Alert.alert("Çıkış Yap","Çalışkan Dükkan hesabından çıkış yapmak istiyor musunuz?",[
   {text:"Vazgeç",style:"cancel"},{text:"Çıkış Yap",style:"destructive",onPress:onLogout}
 ]);

 const fieldOptions=(field:Field)=>{
  if(field.kind==="party")return parties.map(x=>({id:String(x.id),name:String(x.name)}));
  if(field.kind==="product")return products.map(x=>({id:String(x.id),name:String(x.name)+" · "+qty(x.stock_milli)}));
  if(field.kind==="bank")return banks.map(x=>({id:String(x.id),name:String(x.name)}));
  return (field.options||[]).map(x=>({id:x,name:LABEL[x]||x}));
 };
 const lineTotal=lines.reduce((a,l)=>a+(Number(l.qty)||0)*(Number(l.price)||0)*(1+(Number(l.vat)||0)/100),0);
 const fieldView=(field:Field)=><View key={field.key} style={styles.field}>
  <Text style={styles.label}>{field.label}{field.required?" *":""}</Text>
  {field.kind==="party"&&["invoice","invoiceEdit","order"].includes(formType||"")?
   <SearchPicker rows={parties} value={String(data[field.key]||"")} onSelect={row=>push(field.key,String(row.id))} placeholder="Müşteri veya tedarikçi ara..." searchFields={["name","code","phone","source_cari_no"]} describe={row=>[row.code,row.phone].filter(Boolean).join(" · ")}/>:
   ["choice","party","product","bank"].includes(field.kind||"")?
   <ScrollView horizontal keyboardShouldPersistTaps="always" showsHorizontalScrollIndicator={false} style={{flexGrow:0}}>
    {fieldOptions(field).map(opt=><Pressable key={opt.id} onPress={()=>push(field.key,opt.id)} style={[styles.chip,String(data[field.key]||"")===opt.id?styles.chipActive:null]}><Text style={{fontSize:12,color:String(data[field.key]||"")===opt.id?"white":f.ink}}>{opt.name}</Text></Pressable>)}
    {fieldOptions(field).length===0&&<Text style={styles.hint}>Önce ilgili kartı oluşturun.</Text>}
   </ScrollView>:
   <TextInput value={String(data[field.key]??"")} onChangeText={s=>push(field.key,s)} placeholder={field.label}
     placeholderTextColor="#97a4b5" style={styles.input} autoCapitalize="none" keyboardType={field.kind==="number"?"decimal-pad":"default"}/>}
 </View>;
 const lineView=(line:Line,i:number)=><View key={i} style={styles.line}>
  <View style={{flexDirection:"row",alignItems:"center",gap:9,marginBottom:8}}>
    {products.find(p=>String(p.id)===String(line.productId))&&
      <ProductThumbnail item={products.find(p=>String(p.id)===String(line.productId))!}
        storeId={session.store.id} token={session.token} size={48}/>}
    <Text style={styles.label}>Ürün {i+1}</Text>
  </View>
  <SearchPicker key={String(line.productId)} rows={products} value={String(line.productId)} placeholder="Ürün adı, stok kodu veya barkod ara..." searchFields={["name","code","barcode"]} describe={p=>[p.code,p.barcode,"Stok: "+qty(p.stock_milli)].filter(Boolean).join(" · ")} onSelect={p=>setLines(x=>x.map((v,n)=>n!==i?v:{...v,productId:String(p.id),price:String(Number(["purchase","purchase_return"].includes(data.kind)?p.purchase_cents:p.sale_cents)/100)}))}/>

  <View style={styles.lineInputRow}>{(["qty","price","vat"] as const).map(key=><View key={key} style={{flex:1}}>
    <Text style={styles.smallLabel}>{key==="qty"?"Adet":key==="price"?"Fiyat TL":"KDV %"}</Text>
    <TextInput style={styles.input} value={String(line[key])} keyboardType="decimal-pad" returnKeyType="done" onSubmitEditing={()=>Keyboard.dismiss()} inputAccessoryViewID={Platform.OS==="ios"?"invoiceNumericDone":undefined} onChangeText={txt=>setLines(x=>x.map((v,n)=>n===i?{...v,[key]:txt}:v))}/>
   </View>)}
  </View>
  {lines.length>1&&<Pressable onPress={()=>setLines(x=>x.filter((_,n)=>n!==i))}><Text style={{color:"#b24a53",fontWeight:"500",marginTop:8}}>Satırı Kaldır</Text></Pressable>}
 </View>;
 return <SafeAreaView style={[styles.safe,{backgroundColor:"#0b2146"}]}><ExpoStatusBar style="light"/><StatusBar barStyle="light-content" backgroundColor="#0b2146"/>
  <View style={{flex:1,backgroundColor:"#f2f6fc"}}>
  <DukkanMobileHeader company={company} username={session.user.username} role={session.store.role}
    online={error===""} stores={session.stores} storeId={session.store.id} onSwitch={onSwitch} onLogout={confirmLogout} onMenuPress={()=>setDrawerOpen(true)}/>
  <DukkanDrawerNavigation visible={drawerOpen} tabs={visibleTabs} selected={tab} onChange={navigate} onClose={()=>setDrawerOpen(false)} invoiceFilter={invoiceFilter} onInvoiceChange={selectInvoiceSection} cashier={cashier}/>
  <ScrollView key={tab+invoiceFilter+session.store.id} style={styles.content} contentContainerStyle={styles.contentInner} keyboardShouldPersistTaps="handled">
   {tab!=="dashboard"&&<View style={styles.pageHead}><Text style={styles.pageTitle}>{tab==="invoices"&&invoiceFilter!=="all"?invoiceSections.find(x=>x.key===invoiceFilter)?.title:TABS.find(x=>x.key===tab)?.title}</Text><Text style={styles.pageNote}>{tab==="settings"?"Güvenli hesap ve merkezi veri yönetimi":"Mağazanızın güncel kayıtları"}</Text></View>}
   {tab==="invoices"&&<ScrollView horizontal showsHorizontalScrollIndicator={false} style={{flexGrow:0,marginBottom:12}}>{[{key:"all" as InvoiceFilter,title:"Tümü"},...invoiceSections.filter(x=>!cashier||!x.key.startsWith("purchase"))].map(x=><Pressable key={x.key} onPress={()=>selectInvoiceSection(x.key)} style={[styles.chip,invoiceFilter===x.key?styles.chipActive:null]}><Text style={{fontSize:12,color:invoiceFilter===x.key?"white":f.ink}}>{x.title}</Text></Pressable>)}</ScrollView>}
   {error!==""&&<Text style={styles.error}>{error}</Text>}
   {!ready?<ActivityIndicator color={f.ink} size="large"/>:null}
   {tab==="dashboard"&&<>
     <DukkanDashboardOverview
       summary={sums} cashier={cashier} canManage={canManage&&isWriter}
       onQuickAction={kind=>isWriter?open(kind):Alert.alert("Salt okunur","Bu hesapla kayıt oluşturamazsınız.")}
       onNavigate={navigate} onRefresh={()=>setRefresh(n=>n+1)}
     />
   </>}
   {tab==="report"&&<View><View style={styles.cards}><View style={styles.stat}><Text style={styles.statName}>Faturalar</Text><Text style={styles.statValue}>{sums.documents||0}</Text></View><View style={styles.stat}><Text style={styles.statName}>Geciken Çek / Senet</Text><Text style={styles.statValue}>{sums.overdue||0}</Text></View></View>
     <Text style={styles.groupTitle}>Aylık alış / satış</Text>{monthly.map(r=><View style={styles.row} key={String(r.month)}><Text style={styles.rowTitle}>{r.month}</Text><Text style={styles.rowNote}>Satış {money(r.sales)}   ·   Alış {money(r.purchases)}</Text></View>)}</View>}
   {tab==="settings"&&<View><View style={styles.card}><Text style={styles.groupTitle}>Veriler ve Güvenlik</Text><Text style={styles.hint}>Bu uygulama Çalışkan Admin tarafından atanan mağazanın PostgreSQL veritabanını kullanır. Önceki sürümdeki SQLite verileri otomatik aktarılmaz.</Text>
    <Pressable disabled={busy} style={[styles.primary,{marginVertical:8}]} onPress={doExport}><Text style={styles.primaryText}>Yerel / Merkezi Veri Bilgisi</Text></Pressable>
    <Pressable disabled={busy} style={[styles.secondary,{marginVertical:8}]} onPress={doImport}><Text style={styles.secondaryText}>Eski Yedekler Hakkında</Text></Pressable>
    <Text style={styles.hint}>Önemli: Eski çevrimdışı SQLite kayıtları sunucuya otomatik aktarılmaz; yerel yedeklerinizi koruyun.</Text></View>
    <View style={styles.card}><Text style={styles.groupTitle}>Dahili Muhasebe Uyarısı</Text><Text style={styles.hint}>e-Fatura/e-Arşiv oluşturma ve GİB'e gönderim yoktur. Resmî muhasebe belgesi olarak kullanmayın.</Text></View></View>}
   {["invoices","products","movements","parties","instruments"].includes(tab)&&!(tab==="invoices"&&invoiceFilter.endsWith("_return"))&&
      (!cashier||["invoices","parties"].includes(tab))&&(!["products","movements"].includes(tab)||canManage)&&
      <Pressable disabled={aiBusy} onPress={startAi} style={[styles.secondary,{marginBottom:13}]}>
       <Text style={styles.secondaryText}>{aiBusy?"Belge analiz ediliyor...":"AI ile Belge İçe Aktar (PDF / Fotoğraf)"}</Text>
      </Pressable>}
    {tab!=="dashboard"&&visibleActions(tab).length>0&&<ScrollView horizontal style={{flexGrow:0,marginBottom:17}} showsHorizontalScrollIndicator={false}>
    {visibleActions(tab).map(x=><Pressable key={x.kind} onPress={()=>open(x.kind)} style={styles.primary}><Text style={styles.primaryText}>＋ {tab==="invoices"&&invoiceFilter!=="all"?("Yeni "+(LABEL[invoiceFilter]||"Fatura")):x.label}</Text></Pressable>)}
   </ScrollView>}
   {!["settings","report"].includes(tab)&&<View>
    {tab!=="dashboard"&&<TextInput placeholder="Kayıtlarda ara..." placeholderTextColor={f.muted} value={filter} onChangeText={setFilter} style={[styles.input,{marginBottom:14}]}/>}
    <Text style={styles.groupTitle}>{tab==="dashboard"?"Son İşlemler":"Kayıtlar"} <Text style={{color:f.blue}}>({shown.length})</Text></Text>
    {shown.length===0?<View style={styles.empty}><Text style={styles.emptyTitle}>Henüz kayıt yok</Text><Text style={styles.hint}>Yeni bir kayıt oluşturarak başlayabilirsiniz.</Text></View>:shown.slice(0,250).map((r,i)=><Pressable onPress={()=>{
      if(tab==="parties"){
        if(!["owner","manager","accountant"].includes(session.store.role)){
          Alert.alert("İşlem yetkisi","Cari hareketleri yalnızca yetkili muhasebe kullanıcılarına açıktır.");return;
        }
        setSelectedParty({id:String(r.id),name:String(r.name||"Cari hesap"),
          balance:Number(r.balance||0),source_cari_no:r.source_cari_no?String(r.source_cari_no):null,
          code:r.code?String(r.code):null});return;
      }
      if(canEditInvoice(r)){void editInvoice(r);return;}
      if(tab==="products"){setPreviewFailed(false);setPreviewProduct(r);return;}
      if("status" in r&&tab==="instruments"&&String(r.status)==="pending")statusAction("instrument",r);
    }}
      key={String(r.id||i)} style={[styles.row,(tab==="invoices"||tab==="dashboard")&&{padding:14,alignItems:"flex-start",shadowOpacity:0.07,marginBottom:12}]}>
       {tab==="products"&&<ProductThumbnail item={r} storeId={session.store.id}
         token={session.token} size={62}/>}
       <View style={{flex:1,minWidth:0,marginLeft:tab==="products"?10:0}}>{tab==="invoices"||tab==="dashboard"?<>
         <View style={{alignSelf:"flex-start",backgroundColor:"#e1efff",borderRadius:8,paddingHorizontal:7,paddingVertical:5}}><Text style={{fontSize:12,fontWeight:"700",color:"#174e8b"}}>{rowTitle(r)}</Text></View>
         <Text style={{fontSize:17,fontWeight:"800",color:f.ink,marginTop:9,lineHeight:22}}>{String(r.party_name||"Cari hesap")}</Text>
         <Text style={[styles.rowNote,{fontSize:12}]}>{String(r.date||r.issued_at||r.created_at||"").slice(0,10).split("-").reverse().join(".")}</Text>
        </>:<><Text numberOfLines={2} style={styles.rowTitle}>{rowTitle(r)}</Text><Text numberOfLines={2} style={styles.rowNote}>{rowSubtitle(r)}</Text></>}</View><View style={{alignItems:"flex-end",maxWidth:130}}><Text style={[styles.rowAmount,(tab==="invoices"||tab==="dashboard")&&{fontSize:18,fontWeight:"800",color:f.ink}]}>{rowAmount(r)}</Text>
        {(tab==="invoices"||tab==="dashboard")&&(["sale","sale_return"].includes(String(r.kind))||(["owner","manager","accountant"].includes(session.store.role)&&["purchase","purchase_return"].includes(String(r.kind))))&&
          <Pressable accessibilityRole="button" disabled={pdfBusy!==null} onPress={()=>void openInvoicePdf(r)} style={styles.pdfButton}>
           <Text style={[styles.pdfButtonText,{fontSize:12,fontWeight:"700"}]}>{pdfBusy===Number(r.id)?"Hazırlanıyor...":String(r.kind).startsWith("purchase")?"↓ Alış PDF":"↓ Satış PDF"}</Text>
          </Pressable>}
        {canEditInvoice(r)&&<Pressable disabled={busy} onPress={()=>void editInvoice(r)} style={styles.pdfButton}><Text style={[styles.pdfButtonText,{fontSize:12,fontWeight:"700"}]}>Düzenle</Text></Pressable>}
        {tab==="products"&&canManage&&<Pressable onPress={()=>editProduct(r)} style={styles.pdfButton}><Text style={styles.pdfButtonText}>Düzenle</Text></Pressable>}
        {r.status&&<Text style={[styles.badge,r.status==="posted"&&{backgroundColor:"#e0f6e8",paddingHorizontal:7,paddingVertical:4,borderRadius:8}]}>{r.status==="posted"?"Kaydedildi":val(r.status)}</Text>}</View></Pressable>)}
    {shown.length>250&&<Text style={styles.hint}>İlk 250 kayıt gösteriliyor. Arama ile filtreleyin.</Text>}
   </View>}
  </ScrollView>
  <DukkanBottomNavigation selected={tab} cashier={cashier} onChange={navigate}/>
  <Modal visible={previewProduct!==null} animationType="fade" onRequestClose={()=>setPreviewProduct(null)} presentationStyle="fullScreen">
   <SafeAreaView style={{flex:1,backgroundColor:"#ffffff"}}>
    <View style={{flexDirection:"row",alignItems:"center",padding:18,gap:12}}>
     <Text style={{flex:1,color:f.ink,fontSize:18,fontWeight:"700"}}>{String(previewProduct?.name||"Ürün görseli")}</Text>
     <Pressable accessibilityLabel="Görseli kapat" onPress={()=>setPreviewProduct(null)} style={{padding:12}}><Text style={{fontSize:28,color:f.ink}}>×</Text></Pressable>
    </View>
    <View style={{flex:1,alignItems:"center",justifyContent:"center",padding:16}}>
     {previewProduct&&!previewFailed&&productImageSource(previewProduct,session.store.id,session.token)?<Image source={productImageSource(previewProduct,session.store.id,session.token)!} resizeMode="contain" style={{width:"100%",height:"100%"}} onError={()=>setPreviewFailed(true)}/>:<Text style={styles.hint}>Ürün görseli bulunamadı veya yüklenemedi.</Text>}
    </View>
   </SafeAreaView>
  </Modal>
  <CariMovements party={selectedParty} onClose={()=>setSelectedParty(null)} banks={banks} onChanged={()=>setRefresh(x=>x+1)}/>
  {formType&&<KeyboardAvoidingView behavior={Platform.OS==="ios"?"padding":undefined} style={styles.overlay}>
   <View style={styles.modal}><View style={styles.modalHead}><Text style={styles.modalTitle}>{formType==="invoiceEdit"?"Faturayı Düzenle":formType==="productEdit"?"Ürünü Düzenle":ACTIONS[tab].find(a=>a.kind===formType)?.label||"Yeni İşlem"}</Text><Pressable onPress={()=>setFormType(null)}><Text style={{fontSize:22,color:f.ink}}>×</Text></Pressable></View>
    <ScrollView contentContainerStyle={{padding:20,paddingBottom:60}} keyboardShouldPersistTaps="always">
     {formType==="invoice"&&<Text style={styles.hint}>Fatura numarası kayıtta otomatik atanacaktır (14 haneli).</Text>}
      {(FIELDS[formType==="invoiceEdit"?"invoice":formType]||[]).filter(field=>!(formType==="invoiceEdit"&&field.key==="kind")).filter(field=>!(formType==="payment"&&field.key==="bankId"&&data.method!=="bank")).map(fieldView)}
     {["invoice","invoiceEdit","order"].includes(formType)&&<View>
       <Text style={styles.groupTitle}>Ürün Kalemleri</Text><Text style={styles.hint}>Ürün · Miktar · Birim fiyat · KDV · Satır tutarı</Text>
       {lines.map(lineView)}
       <Pressable style={styles.secondary} onPress={()=>setLines(x=>[...x,{productId:"",qty:"1",price:"0",vat:"20"}])}><Text style={styles.secondaryText}>＋ Ürün Satırı Ekle</Text></Pressable>
       <Text style={styles.total}>Genel toplam (KDV dahil): {lineTotal.toLocaleString("tr-TR",{style:"currency",currency:"TRY"})}</Text>
      </View>}
     <Pressable disabled={busy} style={styles.primary} onPress={submit}><Text style={styles.primaryText}>{busy?"Kaydediliyor...":formType==="invoiceEdit"?"Değişiklikleri Kaydet":"İşlemi Kaydet"}</Text></Pressable>
    </ScrollView>
    {Platform.OS==="ios"&&<InputAccessoryView nativeID="invoiceNumericDone"><View style={{backgroundColor:f.white,padding:10,alignItems:"flex-end"}}><Pressable onPress={()=>Keyboard.dismiss()}><Text style={{color:f.blue,fontWeight:"700",padding:8}}>Bitti</Text></Pressable></View></InputAccessoryView>}
   </View>
  </KeyboardAvoidingView>}
  </View>
 </SafeAreaView>;
}
const styles=DUKKAN_THEME;

type ActiveSession={token:string;stores:StoreInfo[];store:StoreInfo;user:{id:number;username:string}};
const SECURE_SESSION_KEY="caliskan_dukkan_account_v2";

export default function App(){
 const [account,setAccount]=useState<ActiveSession|null>(null);
 const [checking,setChecking]=useState(true);
 const [username,setUsername]=useState("");
 const [password,setPassword]=useState("");
 const [busy,setBusy]=useState(false);
 const [loginError,setLoginError]=useState("");
 const [logo,setLogo]=useState<string|null>(null);

 useEffect(()=>{
  let mounted=true;
  void (async()=>{
   try{
    const {uploadedLogoUrl}=await import("./remote-db");
    const url=await uploadedLogoUrl();
    if(mounted)setLogo(url);
   }catch{/* Logo absent or temporary network failure; native fallback remains */ }
  })();
  return ()=>{mounted=false;};
 },[]);
 useEffect(()=>{
  let mounted=true;
  void (async()=>{
   try {
    const stored=await SecureStore.getItemAsync(SECURE_SESSION_KEY);
    if(!stored)return;
    const previous=JSON.parse(stored) as ActiveSession;
    if(!previous?.token||!previous.user?.id)throw Error("Saklanan oturum geçersiz");
    const validStores=await availableStores(previous.token);
    const store=validStores.find(x=>x.id===previous.store?.id)||validStores[0];
    if(!store)throw Error("Hesabınıza atanmış mağaza bulunamadı");
    if(!mounted)return;
    setStoreSession(previous.token,store);
    setAccount({...previous,stores:validStores,store});
   }catch(e){
    if(mounted){clearStoreSession();setLoginError((e as Error).message);}
   }finally{if(mounted)setChecking(false);}
  })();
  return ()=>{mounted=false;};
 },[]);

 const enter=async()=>{
  if(busy)return;
  setBusy(true);setLoginError("");
  try{
   const result=await login(username,password);
   const store=result.stores[0];
   const next={token:result.token,stores:result.stores,store,user:result.user};
   await SecureStore.setItemAsync(SECURE_SESSION_KEY,JSON.stringify(next));
   setStoreSession(result.token,store);
   setAccount(next);setPassword("");
  }catch(e){setLoginError((e as Error).message);}
  finally{setBusy(false);}
 };
 const switchStore=(store:StoreInfo)=>{
  if(!account||!account.stores.some(s=>s.id===store.id))return;
  const next={...account,store};
  setStoreSession(account.token,store);setAccount(next);
  void SecureStore.setItemAsync(SECURE_SESSION_KEY,JSON.stringify(next));
 };
 const leave=()=>{
  clearStoreSession();setAccount(null);setPassword("");
  void SecureStore.deleteItemAsync(SECURE_SESSION_KEY).catch(()=>{});
 };
 if(checking)return <SafeAreaView style={{flex:1,alignItems:"center",justifyContent:"center",backgroundColor:"#f4f6fa"}}>
  <ActivityIndicator size="large" color="#13283f"/><Text style={{color:"#13283f",marginTop:12}}>Hesap doğrulanıyor...</Text>
 </SafeAreaView>;
 if(account)return <StoreApp key={String(account.store.id)} session={account} onLogout={leave} onSwitch={switchStore}/>;
 return <SafeAreaView style={{flex:1,justifyContent:"center",padding:25,backgroundColor:"#f4f6fa"}}>
  <View style={{backgroundColor:"white",borderRadius:28,padding:26,borderWidth:1,borderColor:"#dfebfa",shadowColor:"#0b1e3c",shadowOpacity:0.12,shadowRadius:25,shadowOffset:{width:0,height:13},elevation:5}}>
   <View style={{alignItems:"center",marginBottom:24}}>
    {logo?<Image source={{uri:logo}} style={{width:100,height:100,borderRadius:20}} resizeMode="contain"/>:
      <View style={{width:86,height:86,borderRadius:18,backgroundColor:"#13283f",alignItems:"center",justifyContent:"center"}}><Text style={{color:"white",fontWeight:"600",fontSize:26}}>ÇD</Text></View>}
    <Text style={{fontSize:24,fontWeight:"600",color:"#13283f",marginTop:15}}>Çalışkan Dükkan</Text>
    <Text style={{fontSize:12,color:"#64748b",marginTop:4}}>Yetkili mağaza hesabınızla giriş yapın</Text>
   </View>
   <Text style={styles.label}>Kullanıcı adı / E-posta</Text>
   <TextInput style={[styles.input,{marginBottom:16}]} value={username} autoCapitalize="none" autoCorrect={false} autoComplete="username" onChangeText={setUsername} placeholder="Yönetici tarafından atanan kullanıcı"/>
   <Text style={styles.label}>Şifre</Text>
   <TextInput style={[styles.input,{marginBottom:18}]} value={password} secureTextEntry autoComplete="current-password" onChangeText={setPassword} placeholder="Şifreniz"/>
   {loginError?<Text style={styles.error}>{loginError}</Text>:null}
   <Pressable disabled={busy||!username.trim()||!password} onPress={()=>void enter()} style={[styles.primary,{marginRight:0,opacity:busy?0.5:1}]}>
    <Text style={styles.primaryText}>{busy?"Giriş yapılıyor...":"Giriş Yap"}</Text>
   </Pressable>
   <Text style={[styles.hint,{marginTop:16,textAlign:"center"}]}>Bu hesaba Çalışkan Admin panelinden mağaza yetkisi verilmiş olmalıdır.</Text>
  </View>
 </SafeAreaView>;
}
