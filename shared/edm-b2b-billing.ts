// Invoice preparation only. All monetary totals use integer kuruş.
// A unit price may need more than two decimals for a multi-koli line.
// quantity is counted in `unit`. Lines without a unit come from drafts saved
// before piece quantities were used; their quantity is a number of koli.
export type BillingUnit="adet"|"koli";
export type BillingSourceLine={name:string;quantity:number;grossMinor:number;unit?:BillingUnit;boxes?:number;unitsPerBox?:number;fee?:true};
export type ExcludedLine={index:number;name:string};
// Allocate a gross discount or fee proportionally by largest remainder.
function allocateDiscount(lines:BillingSourceLine[],gross:number,discountMinor:number){
  const denominator=BigInt(gross);
  const portions=lines.map((l,i)=>{const numerator=BigInt(l.grossMinor)*BigInt(discountMinor);return {i,amount:Number(numerator/denominator),remainder:numerator%denominator};});
  const remainder=discountMinor-portions.reduce((s,p)=>s+p.amount,0);
  [...portions].sort((a,b)=>a.remainder===b.remainder?a.i-b.i:a.remainder>b.remainder?-1:1).slice(0,remainder).forEach(p=>p.amount++);
  return portions.map(p=>p.amount);
}
// Leaves order lines out of an invoice. The remaining lines keep their own
// share of the order discount and installment fee. Index and name must both match the order.
export function selectInvoiceLines<T extends BillingSourceLine>(lines:T[],excluded:ExcludedLine[],discountMinor:number,totalMinor:number,feeMinor=0){
  if(!excluded.length)return {lines,discountMinor,totalMinor,feeMinor};
  const removed=new Set(excluded.map(e=>e.index));
  if(removed.size!==excluded.length||removed.size>=lines.length||excluded.some(e=>lines[e.index]?.name!==e.name))return null;
  const gross=lines.reduce((s,l)=>s+l.grossMinor,0);
  if(!Number.isSafeInteger(gross)||gross<1||discountMinor<0||feeMinor<0||gross-discountMinor+feeMinor!==totalMinor)return null;
  const shares=allocateDiscount(lines,gross,discountMinor),fees=allocateDiscount(lines,gross,feeMinor);
  const kept=lines.map((line,i)=>({line,share:shares[i],fee:fees[i]})).filter((_,i)=>!removed.has(i));
  const discount=kept.reduce((s,k)=>s+k.share,0),fee=kept.reduce((s,k)=>s+k.fee,0);
  return {lines:kept.map(k=>k.line),discountMinor:discount,totalMinor:kept.reduce((s,k)=>s+k.line.grossMinor,0)-discount+fee,feeMinor:fee};
}
export const installmentFeeName=(count:number)=>"Vade farkı ("+count+" taksit)";
// An installment fee is shown as its own line. KDV Law 24/c: it is taxed at the
// rate of the goods it belongs to, so mixed rates produce one line per rate.
export function calculateOrderInvoice(input:{lines:BillingSourceLine[];rates:number[];discountMinor:number;totalMinor:number;feeMinor?:number;installmentCount?:number|null}){
  const {lines,rates,discountMinor,totalMinor,feeMinor=0}=input;
  if(!feeMinor)return calculateB2BInvoice(lines,rates,discountMinor,totalMinor);
  const gross=lines.reduce((s,l)=>s+l.grossMinor,0);
  if(discountMinor!==0||!Number.isSafeInteger(feeMinor)||feeMinor<1||!input.installmentCount||input.installmentCount<2||rates.length!==lines.length||!Number.isSafeInteger(gross)||gross<1)return null;
  const shares=allocateDiscount(lines,gross,feeMinor),byRate=new Map<number,number>();
  rates.forEach((rate,i)=>byRate.set(rate,(byRate.get(rate)||0)+shares[i]));
  const fees=[...byRate].filter(([,amount])=>amount>0).sort(([a],[b])=>a-b);
  return calculateB2BInvoice(
    [...lines,...fees.map(([,amount]):BillingSourceLine=>({name:installmentFeeName(input.installmentCount!),quantity:1,unit:"adet",grossMinor:amount,fee:true}))],
    [...rates,...fees.map(([rate])=>rate)],0,totalMinor);
}
export const vatMatchesNet=(net:number,vat:number,tax:number)=>Number.isSafeInteger(tax)&&tax>=0&&Math.abs(net*vat-tax*100)<100;
export function calculateB2BInvoice(lines:BillingSourceLine[],rates:number[],discountMinor:number,totalMinor:number){
  if(!lines.length||lines.length>100||rates.length!==lines.length||!Number.isSafeInteger(discountMinor)||discountMinor<0||!Number.isSafeInteger(totalMinor)||totalMinor<1||totalMinor>1000000000000||lines.some((l,i)=>!Number.isSafeInteger(l.grossMinor)||l.grossMinor<1||l.grossMinor>1000000000000||!Number.isSafeInteger(l.quantity)||l.quantity<1||l.quantity>100000||![1,10,20].includes(rates[i])))return null;
  const gross=lines.reduce((s,l)=>s+l.grossMinor,0);
  if(gross>1000000000000||gross-discountMinor!==totalMinor||discountMinor>=gross)return null;
  const shares=allocateDiscount(lines,gross,discountMinor);
  const result=lines.map((l,i)=>{
    const vat=rates[i],lineDiscount=shares[i],after=l.grossMinor-lineDiscount;
    const beforeNet=Math.round(l.grossMinor*100/(100+vat)),net=Math.round(after*100/(100+vat)),tax=after-net;
    // The charged amount is fixed. Net and VAT are each its exact share rounded to
    // the kuruş, so recalculating VAT from the rounded net may differ by one kuruş.
    if(net<1||beforeNet<net||!vatMatchesNet(net,vat,tax))return null;
    const unitPrice=(beforeNet/l.quantity/100).toFixed(8);
    if(Math.round(Number(unitPrice)*l.quantity*100)!==beforeNet)return null;
    return {name:l.name,quantity:l.quantity,...(l.unit?{unit:l.unit}:{}),...(l.boxes&&l.unitsPerBox?{boxes:l.boxes,unitsPerBox:l.unitsPerBox}:{}),...(l.fee?{fee:true as const}:{}),vat,unitPrice,originalGrossMinor:l.grossMinor,originalNetMinor:beforeNet,discountGrossMinor:lineDiscount,discountNetMinor:beforeNet-net,netMinor:net,taxMinor:tax,grossMinor:after};
  });
  if(result.some(l=>l===null))return null;
  const valid=result.filter((l):l is NonNullable<typeof l>=>l!==null);
  const sum=(key:"originalNetMinor"|"discountNetMinor"|"netMinor"|"taxMinor"|"grossMinor")=>valid.reduce((s,l)=>s+l[key],0);
  const net=sum("netMinor"),tax=sum("taxMinor");
  if(net+tax!==totalMinor||sum("grossMinor")!==totalMinor)return null;
  return {lines:valid,grossBeforeMinor:gross,netBeforeMinor:sum("originalNetMinor"),discountGrossMinor:discountMinor,discountNetMinor:sum("discountNetMinor"),netMinor:net,taxMinor:tax,totalMinor};
}
