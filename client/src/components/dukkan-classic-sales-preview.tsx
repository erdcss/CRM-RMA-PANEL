import {useEffect,useState} from "react";
import type {DukkanInvoiceForm} from "@shared/dukkan-invoice-forms";
import type {SalesInvoicePdfData} from "@/lib/dukkan-invoice-pdf";
import {paintClassicSalesPage} from "@/lib/dukkan-sales-form-classic";
import {isCaliskanGroup,loadB2BPrintLogo} from "@/lib/dukkan-b2b-print-logo";
export function DukkanClassicSalesPreview({form,storeName}:{form:DukkanInvoiceForm;storeName:string}){
 const [logo,setLogo]=useState<HTMLCanvasElement|null>(null);
 const [src,setSrc]=useState(""),[error,setError]=useState("");
 useEffect(()=>{let active=true;setLogo(null);if(isCaliskanGroup(storeName))void loadB2BPrintLogo().then(v=>{if(active)setLogo(v);});return()=>{active=false;};},[storeName]);
 useEffect(()=>{
  const data:SalesInvoicePdfData={invoice:{id:0,invoice_no:"ORNEK-000001",kind:"sale",issued_at:new Date().toISOString(),party_name:"ÖRNEK MÜŞTERİ",party_phone:"0500 000 00 00",shipping_type:"Ambar",package_count:2,freight_snapshot:{name:"Örnek Ambar"},shipping_cost_payer:"company",shipping_cost_amount:"125.00",store_name:storeName,subtotal:2150,tax_total:430,grand_total:2580,party_balance:3360,party_previous_balance:780,party_invoice_balance:3360},lines:[{id:1,sku:"ORNEK-001",product_name:"Örnek Elektrikli Ev Aleti",quantity:2,unit:"adet",unit_price:900,tax_rate:20,line_total:2160},{id:2,sku:"ORNEK-002",product_name:"Örnek Mutfak Gereci",quantity:1,unit:"adet",unit_price:350,tax_rate:20,line_total:420}],disclaimer:"Örnektir",officialInvoice:false,template:form};
  try{setSrc(paintClassicSalesPage(data,0,1,data.lines,logo).toDataURL("image/png"));setError("");}catch(e){setSrc("");setError((e as Error).message);}
 },[form,storeName,logo]);
 return <div aria-label="Kompakt satış formu önizlemesi">{error?<p role="alert" className="p-3 text-xs text-red-700">{error}</p>:src?<img src={src} className="block h-auto w-full" alt="Satış formu örnek önizlemesi"/>:null}</div>;
}
