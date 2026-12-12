export type InvoiceDayPayment={direction:"collection"|"payment";method:string;delta:string|number};
type BalanceData={kind:string;party_previous_balance?:string|number|null;party_invoice_balance?:string|number|null;party_same_day_payments?:InvoiceDayPayment[]};
const methods:Record<string,string>={cash:"Nakit",card:"Kart",bank:"EFT / Havale",other:"Diğer",unknown:"Belirtilmemiş"};
export function invoiceBalanceRows(invoice:BalanceData){
 const sign=invoice.kind.startsWith("purchase")?-1:1;
 const signed=(v:string|number|null|undefined)=>v==null?null:Number(v)*sign;
 return [
  {label:"Bu Listeden Önceki Bakiye",value:signed(invoice.party_previous_balance)},
  ...(invoice.party_same_day_payments||[]).map(p=>({label:(p.direction==="collection"?"Alınan Ödeme":"Verilen Ödeme")+" ("+(methods[p.method]||methods.unknown)+")",value:signed(p.delta)})),
  {label:"Toplam Bakiye",value:signed(invoice.party_invoice_balance)}
 ];
}
