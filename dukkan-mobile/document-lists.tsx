import React,{useCallback,useEffect,useMemo,useState} from "react";
import {ActivityIndicator,Alert,FlatList,Linking,Modal,Pressable,RefreshControl,View} from "react-native";
import {ChevronLeft,ChevronRight,FileDown,Plus} from "lucide-react-native";
import {Text,TextInput} from "./ui-text";
import {tone} from "./tone";
import {today,type RecordRow} from "./local-db";
import {deliverPdf,useDocumentPdf,type PdfAction} from "./document-pdf";
import {Button,Chips,Labeled,Sheet,d,day,lira,money,quantity} from "./document-ui";
import {searchRows,shortNumber} from "./document-math";
import {b2bOrderPdf,b2bOrders,listDocuments,officialDrafts,officialInvoices,officialPdf,officialStatus,type B2BOrder,type OfficialDraft,type OfficialInvoice,type OfficialMode,type PrintKind} from "./remote-db";

const kindLabel:Record<string,string>={sale:"Satış",sale_return:"Satış iadesi",purchase:"Alış",purchase_return:"Alış iadesi"};
const cell={fontSize:12} as const;
function ListFrame<T extends Record<string,any>>({title,search,placeholder,onSearch,onNew,newLabel,rows,busy,error,onRefresh,render,header,empty}:{title:string;search:string;placeholder:string;onSearch:(v:string)=>void;onNew?:()=>void;newLabel?:string;rows:T[];busy:boolean;error:string;onRefresh:()=>void;render:(row:T)=>React.ReactElement;header?:React.ReactNode;empty:string}){
 return <View style={{flex:1}}>
  <View style={{flexDirection:"row",alignItems:"center",gap:8,padding:12,paddingBottom:9}}><Text numberOfLines={1} style={{flex:1,fontSize:16}}>{title} <Text style={{fontSize:12,color:tone.sub}}>{rows.length}</Text></Text>
   {onNew&&<Pressable accessibilityRole="button" accessibilityLabel={newLabel} onPress={onNew} style={[d.button,d.primary,{flexDirection:"row",gap:6,minHeight:36}]}><Plus size={15} strokeWidth={1.7} color="#fff"/><Text style={{fontSize:12,color:"#fff"}}>{newLabel}</Text></Pressable>}</View>
  <View style={{paddingHorizontal:12,paddingBottom:9,gap:9}}><TextInput value={search} onChangeText={onSearch} placeholder={placeholder} placeholderTextColor="#9aa0a6" autoCorrect={false} style={[d.input,{minHeight:38}]}/>{header}</View>
  {error?<View style={{paddingHorizontal:12,paddingBottom:10,gap:8}}><Text style={{color:tone.danger}}>{error}</Text><Button label="Tekrar dene" onPress={onRefresh}/></View>:null}
  <FlatList style={{flex:1,borderTopWidth:1,borderColor:tone.line}} data={rows} keyExtractor={(r,i)=>String(r.id??r.uuid??i)} renderItem={({item})=>render(item)} initialNumToRender={20} keyboardShouldPersistTaps="handled"
   refreshControl={<RefreshControl refreshing={busy&&rows.length>0} onRefresh={onRefresh} tintColor={tone.dark}/>}
   ListEmptyComponent={busy?<ActivityIndicator style={{padding:26}} color={tone.dark}/>:error?null:<Text style={{padding:24,textAlign:"center",color:tone.sub}}>{empty}</Text>}/>
 </View>;
}
/** One record per line: date, firm, number, amount. */
function Row({date,name,number,amount,onPress}:{date:string;name:string;number:string;amount:string;onPress:()=>void}){
 return <Pressable accessibilityRole="button" onPress={onPress} style={d.row}>
  <Text style={{fontSize:11,color:tone.sub,width:35}}>{day(date).slice(0,5)}</Text><Text numberOfLines={1} style={{flex:1,fontSize:12}}>{name}</Text>
  {number?<Text numberOfLines={1} style={{fontSize:11,color:tone.sub,maxWidth:76}}>{number}</Text>:null}<Text style={cell}>{amount}</Text><ChevronRight size={14} strokeWidth={1.4} color={tone.sub}/></Pressable>;
}
function Overlay({children,onClose}:{children:React.ReactNode;onClose:()=>void}){return <Modal visible transparent animationType="fade" onRequestClose={onClose}><View style={{flex:1}}>{children}</View></Modal>;}

export function SlipList({side,refresh,canEdit,canCreate,onNew,onEdit}:{side:"sales"|"purchases";refresh:number;canEdit:boolean;canCreate:boolean;onNew:(kind:"sale"|"purchase"|"sale_return"|"purchase_return")=>void;onEdit:(row:RecordRow)=>Promise<void>}){
 const main=side==="sales"?"sale" as const:"purchase" as const,back=side==="sales"?"sale_return" as const:"purchase_return" as const;
 const [rows,setRows]=useState<RecordRow[]>([]),[busy,setBusy]=useState(true),[error,setError]=useState(""),[search,setSearch]=useState(""),[kind,setKind]=useState<string>(main);
 const [open,setOpen]=useState<RecordRow|null>(null),[opening,setOpening]=useState(false);
 const load=useCallback(async()=>{setBusy(true);setError("");try{setRows(await listDocuments(side));}catch(e){setError((e as Error).message);}finally{setBusy(false);}},[side]);
 useEffect(()=>{void load();},[load,refresh]);
 const shown=useMemo(()=>searchRows(rows.filter(r=>r.kind===kind),search,["party_name","number","source_document_no"]),[rows,kind,search]);
 return <><ListFrame title={side==="sales"?"Satış Siparişleri":"Satın Alma Siparişleri"} search={search} placeholder="Firma veya belge no ara" onSearch={setSearch} rows={shown} busy={busy} error={error} onRefresh={()=>void load()} empty="Kayıt bulunamadı."
   onNew={canCreate&&(kind===main||canEdit)?()=>onNew(kind===main?main:back):undefined} newLabel={kind===main?"Yeni sipariş":"Yeni iade"}
   header={<Chips options={[{key:main as string,label:"Siparişler"},{key:back as string,label:"İadeler"}]} value={kind} onChange={setKind}/>}
   render={r=><Row date={String(r.date)} name={String(r.party_name||"Cari")} number={shortNumber(r.number)} amount={money(Number(r.total_cents)/100)} onPress={()=>setOpen(r)}/>}/>
  {open&&<SlipActions row={open} canEdit={canEdit&&open.status==="posted"} opening={opening} onClose={()=>setOpen(null)} onEdit={async()=>{setOpening(true);try{const row=open;setOpen(null);await onEdit(row);}finally{setOpening(false);}}}/>}</>;
}
export function SlipActions({row,canEdit,opening,onEdit,onClose}:{row:RecordRow;canEdit:boolean;opening:boolean;onEdit:()=>Promise<void>;onClose:()=>void}){
 const {print,busy,renderer}=useDocumentPdf();
 const [type,setType]=useState(String(row.shipping_type||"")),[packages,setPackages]=useState(row.package_count?String(row.package_count):"");
 const archive=String(row.id).startsWith("archive-"),shipment=!archive&&row.kind==="sale";
 const run=async(kind:PrintKind,action:PdfAction)=>{
  const count=packages.trim()?Number(packages):undefined;
  if(kind!=="invoice"){
   if(count!==undefined&&(!Number.isInteger(count)||count<1||count>999999)||kind==="freight"&&count===undefined)return Alert.alert("Koli sayısı gerekli","Toplam koli sayısını tam sayı olarak girin.");
   if(!type&&kind==="label")return Alert.alert("Gönderim tipi gerekli","Ambar, Kargo veya Nakliye seçin.");
  }
  try{await print(kind,String(row.id),action,{packageCount:count,shippingType:type||undefined});}catch(e){Alert.alert("Belge hazırlanamadı",(e as Error).message);}
 };
 const document=(label:string,kind:PrintKind)=><View style={{flexDirection:"row",alignItems:"center",gap:8}}><Text numberOfLines={1} style={{flex:1}}>{label}</Text><Button label="Yazdır" disabled={busy} onPress={()=>void run(kind,"print")}/><Button label="PDF" disabled={busy} onPress={()=>void run(kind,"share")}/></View>;
 return <Overlay onClose={onClose}><Sheet title={String(row.party_name||"Belge")} onClose={onClose} footer={canEdit?<Button label={opening?"Açılıyor…":"Düzenle"} primary flex disabled={busy||opening} onPress={()=>void onEdit()}/>:undefined}>
  <View style={{flexDirection:"row",justifyContent:"space-between",gap:8}}><Text numberOfLines={1} style={{color:tone.sub,fontSize:12,flex:1}}>{day(row.date)} · {String(row.number)} · {archive?"Arşiv":kindLabel[String(row.kind)]}</Text><Text>{lira(Number(row.total_cents)/100)}</Text></View>
  {document(String(row.kind).startsWith("purchase")?"Alış fişi":"Satış fişi","invoice")}
  {shipment&&<><View style={{height:1,backgroundColor:tone.line}}/><Chips options={["Ambar","Kargo","Nakliye"].map(v=>({key:v,label:v}))} value={type} onChange={setType}/>
   <Labeled numeric label="Toplam koli (yalnızca bu çıktı için)" value={packages} onChangeText={setPackages}/>{document("Ambar belgesi","freight")}{document("Kargo etiketi","label")}</>}
  {busy&&<View style={{flexDirection:"row",gap:9,alignItems:"center"}}><ActivityIndicator color={tone.dark}/><Text style={{color:tone.sub}}>Web şablonuyla hazırlanıyor…</Text></View>}
 </Sheet>{renderer}</Overlay>;
}

const monthOf=(offset:number)=>{const [y,m]=today().split("-").map(Number),first=new Date(Date.UTC(y,m-1+offset,1)),last=new Date(Date.UTC(y,m+offset,0));return {start:first.toISOString().slice(0,10),end:last.toISOString().slice(0,10),label:first.toLocaleDateString("tr-TR",{month:"long",year:"numeric",timeZone:"UTC"})};};
export function OfficialList({side,refresh,onNew}:{side:"sales"|"purchases";refresh:number;onNew:(mode:OfficialMode)=>void}){
 const direction=side==="sales"?"OUT" as const:"IN" as const;
 const [offset,setOffset]=useState(0),[mode,setMode]=useState<OfficialMode|null>(null),[rows,setRows]=useState<OfficialInvoice[]>([]),[drafts,setDrafts]=useState<OfficialDraft[]>([]);
 const [view,setView]=useState<"issued"|"drafts">("issued"),[busy,setBusy]=useState(true),[error,setError]=useState(""),[search,setSearch]=useState(""),[limited,setLimited]=useState(false),[open,setOpen]=useState<OfficialInvoice|null>(null),[fetching,setFetching]=useState(false),[retry,setRetry]=useState(0);
 const month=useMemo(()=>monthOf(offset),[offset]);
 useEffect(()=>{
  let live=true;setBusy(true);setError("");setRows([]);setLimited(false);
  void (async()=>{
   try{
    const status=await officialStatus();if(!live)return;setMode(status.mode);
    if(side==="sales"){const saved=await officialDrafts();if(!live)return;setDrafts(saved);}
    if(!status.configured)throw Error("EDM bağlantısı web panelinde tanımlı değil.");
    const result=await officialInvoices(direction,month.start,month.end,status.mode);
    if(live){setRows(result.rows);setLimited(result.limitReached);}
   }catch(e){if(live)setError((e as Error).message);}finally{if(live)setBusy(false);}
  })();
  return()=>{live=false;};
 },[side,month.start,refresh,retry]);
 const load=()=>setRetry(v=>v+1);
 const pdf=async(action:PdfAction)=>{if(!open||!mode||fetching)return;setFetching(true);try{await deliverPdf(await officialPdf(open,direction,mode),"Fatura-"+(open.number||open.uuid)+".pdf",action);}catch(e){Alert.alert("Fatura açılamadı",(e as Error).message);}finally{setFetching(false);}};
 const firm=(r:OfficialInvoice)=>side==="sales"?r.customer:r.supplier;
 const nav=<View style={{gap:9}}>{side==="sales"&&<Chips options={[{key:"issued",label:"Resmi faturalar"},{key:"drafts",label:"Taslaklar"}] as const} value={view} onChange={setView}/>}
  {view==="issued"&&<View style={{flexDirection:"row",alignItems:"center",justifyContent:"space-between"}}><Pressable accessibilityRole="button" accessibilityLabel="Önceki ay" disabled={busy} hitSlop={10} onPress={()=>setOffset(v=>v-1)}><ChevronLeft size={19} strokeWidth={1.5} color={tone.ink}/></Pressable><Text>{month.label}</Text>
   <Pressable accessibilityRole="button" accessibilityLabel="Sonraki ay" disabled={busy||offset>=0} hitSlop={10} onPress={()=>setOffset(v=>v+1)}><ChevronRight size={19} strokeWidth={1.5} color={offset>=0?tone.line:tone.ink}/></Pressable></View>}
  {limited&&view==="issued"&&<Text style={{fontSize:11,color:tone.danger}}>Liste üst sınıra ulaştı; bu ayın tüm faturaları görünmüyor olabilir.</Text>}</View>;
 const common={title:side==="sales"?"Satış Faturaları":"Satın Alma Faturaları",search,placeholder:"Firma veya fatura no ara",onSearch:setSearch,busy,error,onRefresh:load,header:nav,onNew:side==="sales"&&mode?()=>onNew(mode):undefined,newLabel:"Yeni fatura"};
 return <>{view==="drafts"?<ListFrame {...common} rows={searchRows(drafts,search,["recipient"])} empty="Taslak yok." render={r=><Row date={r.created_at} name={r.recipient} number="Taslak" amount={money(Number(r.total_minor)/100)} onPress={()=>Alert.alert(r.recipient,"Gönderilmemiş taslak · "+lira(Number(r.total_minor)/100)+"\n\nResmi gönderim web panelinden yapılır.")}/>}/>:
   <ListFrame {...common} rows={searchRows(rows,search,["supplier","customer","number"])} empty="Bu ayda resmi fatura yok." render={r=><Row date={r.issueDate} name={firm(r)||"—"} number={r.number.slice(-6)} amount={Number.isFinite(Number(r.amount))?money(Number(r.amount)):r.amount} onPress={()=>setOpen(r)}/>}/>}
  {open&&<Overlay onClose={()=>setOpen(null)}><Sheet title={firm(open)||"Fatura"} onClose={()=>setOpen(null)} footer={<><Button flex label="Yazdır" disabled={fetching} onPress={()=>void pdf("print")}/><Button flex primary label={fetching?"Hazırlanıyor…":"PDF"} disabled={fetching} onPress={()=>void pdf("share")}/></>}>
   {([["Fatura no",open.number||"—"],["Tarih",day(open.issueDate)],["Tutar",open.amount+" "+open.currency],["Tür",[open.type,open.profile].filter(Boolean).join(" · ")],["Durum",open.status||"—"]] as const).map(([label,value])=><View key={label} style={{flexDirection:"row",gap:12}}><Text style={{width:78,color:tone.sub}}>{label}</Text><Text style={{flex:1}}>{value}</Text></View>)}
  </Sheet></Overlay>}</>;
}

const stage:Record<string,string>={pending:"Bekliyor",approved:"Onaylandı",preparing:"Hazırlanıyor",ready:"Hazır",shipped:"Kargoda",delivered:"Teslim edildi",completed:"Tamamlandı",cancelled:"İptal",canceled:"İptal",new:"Yeni",paid:"Ödendi"};
const stageOf=(o:B2BOrder)=>{const v=String(o.fulfillment_status||o.status||"");return stage[v.toLowerCase()]||v||"—";};
const buyer=(o:B2BOrder)=>String(o.billing_details?.companyName||o.customer_email||"B2B müşteri");
export function B2BOrderList({refresh}:{refresh:number}){
 const [rows,setRows]=useState<B2BOrder[]>([]),[busy,setBusy]=useState(true),[error,setError]=useState(""),[search,setSearch]=useState(""),[open,setOpen]=useState<B2BOrder|null>(null),[pdf,setPdf]=useState(false);
 const load=useCallback(async()=>{setBusy(true);setError("");try{setRows(await b2bOrders());}catch(e){setError((e as Error).message);}finally{setBusy(false);}},[]);
 useEffect(()=>{void load();},[load,refresh]);
 const shown=useMemo(()=>searchRows(rows.map(r=>({...r,buyer:buyer(r)})),search,["buyer","order_number"]),[rows,search]);
 return <><ListFrame title="Siparişler" search={search} placeholder="Firma veya sipariş no ara" onSearch={setSearch} rows={shown} busy={busy} error={error} onRefresh={()=>void load()} empty="Çalışkan B2B siparişi yok." header={<Text style={{fontSize:11,color:tone.sub}}>Çalışkan B2B'den gelen siparişler</Text>}
   render={r=><Row date={r.created_at} name={r.buyer} number={stageOf(r)} amount={money(Number(r.total_amount))} onPress={()=>setOpen(r)}/>}/>
  {open&&<Overlay onClose={()=>setOpen(null)}><Sheet title={buyer(open)} onClose={()=>setOpen(null)} footer={<Pressable accessibilityRole="button" disabled={pdf} onPress={async()=>{setPdf(true);try{await Linking.openURL(await b2bOrderPdf(open.id));}catch(e){Alert.alert("PDF açılamadı",(e as Error).message);}finally{setPdf(false);}}} style={[d.button,d.primary,{flex:1,flexDirection:"row",gap:7}]}><FileDown size={16} strokeWidth={1.5} color="#fff"/><Text style={{color:"#fff"}}>{pdf?"Hazırlanıyor…":"Sipariş PDF"}</Text></Pressable>}>
   <View style={{flexDirection:"row",justifyContent:"space-between",gap:8}}><Text numberOfLines={1} style={{flex:1,fontSize:12,color:tone.sub}}>{day(open.created_at)} · {open.order_number||open.id} · {stageOf(open)}</Text><Text>{lira(Number(open.total_amount))}</Text></View>
   <View>{(open.items||[]).map((item:any,i:number)=><View key={i} style={[d.row,{paddingHorizontal:0,minHeight:38}]}><Text numberOfLines={1} style={{flex:1,fontSize:12}}>{String(item.name||item.title||"Ürün")}</Text><Text style={{fontSize:12,color:tone.sub}}>{quantity(Number(item.totalUnits??item.total_units??item.quantity??item.qty)||0)} adet</Text><Text style={cell}>{money(Number(item.total??item.totalPrice)||0)}</Text></View>)}</View>
  </Sheet></Overlay>}</>;
}
