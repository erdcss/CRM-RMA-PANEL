import React,{useEffect,useMemo,useRef,useState} from "react";
import {ActivityIndicator,Alert,Animated,Easing,FlatList,KeyboardAvoidingView,Modal,Platform,Pressable,SafeAreaView,ScrollView,View} from "react-native";
import * as Crypto from "expo-crypto";
import {ChevronDown,Percent,Plus,ScanBarcode,Search,UserRound,X} from "lucide-react-native";
import {Text,TextInput} from "./ui-text";
import {tone} from "./tone";
import {today,type RecordRow} from "./local-db";
import {ProductThumbnail} from "./product-thumbnail";
import {BarcodeScanner} from "./barcode-scanner";
import {ProductMovements} from "./product-movements";
import {Button,Chips,Labeled,Sheet,d,day,lira,money,quantity} from "./document-ui";
import {documentTotals,editable,lineTotals,matchBarcode,parseAmount,searchRows,validPrice,validQuantity,type DraftLine} from "./document-math";
import {freightCompanies,lastPartyPrice,saveDocument,saveOfficialDraft,type OfficialMode} from "./remote-db";

export type EditorRequest={
 mode:"order"|"official";kind:"sale"|"purchase"|"sale_return"|"purchase_return";
 officialMode?:OfficialMode;id?:number;revision?:number;number?:string;partyId?:string;date?:string;lines?:Omit<DraftLine,"key">[];note?:string;
};
type Props={request:EditorRequest;parties:RecordRow[];products:RecordRow[];storeId:number;token:string;onClose:()=>void;onSaved:(message:string)=>void};
type Entry={product:RecordRow;lineKey?:string;initial?:DraftLine};
const isSale=(kind:string)=>kind==="sale"||kind==="sale_return";

function PartyPicker({parties,onPick,onClose}:{parties:RecordRow[];onPick:(p:RecordRow)=>void;onClose:()=>void}){
 const [query,setQuery]=useState("");
 const found=useMemo(()=>searchRows(parties,query,["name","code","phone","source_cari_no","tax_number"]),[parties,query]);
 return <Sheet title="Cari seç" onClose={onClose} scroll={false}>
  <TextInput autoFocus value={query} onChangeText={setQuery} placeholder="Firma adı, telefon veya cari no" placeholderTextColor="#9aa0a6" autoCorrect={false} style={d.input}/>
  <FlatList style={{flexGrow:0}} data={found} keyExtractor={p=>String(p.id)} keyboardShouldPersistTaps="handled" initialNumToRender={15}
   ListEmptyComponent={<Text style={{color:tone.sub,paddingVertical:14}}>Firma bulunamadı.</Text>}
   renderItem={({item})=><Pressable accessibilityRole="button" onPress={()=>onPick(item)} style={[d.row,{paddingHorizontal:0}]}><Text numberOfLines={1} style={{flex:1}}>{String(item.name)}</Text><Text numberOfLines={1} style={{fontSize:11,color:tone.sub,maxWidth:110}}>{String(item.phone||item.code||"")}</Text></Pressable>}/>
 </Sheet>;
}
function ProductPicker({products,initialQuery,storeId,token,onPick,onScan,onClose}:{products:RecordRow[];initialQuery:string;storeId:number;token:string;onPick:(p:RecordRow)=>void;onScan:()=>void;onClose:()=>void}){
 const [query,setQuery]=useState(initialQuery);
 const found=useMemo(()=>searchRows(products,query,["name","code","barcode"]),[products,query]);
 return <Sheet title="Ürün ekle" onClose={onClose} scroll={false}>
  <View style={{flexDirection:"row",gap:8}}>
   <TextInput autoFocus={!initialQuery} value={query} onChangeText={setQuery} placeholder="Ürün adı, stok kodu veya barkod" placeholderTextColor="#9aa0a6" autoCorrect={false} style={[d.input,{flex:1}]}/>
   <Pressable accessibilityRole="button" accessibilityLabel="Barkod tara" onPress={onScan} style={[d.button,{paddingHorizontal:12}]}><ScanBarcode size={20} strokeWidth={1.5} color={tone.ink}/></Pressable>
  </View>
  <FlatList style={{flexGrow:0}} data={found} keyExtractor={p=>String(p.id)} keyboardShouldPersistTaps="handled" initialNumToRender={12}
   ListEmptyComponent={<Text style={{color:tone.sub,paddingVertical:14}}>Ürün bulunamadı.</Text>}
   renderItem={({item})=><Pressable accessibilityRole="button" onPress={()=>onPick(item)} style={[d.row,{paddingHorizontal:0,paddingVertical:5}]}>
    <ProductThumbnail item={item} storeId={storeId} token={token} size={52}/>
    <Text numberOfLines={1} style={{flex:1}}>{String(item.name)}</Text>
    <Text style={{fontSize:11,color:tone.sub}}>Stok {quantity(Number(item.stock_milli)/1000)}</Text></Pressable>}/>
 </Sheet>;
}
function EntrySheet({entry,party,purchase,whole,storeId,token,onSave,onRemove,onClose,onHistory}:{entry:Entry;party:RecordRow;purchase:boolean;whole:boolean;storeId:number;token:string;
 onSave:(quantity:number,price:number)=>void;onRemove?:()=>void;onClose:()=>void;onHistory:()=>void}){
 const {product,initial}=entry,box=Math.max(1,Math.round(Number(product.units_per_box)||1));
 const [amount,setAmount]=useState(initial?editable(initial.quantity):"1");
 const [boxes,setBoxes]=useState(initial&&box>1&&initial.quantity%box===0?String(initial.quantity/box):"");
 const [price,setPrice]=useState(initial?editable(initial.unitPrice):"");
 const [source,setSource]=useState(initial?"":"Fiyat getiriliyor…"),[loading,setLoading]=useState(!initial);
 const touched=useRef(false);
 useEffect(()=>{
  if(initial)return;
  let live=true;
  const listed=Number(purchase?product.purchase_cents:product.sale_cents)/100||0;
  const use=(value:number,text:string)=>{if(!live)return;setLoading(false);setSource(text);if(!touched.current)setPrice(editable(value));};
  lastPartyPrice(Number(party.id),Number(product.id),purchase)
   .then(last=>last?use(last.price,"Bu firmaya yazılan son fiyat"+(last.date?" · "+day(last.date):"")):use(listed,"Bu firmaya yazılmamış · tanımlı fiyat"))
   .catch(()=>use(listed,"Son fiyat alınamadı · tanımlı fiyat, kontrol edin"));
  return()=>{live=false;};
 },[]);
 const q=parseAmount(amount),p=parseAmount(price);
 const submit=()=>{
  if(!validQuantity(q)||(whole&&!Number.isInteger(q)))return Alert.alert("Adet geçersiz",whole?"Resmi faturada tam adet girin.":"Sıfırdan büyük bir adet girin.");
  if(!validPrice(p)||(whole&&p<=0))return Alert.alert("Fiyat geçersiz","Fiyatı en fazla iki ondalıkla girin.");
  onSave(q,p);
 };
 return <Sheet title={initial?"Kalemi düzenle":"Ürünü ekle"} onClose={onClose} footer={<>{onRemove&&<Button label="Kaldır" danger onPress={onRemove}/>}<Button label={initial?"Güncelle":"Ekle"} primary flex disabled={loading} onPress={submit}/></>}>
  <View style={{flexDirection:"row",gap:13,alignItems:"center"}}>
   <ProductThumbnail item={product} storeId={storeId} token={token} size={104}/>
   <View style={{flex:1,gap:4}}><Text numberOfLines={3} style={{fontSize:14}}>{String(product.name)}</Text>
    <Text style={{fontSize:11,color:tone.sub}}>{String(product.code||"—")}</Text><Text style={{fontSize:11,color:tone.sub}}>Stok {quantity(Number(product.stock_milli)/1000)} {String(product.unit||"adet")}</Text></View>
  </View>
  <View style={{flexDirection:"row",gap:9}}>
   <Labeled flex numeric label="Adet" value={amount} onChangeText={v=>{setAmount(v);const n=parseAmount(v);setBoxes(box>1&&n>0&&n%box===0?String(n/box):"");}}/>
   <Labeled flex numeric label="Birim fiyat (KDV hariç)" value={price} onChangeText={v=>{touched.current=true;setPrice(v);}}/>
  </View>
  {source?<Text style={{fontSize:11,color:tone.sub}}>{source}</Text>:null}
  {box>1?<View style={{flexDirection:"row",gap:9}}>
   <Labeled flex numeric label="Koli" value={boxes} placeholder="0" onChangeText={v=>{setBoxes(v);const n=parseAmount(v);if(Number.isInteger(n)&&n>0)setAmount(String(n*box));}}/>
   <Labeled flex readOnly label="Koli içi (sabit)" value={box+" adet"}/>
   <Labeled flex readOnly label="Koli fiyatı" value={Number.isFinite(p)?lira(p*box):"—"}/>
  </View>:<Text style={{fontSize:11,color:tone.sub}}>Bu ürünün koli içi adedi tanımlı değil.</Text>}
  <Button label="Ürün hareketleri" onPress={onHistory}/>
 </Sheet>;
}
/** Percent drawer: one rate for every line and for the lines added later. */
function TaxDrawer({open,rate,options,allowManual,onRate}:{open:boolean;rate:number;options:number[];allowManual:boolean;onRate:(n:number)=>void}){
 const height=useRef(new Animated.Value(0)).current;
 const [manual,setManual]=useState("");
 useEffect(()=>{Animated.timing(height,{toValue:open?1:0,duration:230,easing:Easing.out(Easing.cubic),useNativeDriver:false}).start();},[open]);
 const custom=!options.includes(rate);
 return <Animated.View accessibilityElementsHidden={!open} importantForAccessibility={open?"auto":"no-hide-descendants"} pointerEvents={open?"auto":"none"}
  style={{height:height.interpolate({inputRange:[0,1],outputRange:[0,66]}),opacity:height,overflow:"hidden",backgroundColor:tone.card,borderBottomWidth:1,borderColor:tone.line}}>
  <View style={{height:66,flexDirection:"row",alignItems:"center",gap:7,paddingHorizontal:13}}>
   <Text style={{fontSize:12,color:tone.sub,marginRight:3}}>KDV</Text>
   {options.map(n=><Pressable key={n} accessibilityRole="button" accessibilityState={{selected:rate===n}} onPress={()=>{setManual("");onRate(n);}} style={[d.chip,rate===n&&d.chipOn]}><Text style={{fontSize:12,color:rate===n?"#ffffff":tone.ink}}>%{n}</Text></Pressable>)}
   {allowManual&&<TextInput accessibilityLabel="Manuel KDV oranı" value={manual} placeholder={custom?"%"+quantity(rate):"Manuel"} placeholderTextColor="#9aa0a6" keyboardType="decimal-pad" maxLength={5}
    onChangeText={v=>{setManual(v);const n=parseAmount(v);if(n>=0&&n<=100&&Math.abs(n*100-Math.round(n*100))<1e-6)onRate(n);}}
    style={[d.input,{flex:1,minHeight:36,maxWidth:100},custom&&{borderColor:tone.dark}]}/>}
  </View>
 </Animated.View>;
}
const shippingOptions=[{key:"",label:"Yok"},{key:"Ambar",label:"Ambar"},{key:"Kargo",label:"Kargo"},{key:"Nakliye",label:"Nakliye"}] as const;
const profiles=[{key:"EARSIVFATURA",label:"e-Arşiv"},{key:"TEMELFATURA",label:"Temel e-Fatura"},{key:"TICARIFATURA",label:"Ticari e-Fatura"}] as const;

export function DocumentEditor(props:Props){
 return <Modal visible animationType="slide" presentationStyle="fullScreen" onRequestClose={()=>undefined}><Editor {...props}/></Modal>;
}
function Editor({request,parties,products,storeId,token,onClose,onSaved}:Props){
 const official=request.mode==="official",purchase=!isSale(request.kind),editing=Boolean(request.id);
 const [party,setParty]=useState<RecordRow|null>(()=>parties.find(p=>String(p.id)===request.partyId)||null);
 const [date,setDate]=useState(request.date||today());
 const [lines,setLines]=useState<DraftLine[]>(()=>(request.lines||[]).map((l,i)=>({...l,key:"s"+i})));
 const [rate,setRate]=useState(()=>request.lines?.length&&request.lines.every(l=>l.taxRate===request.lines![0].taxRate)?request.lines[0].taxRate:20);
 const mixed=lines.some(l=>l.taxRate!==rate);
 const [taxOpen,setTaxOpen]=useState(false),[detailsOpen,setDetailsOpen]=useState(false);
 const [sheet,setSheet]=useState<"party"|"product"|"scan"|null>(null),[query,setQuery]=useState("");
 const [entry,setEntry]=useState<Entry|null>(null),[history,setHistory]=useState(false),[busy,setBusy]=useState(false);
 const [ship,setShip]=useState({type:"",packages:"",payer:"",amount:"",carrier:"",company:""}),[companies,setCompanies]=useState<Array<{id:number;name:string}>|null>(null);
 const [profile,setProfile]=useState<string>("EARSIVFATURA"),[note,setNote]=useState(request.note||"");
 const [recipient,setRecipient]=useState({name:"",taxId:"",taxOffice:"",city:"",district:"",address:""});
 // One key per editor: a retry after a lost connection cannot post twice.
 const requestKey=useRef(Crypto.randomUUID()),nextKey=useRef(0),dirty=useRef(false),saving=useRef(false);
 const totals=documentTotals(lines);
 const title=official?"Yeni satış faturası":(editing?"Düzenle · ":"Yeni ")+({sale:"satış siparişi",purchase:"satın alma siparişi",sale_return:"satış iadesi",purchase_return:"alış iadesi"} as const)[request.kind];
 const productById=useMemo(()=>new Map(products.map(p=>[String(p.id),p])),[products]);
 useEffect(()=>{
  if(ship.type!=="Ambar"||companies)return;
  freightCompanies().then(setCompanies).catch(e=>Alert.alert("Ambar firmaları alınamadı",(e as Error).message));
 },[ship.type,companies]);
 const close=()=>{if(busy)return;if(!dirty.current)return onClose();Alert.alert("Kaydedilmedi","Girdiğiniz bilgiler silinsin mi?",[{text:"Düzenlemeye dön",style:"cancel"},{text:"Sil ve kapat",style:"destructive",onPress:onClose}]);};
 const pickParty=(p:RecordRow)=>{
  dirty.current=true;setParty(p);setSheet(null);
  if(official)setRecipient({name:String(p.name||""),taxId:String(p.tax_number||""),taxOffice:String(p.tax_office||""),city:String(p.city||""),district:String(p.district||""),address:String(p.address||"")});
  if(official&&!(p.tax_number&&p.city&&p.district&&p.address))setDetailsOpen(true);
  if(lines.length)Alert.alert("Cari değişti","Eklenen ürünlerin fiyatları değiştirilmedi. Gerekirse kalemleri kontrol edin.");
 };
 const addProduct=()=>{if(!party){setSheet("party");return;}setQuery("");setSheet("product");};
 const scan=()=>{if(!party){Alert.alert("Önce cari seçin","Son fiyatın gelmesi için firmayı seçin.",[{text:"Tamam",onPress:()=>setSheet("party")}]);return;}setSheet("scan");};
 const pickProduct=(product:RecordRow)=>{setSheet(null);const line=lines.find(l=>l.productId===Number(product.id));setEntry(line?{product,lineKey:line.key,initial:line}:{product});};
 const scanned=(code:string)=>{
  const found=matchBarcode(products,code);
  if(found.length===1)return pickProduct(found[0]);
  setQuery(code);setSheet("product");
  if(!found.length)Alert.alert("Ürün bulunamadı",code+" barkodu hiçbir ürünle eşleşmedi.");
 };
 const saveEntry=(amount:number,price:number)=>{
  if(!entry)return;dirty.current=true;
  if(entry.lineKey)setLines(old=>old.map(l=>l.key===entry.lineKey?{...l,quantity:amount,unitPrice:price}:l));
  else setLines(old=>[...old,{key:"n"+(++nextKey.current),productId:Number(entry.product.id),quantity:amount,unitPrice:price,taxRate:rate}]);
  setEntry(null);
 };
 const applyRate=(n:number)=>{dirty.current=true;setRate(n);setLines(old=>old.map(l=>({...l,taxRate:n})));};
 const shipping=()=>{
  if(!ship.type)return undefined;
  const packageCount=Number(ship.packages);
  if(!Number.isInteger(packageCount)||packageCount<1||packageCount>999999)throw Error("Toplam koli sayısını girin.");
  if(ship.type==="Ambar"&&!ship.company)throw Error("Ambar firmasını seçin.");
  if(!ship.payer)throw Error("Nakliye ücretini kimin karşılayacağını seçin.");
  const cost=parseAmount(ship.amount);
  if(ship.payer==="company"&&!validPrice(cost))throw Error("Nakliye tutarını girin.");
  return {shippingType:ship.type,packageCount,shippingCostPayer:ship.payer,...(ship.payer==="company"?{shippingCostAmount:cost.toFixed(2)}:{}),
   ...(ship.type==="Ambar"?{freightCompanyId:Number(ship.company)}:ship.carrier.trim()?{shippingCarrierName:ship.carrier.trim()}:{})};
 };
 const save=async()=>{
  if(saving.current)return;
  if(!party){setSheet("party");return;}
  if(!lines.length)return Alert.alert("Ürün ekleyin","Kaydetmek için en az bir ürün gerekir.");
  if(!official&&!/^\d{4}-\d{2}-\d{2}$/.test(date)){setDetailsOpen(true);return Alert.alert("Tarih geçersiz","Tarihi YYYY-AA-GG biçiminde girin.");}
  saving.current=true;setBusy(true);
  try{
   if(official){
    if(!/^\d{10,11}$/.test(recipient.taxId)||recipient.name.trim().length<2||!recipient.city.trim()||!recipient.district.trim()||recipient.address.trim().length<3){setDetailsOpen(true);throw Error("Alıcının unvan, VKN/TCKN, il, ilçe ve adres bilgilerini tamamlayın.");}
    if(!request.officialMode)throw Error("Resmi fatura ortamı doğrulanamadı.");
    if(lines.some(l=>![1,10,20].includes(l.taxRate)))throw Error("Resmi faturada KDV %1, %10 veya %20 olmalı.");
    await saveOfficialDraft({requestId:requestKey.current,mode:request.officialMode,recipient,profile,note,
     lines:lines.map(l=>({name:String(productById.get(String(l.productId))?.name||"").slice(0,200),quantity:l.quantity,unitMinor:Math.round(l.unitPrice*100),vat:l.taxRate}))});
    onSaved("Fatura taslağı kaydedildi. Resmi belge gönderilmedi.");
   }else{
    const saved=await saveDocument({id:request.id,revision:request.revision,requestKey:requestKey.current,partyId:Number(party.id),kind:request.kind,date,
     lines:lines.map(({key,...l})=>l),shipping:editing?undefined:shipping()});
    onSaved(editing?"Değişiklikler kaydedildi.":"Kaydedildi. Belge no: "+saved.invoice_no);
   }
  }catch(e){Alert.alert("Kaydedilemedi",(e as Error).message);}
  finally{saving.current=false;setBusy(false);}
 };
 const field=(key:keyof typeof recipient,label:string,flex=false)=><Labeled flex={flex} label={label} value={recipient[key]} onChangeText={v=>{dirty.current=true;setRecipient(old=>({...old,[key]:v}));}}/>;
 return <SafeAreaView style={{flex:1,backgroundColor:tone.card}}>
  <View style={{flexDirection:"row",alignItems:"center",gap:12,paddingHorizontal:13,height:50,borderBottomWidth:1,borderColor:tone.line}}>
   <Pressable accessibilityRole="button" accessibilityLabel="Kapat" hitSlop={12} onPress={close}><X size={20} strokeWidth={1.5} color={tone.ink}/></Pressable>
   <Text numberOfLines={1} style={{flex:1,fontSize:16}}>{title}</Text>
   <Pressable accessibilityRole="button" accessibilityLabel="KDV oranı" accessibilityState={{expanded:taxOpen}} onPress={()=>setTaxOpen(v=>!v)}
    style={{flexDirection:"row",alignItems:"center",gap:5,paddingHorizontal:11,height:34,borderRadius:8,backgroundColor:taxOpen?tone.dark:tone.soft}}>
    <Percent size={14} strokeWidth={1.6} color={taxOpen?"#ffffff":tone.ink}/><Text style={{fontSize:12,color:taxOpen?"#ffffff":tone.ink}}>{mixed?"Karışık":quantity(rate)}</Text></Pressable>
  </View>
  <TaxDrawer open={taxOpen} rate={rate} options={official?[1,10,20]:[0,10,20]} allowManual={!official} onRate={applyRate}/>
  <KeyboardAvoidingView style={{flex:1,backgroundColor:tone.bg}} behavior={Platform.OS==="ios"?"padding":undefined}>
   <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{padding:12,gap:10,paddingBottom:30}}>
    <Pressable accessibilityRole="button" onPress={()=>setSheet("party")} style={[d.row,{borderWidth:1,borderRadius:9}]}>
     <UserRound size={17} strokeWidth={1.5} color={tone.sub}/><Text numberOfLines={1} style={{flex:1,color:party?tone.ink:tone.sub}}>{party?String(party.name):"Cari seç"}</Text><ChevronDown size={16} strokeWidth={1.5} color={tone.sub}/></Pressable>
    <Pressable accessibilityRole="button" accessibilityState={{expanded:detailsOpen}} onPress={()=>setDetailsOpen(v=>!v)} style={[d.row,{borderWidth:1,borderRadius:9}]}>
     <Text numberOfLines={1} style={{flex:1,color:tone.sub}}>{official?"Alıcı ve belge bilgileri":day(date)+(!editing&&request.kind==="sale"?" · Gönderim: "+(ship.type||"yok"):"")}</Text>
     <View style={{transform:[{rotate:detailsOpen?"180deg":"0deg"}]}}><ChevronDown size={16} strokeWidth={1.5} color={tone.sub}/></View></Pressable>
    {detailsOpen&&<View style={{backgroundColor:tone.card,borderWidth:1,borderColor:tone.line,borderRadius:9,padding:12,gap:11}}>
     {official?<>{field("name","Alıcı unvanı")}<View style={{flexDirection:"row",gap:9}}>{field("taxId","VKN / TCKN",true)}{field("taxOffice","Vergi dairesi",true)}</View>
      <View style={{flexDirection:"row",gap:9}}>{field("city","İl",true)}{field("district","İlçe",true)}</View>{field("address","Adres")}
      <Chips options={profiles} value={profile} onChange={setProfile}/><Labeled label="Not" value={note} onChangeText={setNote}/></>:<>
      <Labeled label="Tarih (YYYY-AA-GG)" value={date} onChangeText={v=>{dirty.current=true;setDate(v);}}/>
      {!editing&&request.kind==="sale"&&<><Text style={{fontSize:11,color:tone.sub}}>Gönderim</Text><Chips options={shippingOptions} value={ship.type} onChange={type=>{dirty.current=true;setShip({type,packages:"",payer:"",amount:"",carrier:"",company:""});}}/>
       {ship.type?<><Labeled numeric label="Toplam koli" value={ship.packages} onChangeText={packages=>setShip(s=>({...s,packages}))}/>
        {ship.type==="Ambar"?(companies?companies.length?<Chips options={companies.map(c=>({key:String(c.id),label:c.name}))} value={ship.company} onChange={company=>setShip(s=>({...s,company}))}/>:<Text style={{color:tone.sub}}>Kayıtlı ambar firması yok. Web panelinden ekleyin.</Text>:<ActivityIndicator color={tone.dark}/>):
         <Labeled label="Taşıyıcı firma" value={ship.carrier} onChangeText={carrier=>setShip(s=>({...s,carrier}))}/>}
        <Text style={{fontSize:11,color:tone.sub}}>Nakliye ücreti</Text>
        <Chips options={[{key:"buyer",label:"Alıcı öder"},{key:"company",label:"Biz öderiz"}] as const} value={ship.payer} onChange={payer=>setShip(s=>({...s,payer,amount:""}))}/>
        {ship.payer==="company"&&<Labeled numeric label="Nakliye tutarı (TL)" value={ship.amount} onChangeText={amount=>setShip(s=>({...s,amount}))}/>}</>:null}</>}
     </>}
    </View>}
    {!lines.length&&<View style={{flexDirection:"row",gap:8}}>
     <Pressable accessibilityRole="button" onPress={addProduct} style={[d.row,{flex:1,borderWidth:1,borderRadius:9}]}><Search size={17} strokeWidth={1.5} color={tone.sub}/><Text style={{color:tone.sub}}>Ürün ara</Text></Pressable>
     <Pressable accessibilityRole="button" accessibilityLabel="Barkod tara" onPress={scan} style={[d.button,{minHeight:46}]}><ScanBarcode size={20} strokeWidth={1.5} color={tone.ink}/></Pressable></View>}
    {lines.length>0&&<View style={{borderWidth:1,borderBottomWidth:0,borderColor:tone.line,borderRadius:9,overflow:"hidden"}}>
     {lines.map(line=>{const product=productById.get(String(line.productId));
      return <Pressable key={line.key} accessibilityRole="button" accessibilityLabel={String(product?.name||"Ürün")+" kalemini düzenle"}
       onPress={()=>product?setEntry({product,lineKey:line.key,initial:line}):Alert.alert("Ürün listede yok","Bu kalemin ürünü arşivlenmiş. Kaldırılsın mı?",[{text:"Vazgeç",style:"cancel"},{text:"Kaldır",style:"destructive",onPress:()=>{dirty.current=true;setLines(old=>old.filter(l=>l.key!==line.key));}}])}
       style={[d.row,{paddingHorizontal:8,paddingVertical:6}]}>
       {product&&<ProductThumbnail item={product} storeId={storeId} token={token} size={62}/>}
       <Text numberOfLines={1} style={{flex:1,fontSize:12}}>{String(product?.name||"Arşivli ürün #"+line.productId)}</Text>
       <Text style={{fontSize:12,color:tone.sub}}>{quantity(line.quantity)} × {money(line.unitPrice)}</Text>
       <Text style={{fontSize:12}}>{money(lineTotals(line).total)}</Text></Pressable>;})}
    </View>}
   </ScrollView>
   <View style={{backgroundColor:tone.card,borderTopWidth:1,borderColor:tone.line,padding:12,gap:10}}>
    <View style={{flexDirection:"row",justifyContent:"space-between",alignItems:"center"}}>
     <Text style={{fontSize:11,color:tone.sub}}>{lines.length} kalem · Ara {money(totals.net)} · KDV {money(totals.tax)}</Text><Text style={{fontSize:16}}>{lira(totals.total)}</Text></View>
    <View style={{flexDirection:"row",gap:9}}>
     {lines.length>0&&<><Pressable accessibilityRole="button" onPress={addProduct} style={[d.button,{flex:1,flexDirection:"row",gap:6}]}><Plus size={16} strokeWidth={1.6} color={tone.ink}/><Text>Ürün ekle</Text></Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel="Barkod tara" onPress={scan} style={d.button}><ScanBarcode size={19} strokeWidth={1.5} color={tone.ink}/></Pressable></>}
     <Button flex primary label={busy?"Kaydediliyor…":official?"Taslağı kaydet":"Kaydet"} disabled={busy||!lines.length} onPress={()=>void save()}/>
    </View>
   </View>
  </KeyboardAvoidingView>
  {sheet==="party"&&<PartyPicker parties={parties} onPick={pickParty} onClose={()=>setSheet(null)}/>}
  {sheet==="product"&&<ProductPicker products={products} initialQuery={query} storeId={storeId} token={token} onPick={pickProduct} onScan={scan} onClose={()=>setSheet(null)}/>}
  {entry&&party&&<EntrySheet key={entry.lineKey||"new"+entry.product.id} entry={entry} party={party} purchase={purchase} whole={official} storeId={storeId} token={token} onSave={saveEntry} onClose={()=>setEntry(null)} onHistory={()=>setHistory(true)}
   onRemove={entry.lineKey?()=>{dirty.current=true;setLines(old=>old.filter(l=>l.key!==entry.lineKey));setEntry(null);}:undefined}/>}
  {history&&entry&&party&&<ProductMovements product={{id:Number(entry.product.id),name:String(entry.product.name)}} party={{id:Number(party.id),name:String(party.name)}} onClose={()=>setHistory(false)}/>}
  {sheet==="scan"&&<BarcodeScanner onCode={scanned} onClose={()=>setSheet(null)}/>}
 </SafeAreaView>;
}
