// Invoice preparation only. All monetary totals use integer kuruş.
// A unit price may need more than two decimals for a multi-koli line.
export type BillingSourceLine={name:string;quantity:number;grossMinor:number};
export function calculateB2BInvoice(lines:BillingSourceLine[],rates:number[],discountMinor:number,totalMinor:number){
  if(!lines.length||lines.length>100||rates.length!==lines.length||!Number.isSafeInteger(discountMinor)||discountMinor<0||!Number.isSafeInteger(totalMinor)||totalMinor<1||totalMinor>1000000000000||lines.some((l,i)=>!Number.isSafeInteger(l.grossMinor)||l.grossMinor<1||l.grossMinor>1000000000000||!Number.isSafeInteger(l.quantity)||l.quantity<1||l.quantity>100000||![1,10,20].includes(rates[i])))return null;
  const gross=lines.reduce((s,l)=>s+l.grossMinor,0);
  if(gross>1000000000000||gross-discountMinor!==totalMinor||discountMinor>=gross)return null;
  // Allocate the documented gross discount proportionally by largest remainder.
  const denominator=BigInt(gross);
  const portions=lines.map((l,i)=>{const numerator=BigInt(l.grossMinor)*BigInt(discountMinor);return {i,amount:Number(numerator/denominator),remainder:numerator%denominator};});
  const remainder=discountMinor-portions.reduce((s,p)=>s+p.amount,0);
  [...portions].sort((a,b)=>a.remainder===b.remainder?a.i-b.i:a.remainder>b.remainder?-1:1).slice(0,remainder).forEach(p=>p.amount++);
  const result=lines.map((l,i)=>{
    const vat=rates[i],lineDiscount=portions[i].amount,after=l.grossMinor-lineDiscount;
    const beforeNet=Math.round(l.grossMinor*100/(100+vat)),net=Math.round(after*100/(100+vat)),tax=after-net;
    // Keep VAT consistent with the final taxable base. Do not invent a tax rounding adjustment.
    if(net<1||beforeNet<net||Math.round(net*vat/100)!==tax)return null;
    const unitPrice=(beforeNet/l.quantity/100).toFixed(8);
    if(Math.round(Number(unitPrice)*l.quantity*100)!==beforeNet)return null;
    return {name:l.name,quantity:l.quantity,vat,unitPrice,originalGrossMinor:l.grossMinor,originalNetMinor:beforeNet,discountGrossMinor:lineDiscount,discountNetMinor:beforeNet-net,netMinor:net,taxMinor:tax,grossMinor:after};
  });
  if(result.some(l=>l===null))return null;
  const valid=result.filter((l):l is NonNullable<typeof l>=>l!==null);
  const sum=(key:"originalNetMinor"|"discountNetMinor"|"netMinor"|"taxMinor"|"grossMinor")=>valid.reduce((s,l)=>s+l[key],0);
  const net=sum("netMinor"),tax=sum("taxMinor");
  if(net+tax!==totalMinor||sum("grossMinor")!==totalMinor)return null;
  return {lines:valid,grossBeforeMinor:gross,netBeforeMinor:sum("originalNetMinor"),discountGrossMinor:discountMinor,discountNetMinor:sum("discountNetMinor"),netMinor:net,taxMinor:tax,totalMinor};
}
