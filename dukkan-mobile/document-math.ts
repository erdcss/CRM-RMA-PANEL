/** Totals and input rules for the order editor; mirrors the server's rounding. */
export type DraftLine={key:string;productId:number;quantity:number;unitPrice:number;taxRate:number};
export const round2=(n:number)=>Math.round((n+Number.EPSILON)*100)/100;
export function lineTotals(line:Pick<DraftLine,"quantity"|"unitPrice"|"taxRate">){
 const net=round2(line.quantity*round2(line.unitPrice)),tax=round2(net*line.taxRate/100);
 return {net,tax,total:round2(net+tax)};
}
export function documentTotals(lines:DraftLine[]){
 const all=lines.map(lineTotals);
 const net=round2(all.reduce((s,l)=>s+l.net,0)),tax=round2(all.reduce((s,l)=>s+l.tax,0));
 return {net,tax,total:round2(net+tax)};
}
/** Reads "1.250,50", "1250,5" and "1250.50"; NaN when it is not a number. */
export function parseAmount(input:string):number{
 const text=input.trim().replace(/\s/g,"");
 if(/^[1-9]\d{0,2}(?:\.\d{3})+(?:,\d+)?$/.test(text))return Number(text.replace(/\./g,"").replace(",","."));
 return /^\d+(?:[.,]\d+)?$/.test(text)?Number(text.replace(",",".")):NaN;
}
export const validPrice=(n:number)=>Number.isFinite(n)&&n>=0&&n<=999999999&&Math.abs(n*100-Math.round(n*100))<1e-6;
export const validQuantity=(n:number)=>Number.isFinite(n)&&n>0&&n<=9999999&&Math.abs(n*1000-Math.round(n*1000))<1e-6;
export const editable=(n:number)=>String(round2(n)).replace(".",",");
/** iOS reports UPC-A as EAN-13 with a leading zero. */
const bare=(v:unknown)=>String(v??"").trim().replace(/^0+(?=\d)/,"").toLocaleUpperCase("tr-TR");
export function matchBarcode<T extends {barcode?:unknown;code?:unknown}>(products:T[],scanned:string):T[]{
 const code=bare(scanned);if(!code)return [];
 const exact=products.filter(p=>bare(p.barcode)===code);
 return exact.length?exact:products.filter(p=>bare(p.code)===code);
}
const fold=(v:unknown)=>String(v??"").toLocaleLowerCase("tr-TR").normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/ı/g,"i");
export function searchRows<T extends Record<string,any>>(rows:T[],query:string,keys:string[]):T[]{
 const words=fold(query).trim().split(/\s+/).filter(Boolean);
 return words.length?rows.filter(r=>words.every(w=>keys.some(k=>fold(r[k]).includes(w)))):rows;
}
/** 14-digit slip numbers start at 10000000000000; show the running part. */
export function shortNumber(value:unknown){
 const text=String(value??"");
 return /^1\d{13}$/.test(text)?String(Number(text.slice(1))):text;
}
