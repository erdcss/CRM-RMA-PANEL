/** Historical order snapshot only: never recalculate the charge using current prices. */
type OrderPayment={payment_method?:unknown;total_amount?:unknown;checkout_trace?:unknown;items?:unknown};
const record=(v:unknown):Record<string,unknown>=>v&&typeof v==="object"&&!Array.isArray(v)?v as Record<string,unknown>:{};
const cents=(v:unknown):number|null=>{
 if((typeof v!=="number"&&typeof v!=="string")||String(v).trim()==="")return null;
 const n=Number(v),c=Math.round(n*100);
 return Number.isFinite(n)&&n>=0&&Number.isSafeInteger(c)?c:null;
};
export function bankTransferSummary(order:OrderPayment){
 if(order.payment_method!=="bank_transfer")return null;
 const total=cents(order.total_amount);
 if(total===null)return null;
 const raw=record(order.checkout_trace).bankTransferDiscount;
 if(raw!==undefined&&raw!==null){
  const d=record(raw),subtotal=cents(d.subtotal),discount=cents(d.discountAmount),savedTotal=cents(d.total),rate=Number(d.rate);
  if(subtotal!==null&&discount!==null&&savedTotal===total&&subtotal-discount===total&&Number.isFinite(rate)&&rate>=0&&rate<=100&&Math.round(subtotal*rate/100)===discount)
   return {subtotal:subtotal/100,discount:discount/100,total:total/100,rate,source:"recorded" as const};
  return null;
 }
 // Older orders may lack a discount snapshot. Infer only when saved line
 // totals reconcile exactly with the existing 4% payment rule.
 if(!Array.isArray(order.items)||!order.items.length)return null;
 const amounts=order.items.map(item=>cents(record(item).total));
 if(amounts.some(v=>v===null))return null;
 const subtotal=amounts.reduce<number>((sum,v)=>sum+(v??0),0);
 if(!Number.isSafeInteger(subtotal)||subtotal<=0)return null;
 const discount=Math.round(subtotal*4/100);
 if(subtotal-discount!==total||discount<=0)return null;
 return {subtotal:subtotal/100,discount:discount/100,total:total/100,rate:4,source:"reconciled" as const};
}
