import {AlertTriangle} from "lucide-react";
export function DukkanInvoiceStockWarning({warning}:{warning?:{available:number;required:number;missing:number}}){
  if(!warning)return null;
  const qty=(n:number)=>n.toLocaleString("tr-TR",{maximumFractionDigits:3});
  return <div role="status" className="mt-1.5 flex items-start gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-2 py-1.5 text-[11px] font-semibold leading-relaxed text-amber-900"><AlertTriangle size={13} className="mt-0.5 shrink-0"/><span>Stok yetersiz · Mevcut: {qty(warning.available)} · Fatura: {qty(warning.required)} · Eksik: {qty(warning.missing)}. Satış kaydedilebilir.</span></div>;
}
