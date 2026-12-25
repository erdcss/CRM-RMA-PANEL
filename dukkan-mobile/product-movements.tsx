import React,{useEffect,useState} from "react";
import {ActivityIndicator,View} from "react-native";
import {Text} from "./ui-text";
import {tone} from "./tone";
import {allProductMovements,partyProductMovements,type ProductSale} from "./remote-db";
import {Button,Chips,Sheet,d,day,money,quantity} from "./document-ui";

const kinds:Record<string,string>={sale:"Satış",purchase:"Alış",sale_return:"Satış iadesi",purchase_return:"Alış iadesi"};
export function ProductMovements({product,party,onClose}:{product:{id:number;name:string};party:{id:number;name:string};onClose:()=>void}){
 const [scope,setScope]=useState<"party"|"all">("party");
 const [rows,setRows]=useState<ProductSale[]>([]),[page,setPage]=useState(1),[pages,setPages]=useState(1);
 const [busy,setBusy]=useState(true),[error,setError]=useState(""),[retry,setRetry]=useState(0);
 useEffect(()=>{
  let live=true;setBusy(true);setError("");
  (scope==="party"?partyProductMovements(party.id,product.id,page):allProductMovements(product.id,page))
   .then(r=>{if(live){setRows(old=>page===1?r.rows:[...old,...r.rows]);setPages(r.totalPages);}})
   .catch(e=>{if(live)setError((e as Error).message);}).finally(()=>{if(live)setBusy(false);});
  return()=>{live=false;};
 },[scope,page,retry,party.id,product.id]);
 return <Sheet title={"Hareketler · "+product.name} onClose={onClose}>
  <Chips options={[{key:"party",label:party.name},{key:"all",label:"Tüm firmalar"}] as const} value={scope} onChange={v=>{if(v===scope)return;setRows([]);setPage(1);setScope(v);}}/>
  <View>
   {rows.map((r,i)=><View key={i} style={[d.row,{paddingHorizontal:0,minHeight:42}]}>
    <Text style={{fontSize:11,width:62,color:tone.sub}}>{day(r.sale_date)}</Text>
    <Text numberOfLines={1} style={{flex:1,fontSize:12}}>{scope==="all"?r.party_name||"—":kinds[r.kind||""]||"Hareket"}</Text>
    {scope==="all"&&<Text style={{fontSize:11,color:tone.sub}}>{kinds[r.kind||""]||""}</Text>}
    <Text style={{fontSize:12}}>{quantity(Number(r.quantity))} × {r.unit_price==null?"—":money(Number(r.unit_price))}</Text>
   </View>)}
   {!busy&&!error&&!rows.length&&<Text style={{color:tone.sub}}>{scope==="party"?"Bu firmaya ait hareket yok.":"Bu ürüne ait hareket yok."}</Text>}
  </View>
  {error?<><Text style={{color:tone.danger}}>{error}</Text><Button label="Tekrar dene" onPress={()=>setRetry(v=>v+1)}/></>:null}
  {busy?<ActivityIndicator color={tone.dark}/>:!error&&page<pages?<Button label="Daha fazla göster" onPress={()=>setPage(v=>v+1)}/>:null}
 </Sheet>;
}
