import {suggestedSaleFromMarkup,suggestedVatSaleFromMarkup,type ProductVatSettings} from "./dukkan-profit-price";

export type DukkanMarkupChoice = "10"|"20"|"30"|"custom"|null;

/** Mark-up on cost (not margin on revenue). With VAT settings the result is the
 * VAT-inclusive sale price; without them VAT is ignored.
 */
export function applyDukkanNewProductMarkup(
  draft:Record<string,string>,choice:DukkanMarkupChoice,customRate:string,vat?:ProductVatSettings,
):Record<string,string>{
  if(choice===null)return draft;
  const rate=choice==="custom"?customRate:choice;
  const proposed=vat?suggestedVatSaleFromMarkup(draft.purchasePrice||"",rate,vat):suggestedSaleFromMarkup(draft.purchasePrice||"",rate);
  return proposed===null?draft:{...draft,salePrice:proposed.toFixed(2)};
}
export function updateDukkanNewProductPrice(
  draft:Record<string,string>,field:string,value:string,
  choice:DukkanMarkupChoice,customRate:string,vat?:ProductVatSettings,
):Record<string,string>{
  const next={...draft,[field]:value};
  return field==="purchasePrice"?applyDukkanNewProductMarkup(next,choice,customRate,vat):next;
}
