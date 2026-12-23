/**
 * Product-editor markup calculator. The selected percentage is a mark-up on
 * purchase cost, NOT a net margin on the sale price.
 *
 * All results are displayed per unit and rounded to two decimal places.
 * VAT, fees, shipping and other overhead are not provided by the editor, so
 * the price difference MUST NOT be represented as an accounting net profit.
 */
export type ProfitPreview = {
  purchase: number;
  sale: number;
  profit: number;
  markupPercent: number;
  marginPercent: number;
};

export function parsePriceInput(value:string|number):number|null {
  const normalized=String(value).trim().replace(",",".");
  if(!normalized)return null;
  const parsed=Number(normalized);
  return Number.isFinite(parsed)&&parsed>=0&&parsed<=1_000_000_000?parsed:null;
}

export function parseMarkupPercent(value:string|number):number|null {
  const normalized=String(value).trim().replace(",",".");
  if(!normalized)return null;
  const amount=Number(normalized);
  return Number.isFinite(amount)&&amount>=0&&amount<=1000?amount:null;
}

export function suggestedSaleFromMarkup(purchaseValue:string|number,rateValue:string|number):number|null {
  const purchase=parsePriceInput(purchaseValue);
  const rate=parseMarkupPercent(rateValue);
  if(purchase===null||purchase<=0||rate===null)return null;
  const rounded=Math.round((purchase*(1+rate/100)+Number.EPSILON)*100)/100;
  return Number.isFinite(rounded)&&rounded<=1_000_000_000?rounded:null;
}

export function productProfitPreview(purchaseValue:string|number,saleValue:string|number):ProfitPreview|null {
  const purchase=parsePriceInput(purchaseValue);
  const sale=parsePriceInput(saleValue);
  if(purchase===null||purchase<=0||sale===null)return null;
  const profit=Math.round(((sale-purchase)+Number.EPSILON)*100)/100;
  return {
    purchase,sale,profit,
    markupPercent:(sale-purchase)/purchase*100,
    marginPercent:sale>0?(sale-purchase)/sale*100:0,
  };
}


// Optional price calculator only; the selected rate does not establish a tax
// classification. Existing sale prices are not modified unless explicitly applied.
export const VAT_PRICE_RATES=[8,10,20] as const;
export type VatPriceRate=typeof VAT_PRICE_RATES[number];
export function vatPriceFromNet(netValue:string|number,rate:number){
  const raw=String(netValue).trim().replace(",",".");
  if(!/^\d+(?:\.\d{1,2})?$/.test(raw)||!VAT_PRICE_RATES.includes(rate as VatPriceRate))return null;
  const [whole,fraction=""]=raw.split(".");
  const netMinor=Number(whole)*100+Number(fraction.padEnd(2,"0"));
  if(!Number.isSafeInteger(netMinor)||netMinor<1||netMinor>100_000_000_000)return null;
  const vatMinor=Math.floor((netMinor*rate+50)/100),grossMinor=netMinor+vatMinor;
  if(grossMinor>100_000_000_000)return null;
  return {net:netMinor/100,vat:vatMinor/100,gross:grossMinor/100};
}

// New-product price box. The saved sale price is VAT-inclusive, as the B2B
// storefront labels it. Net profit compares VAT-exclusive sale and purchase;
// shipping, commission and other overhead are not included.
export const PRODUCT_VAT_RATES=[1,10,20] as const;
export type ProductVatRate=typeof PRODUCT_VAT_RATES[number];
export type ProductVatSettings={rate:ProductVatRate;purchaseIncludesVat:boolean};
const cents=(value:number)=>Math.round((value+Number.EPSILON)*100)/100;
export function priceWithVat(netValue:string|number,rate:number):number|null{
  const net=parsePriceInput(netValue);
  if(net===null)return null;
  const gross=cents(net*(100+rate)/100);
  return gross<=1_000_000_000?gross:null;
}
export function priceWithoutVat(grossValue:string|number,rate:number):number|null{
  const gross=parsePriceInput(grossValue);
  return gross===null?null:cents(gross*100/(100+rate));
}
export function suggestedVatSaleFromMarkup(purchaseValue:string|number,markupValue:string|number,vat:ProductVatSettings):number|null{
  const purchase=parsePriceInput(purchaseValue),markup=parseMarkupPercent(markupValue);
  if(purchase===null||purchase<=0||markup===null)return null;
  const gross=vat.purchaseIncludesVat?purchase:purchase*(100+vat.rate)/100;
  const sale=cents(gross*(1+markup/100));
  return sale<=1_000_000_000?sale:null;
}
export function netProfitPreview(purchaseValue:string|number,saleValue:string|number,vat:ProductVatSettings){
  const purchase=parsePriceInput(purchaseValue),sale=parsePriceInput(saleValue);
  if(purchase===null||purchase<=0||sale===null||sale<=0)return null;
  const saleNet=priceWithoutVat(sale,vat.rate)!;
  const purchaseNet=vat.purchaseIncludesVat?priceWithoutVat(purchase,vat.rate)!:purchase;
  if(purchaseNet<=0||saleNet<=0)return null;
  const profit=cents(saleNet-purchaseNet);
  return {saleNet,saleVat:cents(sale-saleNet),purchaseNet,profit,
    markupPercent:profit/purchaseNet*100,marginPercent:profit/saleNet*100};
}
