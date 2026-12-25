import React,{useCallback,useEffect,useState} from "react";
import {ActivityIndicator,Alert,Keyboard,KeyboardAvoidingView,Platform,FlatList,Modal,Pressable,SafeAreaView,StyleSheet,View} from "react-native";
import {TextInput,Text} from "./ui-text";
import {ChevronDown,ChevronUp,X} from "lucide-react-native";
import {exportCariStatement} from "./report-export";
import * as Crypto from "expo-crypto";
import {today,type RecordRow} from "./local-db";
import {getCariStatement,postCariPayment,type CariMovement} from "./remote-db";

type Party={id:number|string;name:string;code?:string|null;source_cari_no?:string|null;balance?:number|string};
type Props={party:Party|null;onClose:()=>void;banks:RecordRow[];onChanged:()=>void;};
const ink="#2e3236",muted="#7c858f",border="#eaeced";
const money=(v:unknown)=>Number(v||0).toLocaleString("tr-TR",{style:"currency",currency:"TRY"});
const date=(v:unknown)=>{
 const str=String(v||"").slice(0,10);
 return /^\d{4}-\d{2}-\d{2}$/.test(str)?str.slice(8,10)+"."+str.slice(5,7)+"."+str.slice(0,4):"—";
};
const nameFor=(row:CariMovement)=>
 row.invoice_no?"Fatura "+row.invoice_no:
 row.document_no?"Belge "+row.document_no:
 row.payment_direction==="collection"?"Tahsilat":
 row.payment_direction==="payment"?"Ödeme":
 row.archived_kind==="opening"?"Açılış":row.description||"Cari hareket";

export function CariMovements({party,onClose,banks,onChanged}:Props){
 const [items,setItems]=useState<CariMovement[]>([]);
 const [next,setNext]=useState<number|null>(null);
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState("");
 const [expanded,setExpanded]=useState<string|null>(null);
 const [retry,setRetry]=useState(0);
 const partyId=Number(party?.id);
 const [form,setForm]=useState<"collection"|"payment"|null>(null);
 const [method,setMethod]=useState<"cash"|"bank"|"card">("cash");
 const [amount,setAmount]=useState("");
 const [note,setNote]=useState("");
 const [paidOn,setPaidOn]=useState(today());
 const [bankId,setBankId]=useState("");
 const [saving,setSaving]=useState(false);
 const [exporting,setExporting]=useState(false);
 const exportStatement=async(mode:"standard"|"detailed")=>{if(exporting||saving||!party)return;setExporting(true);try{await exportCariStatement(Number(party.id),mode);}catch(e){Alert.alert("Ekstre hazırlanamadı",(e as Error).message);}finally{setExporting(false);}};
 const [requestKey,setRequestKey]=useState("");
 const saveLock=React.useRef(false);
 useEffect(()=>{setForm(null);},[partyId]);
 const start=(direction:"collection"|"payment",card=false)=>{
  if(saveLock.current)return;
  setForm(direction);setMethod(card?"card":"cash");setAmount("");setNote("");setPaidOn(today());setBankId("");setRequestKey(Crypto.randomUUID());
 };
 const save=async()=>{
  if(!form||saveLock.current)return;
  const parsed=Number(amount.trim().replace(",","."));
  if(!Number.isFinite(parsed)||parsed<=0||Math.abs(parsed*100-Math.round(parsed*100))>0.00001)return Alert.alert("Geçersiz tutar","Pozitif ve en fazla iki ondalık basamaklı tutar girin.");
  if(method==="bank"&&!bankId)return Alert.alert("Banka seçiniz");
  if(!/^\d{4}-\d{2}-\d{2}$/.test(paidOn))return Alert.alert("Geçersiz tarih","YYYY-AA-GG biçiminde tarih giriniz.");
  saveLock.current=true;setSaving(true);Keyboard.dismiss();
  try{
   await postCariPayment(partyId,{direction:form,method,bankId:method==="bank"?Number(bankId):undefined,amount:parsed,date:paidOn,note,requestKey});
   setForm(null);setRetry(v=>v+1);onChanged();
   Alert.alert("Başarılı","Cari hareketi kaydedildi.");
  }catch(err){Alert.alert("İşlem kaydedilemedi",(err as Error).message);}
  finally{saveLock.current=false;setSaving(false);}
 };

 useEffect(()=>{
  if(!party||!Number.isSafeInteger(partyId)||partyId<=0)return;
  let live=true;
  setItems([]);setNext(null);setError("");setExpanded(null);setBusy(true);
  void getCariStatement(partyId).then(result=>{
   if(!live)return;
   setItems(result.entries);setNext(result.nextOffset);
  }).catch(err=>{if(live)setError((err as Error).message);})
   .finally(()=>{if(live)setBusy(false);});
  return ()=>{live=false;};
 },[partyId,retry,Boolean(party)]);
 const more=useCallback(async()=>{
  if(busy||next===null||!party)return;
  setBusy(true);setError("");
  try{
   const result=await getCariStatement(partyId,next);
   setItems(prev=>[...prev,...result.entries.filter(e=>!prev.some(p=>String(p.id)===String(e.id)))]);
   setNext(result.nextOffset);
  }catch(err){setError((err as Error).message);}finally{setBusy(false);}
 },[busy,next,partyId,party]);
 const render=({item}:{item:CariMovement})=>{
  const key=String(item.id),opened=expanded===key;
  const debit=Number(item.debit||0),credit=Number(item.credit||0);
  const lines=item.invoice_lines||[];
  return <Pressable accessibilityRole="button" accessibilityLabel={nameFor(item)+" ayrıntılarını göster"}
   onPress={()=>setExpanded(opened?null:key)} style={styles.entry}>
   <View style={styles.entryHeading}>
    <View style={{flex:1,minWidth:0}}>
     <Text style={styles.entryTitle} numberOfLines={2}>{nameFor(item)}</Text>
     <Text style={styles.entryDate}>{date(item.document_date||item.created_at)}</Text>
    </View>
    {opened?<ChevronUp size={16} color={muted}/>:<ChevronDown size={16} color={muted}/>}
   </View>
   <View style={styles.amountRow}>
    {debit!==0&&<Text style={styles.debit}>Borç {money(debit)}</Text>}
    {credit!==0&&<Text style={styles.credit}>Alacak {money(credit)}</Text>}
   </View>
   <Text style={styles.balance}>İşlem sonrası bakiye: {money(item.running_balance)}</Text>
   {opened&&<View style={styles.detail}>
     {item.description?<Text style={styles.description}>{item.description}</Text>:null}
     {item.due_date?<Text style={styles.description}>Vade: {date(item.due_date)}</Text>:null}
     {lines.map((line,i)=><View key={i} style={styles.line}>
       <Text style={[styles.description,{flex:1}]} numberOfLines={3}>{line.product_name}</Text>
       <Text style={styles.description}>{String(line.quantity)} {line.unit||""}</Text>
       <Text style={styles.description}>{money(line.line_total)}</Text>
     </View>)}
   </View>}
  </Pressable>;
 };
 return <Modal visible={Boolean(party)} animationType="slide" onRequestClose={()=>{if(!saving&&!exporting)onClose();}}
   presentationStyle="pageSheet">
  <SafeAreaView style={styles.safe}>
   <View style={styles.header}>
    <View style={{flex:1,minWidth:0}}>
     <Text style={styles.eyebrow}>CARİ HESAP HAREKETLERİ</Text>
     <Text style={styles.title} numberOfLines={2}>{party?.name||"Cari hesap"}</Text>
     <Text style={styles.subtitle}>{party?.source_cari_no||party?.code||"Mağaza cari kartı"}</Text>
    </View>
    <Pressable accessibilityRole="button" accessibilityLabel="Cari hareketlerini kapat"
      disabled={saving||exporting} onPress={onClose} style={styles.close}><X size={20} color={ink}/></Pressable>
   </View>
   <View style={styles.summary}>
    <Text style={styles.summaryLabel}>Güncel bakiye</Text>
    <Text style={styles.summaryNumber}>{money(items.length?items[0].running_balance:Number(party?.balance||0)/100)}</Text>
    <Text style={styles.summaryInfo}>Son işlemler üstte · {items.length} hareket görüntüleniyor</Text>
   </View>
   <View style={{flexDirection:"row",gap:7,paddingHorizontal:14,paddingTop:12}}>
    {([{label:"Tahsilat",direction:"collection",color:"#3f454a"},{label:"Ödeme",direction:"payment",color:"#8f4a4a"},{label:"Kredi Kartı",direction:"collection",color:"#3f454a"}] as const).map(x=><Pressable key={x.label} disabled={saving} onPress={()=>start(x.direction,x.label==="Kredi Kartı")} style={{flex:1,paddingVertical:13,alignItems:"center",borderRadius:10,backgroundColor:x.color}}><Text style={{color:"#fff",fontWeight:"700",fontSize:12}}>{x.label}</Text></Pressable>)}
   </View>
   <View style={{marginHorizontal:14,marginTop:10,padding:12,borderRadius:12,backgroundColor:"#f1f2f3"}}>
    <Text style={{fontWeight:"800",color:ink,marginBottom:8}}>Cari ekstre dışa aktar</Text>
    <View style={{flexDirection:"row",gap:8}}>
      <Pressable disabled={exporting||saving} style={[styles.choice,{backgroundColor:"#fff"}]} onPress={()=>void exportStatement("standard")}><Text style={{color:"#3f454a",fontWeight:"700"}}>↓ Standart PDF</Text><Text style={styles.summaryLabel}>Yalnızca hareketler</Text></Pressable>
      <Pressable disabled={exporting||saving} style={[styles.choice,{backgroundColor:"#fff"}]} onPress={()=>void exportStatement("detailed")}><Text style={{color:"#3f454a",fontWeight:"700"}}>↓ Detaylı PDF</Text><Text style={styles.summaryLabel}>Fatura kalemleri dahil</Text></Pressable>
    </View>{exporting&&<Text style={styles.summaryInfo}>Ekstre hazırlanıyor...</Text>}
   </View>
   {error?<View style={styles.message}>
    <Text style={styles.error}>{error}</Text>
    <Pressable onPress={()=>{if(items.length===0)setRetry(v=>v+1);else void more();}}
      style={styles.tryAgain}><Text style={styles.retryText}>Tekrar dene</Text></Pressable>
   </View>:null}
   <KeyboardAvoidingView style={{flex:1}} behavior={Platform.OS==="ios"?"padding":undefined}>
   <FlatList ListHeaderComponent={form?<View style={[styles.entry,{gap:9}]}>
    <Text style={{fontWeight:"700",fontSize:17,color:ink}}>{form==="collection"?"Tahsilat Al":"Ödeme Yap"}</Text>
    <View style={{flexDirection:"row",gap:6}}>{(["collection","payment"] as const).map(d=><Pressable key={d} disabled={saving} onPress={()=>setForm(d)} style={[styles.choice,form===d?styles.choiceActive:null]}><Text style={{color:form===d?"#fff":ink,fontWeight:"600"}}>{d==="collection"?"Tahsilat":"Ödeme"}</Text></Pressable>)}</View>
    <View style={{flexDirection:"row",gap:6}}>{(["cash","bank","card"] as const).map(m=><Pressable key={m} disabled={saving} onPress={()=>setMethod(m)} style={[styles.choice,method===m?styles.choiceActive:null]}><Text style={{color:method===m?"#fff":ink,fontWeight:"600",fontSize:12}}>{m==="cash"?"Nakit":m==="bank"?"Havale/EFT":"Kredi kartı"}</Text></Pressable>)}</View>
    {method==="bank"&&<View style={{gap:5}}>{banks.map(b=><Pressable key={String(b.id)} disabled={saving} onPress={()=>setBankId(String(b.id))} style={[styles.choice,bankId===String(b.id)?styles.choiceActive:null]}><Text style={{color:bankId===String(b.id)?"#fff":ink}}>{String(b.name)}</Text></Pressable>)}{!banks.length&&<Text style={styles.description}>Önce banka hesabı ekleyiniz.</Text>}</View>}
    {method==="card"&&<Text style={styles.description}>Gerçekleşmiş kart işlemini kaydeder; karttan çekim yapmaz.</Text>}
    <Text style={styles.summaryLabel}>Tutar (TL)</Text><TextInput editable={!saving} style={styles.input} keyboardType="decimal-pad" value={amount} onChangeText={setAmount} placeholder="0,00"/>
    <Text style={styles.summaryLabel}>Tarih</Text><TextInput editable={!saving} style={styles.input} value={paidOn} onChangeText={setPaidOn} returnKeyType="done" onSubmitEditing={()=>Keyboard.dismiss()}/>
    <TextInput editable={!saving} style={styles.input} value={note} onChangeText={setNote} placeholder="Açıklama (isteğe bağlı)" maxLength={500} returnKeyType="done" onSubmitEditing={()=>Keyboard.dismiss()}/>
    <View style={{flexDirection:"row",gap:8}}><Pressable disabled={saving} style={styles.choice} onPress={()=>{Keyboard.dismiss();setForm(null);}}><Text style={{color:ink}}>Vazgeç</Text></Pressable><Pressable disabled={saving} style={[styles.choice,styles.choiceActive]} onPress={()=>void save()}><Text style={{color:"#fff",fontWeight:"700"}}>{saving?"Kaydediliyor...":"Kaydet"}</Text></Pressable></View>
   </View>:null} data={items} keyExtractor={item=>String(item.id)} renderItem={render}
     contentContainerStyle={styles.list} keyboardShouldPersistTaps="handled"
     ListEmptyComponent={!busy&&!error?<View style={styles.empty}>
       <Text style={styles.description}>Bu cari hesaba ait işlem bulunmuyor.</Text>
      </View>:null}
     ListFooterComponent={<View style={{paddingVertical:14}}>
       {busy?<ActivityIndicator color="#3f454a"/>:
        next!==null?<Pressable accessibilityRole="button" style={styles.more} onPress={()=>void more()}>
          <Text style={styles.moreText}>Daha fazla işlem yükle</Text>
        </Pressable>:null}
     </View>}
   />
   </KeyboardAvoidingView>
  </SafeAreaView>
 </Modal>;
}
const styles=StyleSheet.create({
 input:{borderWidth:1,borderColor:"#dcdfe2",borderRadius:10,padding:12,color:ink,fontSize:15},
 choice:{flexGrow:1,alignItems:"center",padding:11,borderRadius:9,backgroundColor:"#f1f2f3"},
 choiceActive:{backgroundColor:"#3f454a"},
 safe:{flex:1,backgroundColor:"#f6f8fb"},
 header:{paddingHorizontal:17,paddingTop:17,paddingBottom:14,flexDirection:"row",alignItems:"center",gap:12,backgroundColor:"#fff"},
 eyebrow:{fontSize:10,fontWeight:"400",color:muted,letterSpacing:0},
 title:{fontSize:21,fontWeight:"800",color:ink,marginTop:4},
 subtitle:{fontSize:12,fontWeight:"400",color:muted,marginTop:4},
 close:{backgroundColor:"#f1f2f4",padding:10,borderRadius:12},
 summary:{backgroundColor:"#fff",marginHorizontal:14,marginTop:12,padding:15,borderWidth:1,borderColor:border,borderRadius:15},
 summaryLabel:{fontSize:12,fontWeight:"400",color:muted},
 summaryNumber:{fontSize:26,fontWeight:"800",color:ink,marginTop:4},
 summaryInfo:{fontSize:11,fontWeight:"400",color:muted,marginTop:5},
 list:{padding:14,paddingBottom:30,flexGrow:1},
 entry:{backgroundColor:"#fff",padding:14,borderWidth:1,borderColor:border,borderRadius:13,marginBottom:9},
 entryHeading:{flexDirection:"row",alignItems:"center",gap:8},
 entryTitle:{fontSize:13,fontWeight:"500",color:ink},
 entryDate:{fontSize:11,fontWeight:"400",color:muted,marginTop:4},
 amountRow:{flexDirection:"row",flexWrap:"wrap",gap:11,marginTop:9},
 debit:{fontSize:12,fontWeight:"500",color:"#8f4a4a"},
 credit:{fontSize:12,fontWeight:"500",color:"#3f454a"},
 balance:{fontSize:11,fontWeight:"400",color:muted,marginTop:6},
 detail:{marginTop:10,paddingTop:11,borderTopWidth:1,borderTopColor:border,gap:8},
 description:{fontSize:11,fontWeight:"400",color:"#4c535a",lineHeight:17},
 line:{flexDirection:"row",alignItems:"flex-start",flexWrap:"wrap",gap:8},
 message:{paddingHorizontal:17,paddingVertical:10},
 error:{color:"#8f4a4a",fontSize:12,fontWeight:"400"},
 tryAgain:{marginTop:8,alignSelf:"flex-start",backgroundColor:"#eeeff0",padding:10,borderRadius:8},
 retryText:{fontSize:12,fontWeight:"500",color:"#3f454a"},
 empty:{padding:22,alignItems:"center"},
 more:{backgroundColor:"#edeeef",borderRadius:12,alignItems:"center",padding:12},
 moreText:{color:"#3f454a",fontSize:12,fontWeight:"500"}
});
