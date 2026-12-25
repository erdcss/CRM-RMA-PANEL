import {useEffect,useState} from "react";
import type {jsPDF} from "jspdf";
import {renderDukkanInvoicePdf,type SalesInvoicePdfData} from "@/lib/dukkan-invoice-pdf";
import {renderFreightReceipt} from "@/lib/dukkan-freight-receipt";
import {loadThermalLogo,renderShippingLabel,type ShippingLabelData} from "@/components/dukkan-shipping";

/** Drawing surface for the Dükkan app. The app reads the document with its own
 * authorization and hands the data over; this page holds no session and makes
 * no store request. It returns the PDF drawn by the web panel's templates. */
type DocumentRequest={type:"invoice";data:SalesInvoicePdfData}|{type:"freight"|"label";data:ShippingLabelData};
type NativeWindow=Window&{
  ReactNativeWebView?:{postMessage:(message:string)=>void};
  renderDukkanDocument?:(request:DocumentRequest)=>void;
};
const host=window as NativeWindow;
const send=(message:unknown)=>host.ReactNativeWebView?.postMessage(JSON.stringify(message));

async function build(request:DocumentRequest):Promise<{pdf:jsPDF;name:string}>{
  if(request.type==="invoice"){
    const kind=String(request.data.invoice.kind).startsWith("purchase")?"Alis":"Satis";
    return {pdf:await renderDukkanInvoicePdf(request.data),name:"Caliskan-Dukkan-"+kind+"-"+request.data.invoice.invoice_no};
  }
  if(request.type==="freight"){
    const today=new Intl.DateTimeFormat("en-CA",{timeZone:"Europe/Istanbul",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
    return {pdf:await renderFreightReceipt(request.data,today),name:"Ambar-Fisi-"+request.data.invoiceNo};
  }
  if(request.type==="label"){
    const stop=new AbortController(),timer=window.setTimeout(()=>stop.abort(),8000);
    const logo=await loadThermalLogo(["/api/public/branding-asset/b2b_logo","/api/public/branding-asset/b2b_mobile_logo"],stop.signal).finally(()=>window.clearTimeout(timer));
    return {pdf:renderShippingLabel(request.data,logo),name:"Sevkiyat-"+request.data.invoiceNo};
  }
  throw Error("Belge türü geçersiz.");
}
export default function DukkanMobileDocument(){
  const [message,setMessage]=useState("Belge hazırlanıyor…");
  useEffect(()=>{
    host.renderDukkanDocument=request=>{
      void build(request).then(({pdf,name})=>{
        const uri=pdf.output("datauristring");
        send({type:"pdf",name:name.replace(/[^a-zA-Z0-9_-]/g,"").slice(0,90)+".pdf",base64:uri.slice(uri.indexOf("base64,")+7)});
        setMessage("Belge hazır.");
      }).catch(error=>{
        const text=error instanceof Error?error.message:"Belge hazırlanamadı.";
        send({type:"error",message:text});setMessage(text);
      });
    };
    send({type:"ready"});
    return()=>{delete host.renderDukkanDocument;};
  },[]);
  return <p style={{padding:24,fontFamily:"sans-serif"}}>{message}</p>;
}
