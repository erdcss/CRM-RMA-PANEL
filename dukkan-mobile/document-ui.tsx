import React from "react";
import {KeyboardAvoidingView,Platform,Pressable,ScrollView,StyleSheet,View} from "react-native";
import {X} from "lucide-react-native";
import {Text,TextInput} from "./ui-text";
import {tone} from "./tone";

export const money=(n:number)=>n.toLocaleString("tr-TR",{minimumFractionDigits:2,maximumFractionDigits:2});
export const lira=(n:number)=>"₺"+money(n);
export const quantity=(n:number)=>n.toLocaleString("tr-TR",{maximumFractionDigits:3});
export const day=(v:unknown)=>{const s=String(v??"").slice(0,10);return /^\d{4}-\d{2}-\d{2}$/.test(s)?s.split("-").reverse().join("."):"—";};
export function Button({label,onPress,primary,disabled,flex,danger}:{label:string;onPress:()=>void;primary?:boolean;disabled?:boolean;flex?:boolean;danger?:boolean}){
 return <Pressable accessibilityRole="button" accessibilityState={{disabled}} disabled={disabled} onPress={onPress}
  style={[d.button,primary&&d.primary,flex&&{flex:1},disabled&&{opacity:.45}]}><Text numberOfLines={1} style={{color:primary?"#ffffff":danger?tone.danger:tone.ink}}>{label}</Text></Pressable>;
}
export function Chips<T extends string>({options,value,onChange}:{options:readonly {key:T;label:string}[];value:string;onChange:(v:T)=>void}){
 return <View style={d.chips}>{options.map(o=><Pressable key={o.key} accessibilityRole="button" accessibilityState={{selected:value===o.key}} onPress={()=>onChange(o.key)} style={[d.chip,value===o.key&&d.chipOn]}><Text style={{fontSize:12,color:value===o.key?"#ffffff":tone.ink}}>{o.label}</Text></Pressable>)}</View>;
}
export function Labeled({label,value,onChangeText,numeric,flex,placeholder,readOnly,focus}:{label:string;value:string;onChangeText?:(v:string)=>void;numeric?:boolean;flex?:boolean;placeholder?:string;readOnly?:boolean;focus?:boolean}){
 return <View style={flex?{flex:1,minWidth:0}:undefined}><Text style={d.label}>{label}</Text>
  {readOnly?<View style={[d.input,{backgroundColor:tone.soft}]}><Text numberOfLines={1}>{value}</Text></View>:
  <TextInput accessibilityLabel={label} value={value} onChangeText={onChangeText} placeholder={placeholder} placeholderTextColor="#9aa0a6" autoFocus={focus} selectTextOnFocus={numeric}
   keyboardType={numeric?"decimal-pad":"default"} style={d.input}/>}</View>;
}
/** In-screen sheet. A second native Modal cannot open over the editor on iOS. */
export function Sheet({title,onClose,children,scroll=true,footer}:{title:string;onClose:()=>void;children:React.ReactNode;scroll?:boolean;footer?:React.ReactNode}){
 return <KeyboardAvoidingView behavior={Platform.OS==="ios"?"padding":undefined} style={d.overlay}>
  <Pressable accessibilityLabel="Pencereyi kapat" style={{flex:1,minHeight:40}} onPress={onClose}/>
  <View style={d.sheet}><View style={d.sheetHead}><Text numberOfLines={1} style={{flex:1,fontSize:16}}>{title}</Text>
   <Pressable accessibilityRole="button" accessibilityLabel="Kapat" hitSlop={12} onPress={onClose}><X size={19} strokeWidth={1.5} color={tone.sub}/></Pressable></View>
   {scroll?<ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{padding:15,gap:12}}>{children}</ScrollView>:<View style={{flexShrink:1,padding:15,gap:10}}>{children}</View>}
   {footer?<View style={d.sheetFoot}>{footer}</View>:null}
  </View>
 </KeyboardAvoidingView>;
}
export const d=StyleSheet.create({
 button:{minHeight:42,paddingHorizontal:14,borderRadius:9,borderWidth:1,borderColor:tone.line,backgroundColor:tone.card,alignItems:"center",justifyContent:"center"},
 primary:{backgroundColor:tone.dark,borderColor:tone.dark},
 chips:{flexDirection:"row",flexWrap:"wrap",gap:7},
 chip:{paddingHorizontal:12,minHeight:36,justifyContent:"center",borderRadius:8,backgroundColor:tone.soft},
 chipOn:{backgroundColor:tone.dark},
 label:{fontSize:11,color:tone.sub,marginBottom:5},
 input:{minHeight:42,borderWidth:1,borderColor:tone.line,borderRadius:9,paddingHorizontal:11,color:tone.ink,backgroundColor:tone.card,justifyContent:"center"},
 overlay:{position:"absolute",top:0,right:0,bottom:0,left:0,backgroundColor:tone.overlay,justifyContent:"flex-end"},
 sheet:{backgroundColor:tone.card,borderTopLeftRadius:16,borderTopRightRadius:16,maxHeight:"88%",overflow:"hidden"},
 sheetHead:{flexDirection:"row",alignItems:"center",gap:10,padding:15,borderBottomWidth:1,borderColor:tone.line},
 sheetFoot:{flexDirection:"row",gap:9,padding:13,paddingBottom:26,borderTopWidth:1,borderColor:tone.line},
 row:{flexDirection:"row",alignItems:"center",gap:9,minHeight:46,paddingHorizontal:11,borderBottomWidth:1,borderColor:tone.line,backgroundColor:tone.card}
});
