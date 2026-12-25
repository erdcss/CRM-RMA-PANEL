import React,{useCallback,useRef,useState} from "react";
import {View} from "react-native";
import {WebView} from "react-native-webview";
import * as FileSystem from "expo-file-system/legacy";
import * as Sharing from "expo-sharing";
import * as Print from "expo-print";
import {printData,type PrintKind} from "./remote-db";

const ORIGIN="https://admin.ecalisgan.com",PAGE=ORIGIN+"/dukkan-belge";
export type PdfAction="share"|"print";
export async function deliverPdf(base64:string,name:string,action:PdfAction){
 if(!base64.startsWith("JVBER"))throw Error("Geçerli bir PDF alınamadı.");
 const uri=FileSystem.cacheDirectory+name.replace(/[^a-zA-Z0-9._-]/g,"");
 await FileSystem.writeAsStringAsync(uri,base64,{encoding:FileSystem.EncodingType.Base64});
 if(action==="print"){
  try{await Print.printAsync({uri});}catch(e){if(!/did not complete|cancel/i.test((e as Error).message))throw e;}
  return;
 }
 if(!await Sharing.isAvailableAsync())throw Error("Bu cihazda PDF paylaşımı desteklenmiyor.");
 await Sharing.shareAsync(uri,{UTI:"com.adobe.pdf",mimeType:"application/pdf"});
}
type Job={id:number;request:unknown;resolve:(v:{base64:string;name:string})=>void;reject:(e:Error)=>void;timer:ReturnType<typeof setTimeout>};

/** Draws documents on the web panel's page, so a template changed on the web
 * is used by the very next document without a new app version. */
export function useDocumentPdf(){
 const [job,setJob]=useState<Job|null>(null);
 const [busy,setBusy]=useState(false);
 const view=useRef<WebView>(null),lock=useRef(false),counter=useRef(0);
 const print=useCallback(async(type:PrintKind,id:string,action:PdfAction,override?:{packageCount?:number;shippingType?:string})=>{
  if(lock.current)return;
  lock.current=true;setBusy(true);
  try{
   const data=await printData(type,id,override);
   const result=await new Promise<{base64:string;name:string}>((resolve,reject)=>{
    const timer=setTimeout(()=>reject(Error("Şablon sayfası yanıt vermedi. Bağlantınızı kontrol edip tekrar deneyin.")),45000);
    setJob({id:++counter.current,request:{type,data},resolve,reject,timer});
   }).finally(()=>setJob(old=>{if(old)clearTimeout(old.timer);return null;}));
   await deliverPdf(result.base64,result.name,action);
  }finally{lock.current=false;setBusy(false);}
 },[]);
 const renderer=job?<View pointerEvents="none" style={{position:"absolute",width:2,height:2,left:-20,top:0,opacity:0}}>
  <WebView key={job.id} ref={view} source={{uri:PAGE}} incognito javaScriptEnabled originWhitelist={[ORIGIN]}
   onShouldStartLoadWithRequest={e=>e.url===PAGE||e.url==="about:blank"}
   onError={()=>job.reject(Error("Şablon sayfasına bağlanılamadı."))}
   onHttpError={e=>{if(e.nativeEvent.url===PAGE)job.reject(Error("Şablon sayfası açılamadı ("+e.nativeEvent.statusCode+")."));}}
   onMessage={event=>{
    if(!event.nativeEvent.url.startsWith(PAGE))return;
    let message:any;try{message=JSON.parse(event.nativeEvent.data);}catch{return;}
    if(message.type==="ready"){
     // Escape separators that are valid in JSON but not in older script engines.
     const json=JSON.stringify(job.request).replace(/\u2028/g,"\\u2028").replace(/\u2029/g,"\\u2029");
     view.current?.injectJavaScript("window.renderDukkanDocument("+json+");true;");
    }else if(message.type==="pdf"&&typeof message.base64==="string")job.resolve({base64:message.base64,name:String(message.name||"Belge.pdf")});
    else if(message.type==="error")job.reject(Error(String(message.message||"Belge hazırlanamadı.")));
   }}/>
 </View>:null;
 return {print,busy,renderer};
}
