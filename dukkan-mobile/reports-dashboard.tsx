import React,{useEffect,useState} from "react";
import {ActivityIndicator,Alert,Pressable,StyleSheet,View} from "react-native";
import {Text} from "./ui-text";
import {getPeriodReport,type ReportPeriod,type ReportDay} from "./remote-db";
import {exportPeriodReport,formatDate,formatMoney,totals} from "./report-export";
const labels:Record<ReportPeriod,string>={daily:"Günlük",weekly:"Haftalık",monthly:"Aylık"};
const ink="#2a2e32",blue="#3f454a",muted="#737e88",green="#3f454a",orange="#3f454a";
function ReportsDashboardContent({company,refresh}:{company:string;refresh:number}){
 const [period,setPeriod]=useState<ReportPeriod>("monthly"),[offset,setOffset]=useState(0);
 const [days,setDays]=useState<ReportDay[]>([]),[loading,setLoading]=useState(true),[error,setError]=useState(""),[exporting,setExporting]=useState(false),[retry,setRetry]=useState(0),[fallback,setFallback]=useState(false);
 useEffect(()=>{let active=true;setLoading(true);setError("");setDays([]);setFallback(false);getPeriodReport(period,offset).then(r=>{if(active){if(!Array.isArray(r.days))throw Error("Rapor verisi alınamadı.");setDays(r.days);setFallback(Boolean(r.fallback));}}).catch(e=>{if(active)setError(e instanceof Error?e.message:String(e));}).finally(()=>{if(active)setLoading(false);});return()=>{active=false;};},[period,offset,refresh,retry]);
 const t=totals(days),sales=t.sales-t.saleReturns,purchases=t.purchases-t.purchaseReturns;
 const max=days.reduce((m,d)=>Math.max(m,Math.abs(Number(d.sales)-Number(d.sale_returns)),Math.abs(Number(d.purchases)-Number(d.purchase_returns))),1);
 const barWidth=(amount:number):`${number}%`=>`${Number.isFinite(amount)&&Number.isFinite(max)?Math.min(100,Math.max(0,Math.abs(amount)/max*100)):0}%`;
 const exportPdf=async()=>{if(exporting||loading||!days.length)return;setExporting(true);try{await exportPeriodReport(company,labels[period],days);}catch(e){Alert.alert("Rapor oluşturulamadı",(e as Error).message);}finally{setExporting(false);}};
 return <View style={{gap:14}}>
  <View style={s.hero}><Text style={s.eyebrow}>FİNANSAL PERFORMANS</Text><Text style={s.heroTitle}>İşletme raporları</Text><Text style={s.heroNote}>Dönem bazında alış, satış ve iade analizi</Text>
   <View style={s.tabs}>{(["daily","weekly","monthly"] as const).map(p=><Pressable key={p} disabled={exporting} onPress={()=>{setPeriod(p);setOffset(0);}} style={[s.tab,period===p&&s.tabActive]}><Text style={{fontWeight:"700",color:period===p?ink:"#e9ebed"}}>{labels[p]}</Text></Pressable>)}</View>
  </View>
  <View style={s.card}><View style={s.nav}><Pressable accessibilityLabel="Önceki dönem" disabled={exporting||offset>=1200} onPress={()=>setOffset(v=>v+1)} style={s.arrow}><Text style={s.arrowText}>‹</Text></Pressable><View style={{flex:1,alignItems:"center"}}><Text style={s.title}>{offset===0?"Bu "+(period==="daily"?"gün":period==="weekly"?"hafta":"ay"):labels[period]+" dönem"}</Text><Text style={s.note}>{days.length?formatDate(days[0].day)+(days.length>1?" – "+formatDate(days[days.length-1].day):""):""}</Text></View><Pressable accessibilityLabel="Sonraki dönem" disabled={offset===0||exporting} onPress={()=>setOffset(v=>Math.max(0,v-1))} style={[s.arrow,offset===0&&{opacity:.35}]}><Text style={s.arrowText}>›</Text></Pressable></View></View>
  {loading?<ActivityIndicator color={blue}/>:error?<View style={s.card}><Text style={{color:"#8f4a4a"}}>{error}</Text><Pressable onPress={()=>setRetry(x=>x+1)}><Text style={{color:blue,fontWeight:"700",marginTop:10}}>Tekrar dene</Text></Pressable></View>:<>
   {fallback&&<Text style={s.note}>Uyumluluk modu: mevcut fatura kayıtlarından hesaplandı.</Text>}
   <View style={s.grid}>{[{label:"Net satış",value:formatMoney(sales),color:green},{label:"Net alış",value:formatMoney(purchases),color:blue},{label:"Satış iadeleri",value:formatMoney(t.saleReturns),color:orange},{label:"Alış iadeleri",value:formatMoney(t.purchaseReturns),color:orange},{label:"Belge sayısı",value:String(t.documents),color:ink},{label:"Arşiv belgeleri",value:String(t.archived),color:ink}].map(m=><View key={m.label} style={s.metric}><Text style={s.note}>{m.label}</Text><Text adjustsFontSizeToFit numberOfLines={1} minimumFontScale={.65} style={[s.value,{color:m.color}]}>{m.value}</Text></View>)}</View>
   <View style={s.card}><Text style={s.title}>Alış / satış karşılaştırması</Text><Text style={s.note}>İadeler düşülmüştür. Tutarlar belge toplamıdır, kâr değildir.</Text><View style={{flexDirection:"row",gap:15,marginVertical:12}}><Text style={{color:green,fontWeight:"700"}}>● Net satış</Text><Text style={{color:blue,fontWeight:"700"}}>● Net alış</Text></View>
   {days.map(d=>{const a=Number(d.sales)-Number(d.sale_returns),b=Number(d.purchases)-Number(d.purchase_returns);return <View key={d.day} style={{gap:5,marginBottom:12}}><Text style={s.note}>{formatDate(d.day)}</Text><View style={s.barRow}><View style={s.track}><View style={{height:8,borderRadius:6,backgroundColor:green,width:barWidth(a)}}/></View><Text style={s.barValue}>{formatMoney(a)}</Text></View><View style={s.barRow}><View style={s.track}><View style={{height:8,borderRadius:6,backgroundColor:blue,width:barWidth(b)}}/></View><Text style={s.barValue}>{formatMoney(b)}</Text></View></View>;})}</View>
   <Pressable disabled={exporting||!days.length} onPress={()=>void exportPdf()} style={s.export}><Text style={{color:"#fff",fontSize:15,fontWeight:"800"}}>{exporting?"PDF hazırlanıyor...":"↓ Raporu PDF olarak dışa aktar"}</Text></Pressable>
   <Text style={s.note}>Arşiv kayıtları dahil, iptal edilen faturalar hariçtir. Arşivde KDV dağılımı doğrulanmamış olabilir.</Text>
  </>}
 </View>;
}
class ReportErrorBoundary extends React.Component<{children:React.ReactNode},{failed:boolean}>{
 state={failed:false};
 static getDerivedStateFromError(){return {failed:true};}
 componentDidCatch(error:Error){console.warn("Reports dashboard render error",error.message);}
 render(){return this.state.failed?<View style={{backgroundColor:"#fff",padding:16,borderRadius:12,gap:12}}><Text style={{color:"#8f4a4a",fontWeight:"600"}}>Rapor ekranı açılamadı. Diğer işlemleriniz etkilenmedi.</Text><Pressable onPress={()=>this.setState({failed:false})}><Text style={{color:blue,fontWeight:"700"}}>Tekrar dene</Text></Pressable></View>:this.props.children;}
}
export function ReportsDashboard(props:{company:string;refresh:number}){
 return <ReportErrorBoundary><ReportsDashboardContent {...props}/></ReportErrorBoundary>;
}
const s=StyleSheet.create({hero:{backgroundColor:"#2e3135",borderRadius:18,padding:18,gap:6},eyebrow:{color:"#c1c6ca",fontSize:10,fontWeight:"800",letterSpacing:1},heroTitle:{fontSize:23,fontWeight:"800",color:"#fff"},heroNote:{fontSize:12,color:"#dee0e2"},tabs:{flexDirection:"row",backgroundColor:"#3f454a",borderRadius:12,padding:4,gap:4,marginTop:12},tab:{flex:1,paddingVertical:10,alignItems:"center",borderRadius:9},tabActive:{backgroundColor:"#fff"},card:{backgroundColor:"#fff",borderWidth:1,borderColor:"#e7e9eb",borderRadius:16,padding:15},nav:{flexDirection:"row",alignItems:"center",gap:8},arrow:{backgroundColor:"#f3f3f4",paddingHorizontal:15,paddingVertical:5,borderRadius:9},arrowText:{color:blue,fontSize:26,fontWeight:"600"},title:{fontSize:16,fontWeight:"800",color:ink},note:{fontSize:11,color:muted,lineHeight:17},grid:{flexDirection:"row",flexWrap:"wrap",gap:10},metric:{width:"48%",flexGrow:1,backgroundColor:"#fff",borderWidth:1,borderColor:"#e7e9eb",borderRadius:15,padding:14,gap:6},value:{fontSize:19,fontWeight:"800"},barRow:{flexDirection:"row",alignItems:"center",gap:9},track:{flex:1,height:8,backgroundColor:"#f1f2f3",borderRadius:6},barValue:{fontSize:11,fontWeight:"600",color:ink,minWidth:95,textAlign:"right"},export:{backgroundColor:blue,borderRadius:12,padding:15,alignItems:"center"}});
