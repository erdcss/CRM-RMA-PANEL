import {useRef,useState,type ReactNode} from "react";
import {DukkanMoneyInput} from "@/components/dukkan-money-input";
import {
  netProfitPreview,parseMarkupPercent,parsePriceInput,priceWithVat,priceWithoutVat,PRODUCT_VAT_RATES,
  type ProductVatRate,type ProductVatSettings,
} from "@/lib/dukkan-profit-price";
import type {DukkanMarkupChoice} from "@/lib/dukkan-product-create-markup";

const money=(value:number)=>value.toLocaleString("tr-TR",{style:"currency",currency:"TRY",minimumFractionDigits:2,maximumFractionDigits:2});
const rate=(value:number)=>"%"+value.toLocaleString("tr-TR",{maximumFractionDigits:2});
const label="mb-1 block text-xs font-semibold text-[#17385f]";
const input="w-full min-w-0 rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-100";
const choiceClass=(active:boolean)=>"min-h-9 rounded-lg border px-1 text-xs font-bold transition-colors disabled:cursor-not-allowed disabled:opacity-40 "+
  (active?"border-sky-700 bg-[#17385f] text-white":"border-slate-200 bg-white text-[#17385f] hover:border-sky-400");
const tone=(value:number)=>value<0?"text-red-700":value>0?"text-emerald-700":"text-slate-700";

export function DukkanNewProductProfitPanel({
  purchasePrice,salePrice,campaignPrice,vat,selection,customMarkup,disabled=false,
  onPriceChange,onVatChange,onSelect,onManualRateChange,children,
}:{
  purchasePrice:string;salePrice:string;campaignPrice:string;vat:ProductVatSettings;
  selection:DukkanMarkupChoice;customMarkup:string;disabled?:boolean;
  onPriceChange:(field:"purchasePrice"|"salePrice",value:string)=>void;
  onVatChange:(vat:ProductVatSettings)=>void;
  onSelect:(rate:Exclude<DukkanMarkupChoice,null>)=>void;
  onManualRateChange:(value:string)=>void;
  children?:ReactNode;
}){
  // Text being typed in the VAT-exclusive field; otherwise it follows the saved price.
  const [netText,setNetText]=useState<string|null>(null);
  const enteredNet=useRef(false);
  const derivedNet=priceWithoutVat(salePrice,vat.rate);
  const preview=netProfitPreview(purchasePrice,salePrice,vat);
  const campaign=Number(campaignPrice)>0&&Number(campaignPrice)<Number(salePrice)?netProfitPreview(purchasePrice,campaignPrice,vat):null;
  const canApply=(parsePriceInput(purchasePrice)||0)>0;
  const invalidCustom=selection==="custom"&&customMarkup.trim()!==""&&parseMarkupPercent(customMarkup)===null;
  const changeRate=(next:ProductVatRate)=>{
    // A price entered without VAT keeps its net amount when the rate changes.
    if(selection===null&&enteredNet.current&&derivedNet!==null){
      const gross=priceWithVat(derivedNet,next);
      if(gross!==null)onPriceChange("salePrice",gross.toFixed(2));
    }
    onVatChange({...vat,rate:next});
  };
  return <section className="min-w-0 rounded-2xl lg:row-span-2 border border-[#cbdcf0] bg-white p-4 shadow-sm" aria-label="Fiyat ve net kâr">
    <h4 className="mb-3 text-sm font-extrabold text-[#122b4f]">Fiyat ve Net Kâr</h4>
    <div className="space-y-3">
      <div>
        <label className="block"><span className={label}>Alış Fiyatı</span>
          <DukkanMoneyInput className={input} value={purchasePrice} disabled={disabled}
            onValueChange={v=>onPriceChange("purchasePrice",v)}/></label>
        <div className="mt-1.5 grid grid-cols-2 gap-1.5" role="group" aria-label="Alış fiyatının KDV durumu">
          {[false,true].map(included=><button type="button" key={String(included)} disabled={disabled}
            aria-pressed={vat.purchaseIncludesVat===included} className={choiceClass(vat.purchaseIncludesVat===included)}
            onClick={()=>onVatChange({...vat,purchaseIncludesVat:included})}>{included?"KDV dahil":"KDV hariç"}</button>)}
        </div>
      </div>
      <div role="group" aria-label="KDV oranı">
        <span className={label}>KDV Oranı</span>
        <div className="grid grid-cols-3 gap-1.5">
          {PRODUCT_VAT_RATES.map(r=><button type="button" key={r} disabled={disabled} aria-pressed={vat.rate===r}
            className={choiceClass(vat.rate===r)} onClick={()=>changeRate(r)}>%{r}</button>)}
        </div>
      </div>
      <div role="group" aria-label="Alış fiyatına göre kâr ekle">
        <span className={label}>Alış fiyatına göre kâr ekle</span>
        <div className="grid grid-cols-4 gap-1.5">
          {(["10","20","30","custom"] as const).map(choice=><button type="button" key={choice} disabled={!canApply||disabled}
            onClick={()=>onSelect(choice)} aria-pressed={selection===choice} className={choiceClass(selection===choice)}>
            {choice==="custom"?"Manuel":"%"+choice}</button>)}
        </div>
        {selection==="custom"?<label className="mt-2 block">
          <span className={label}>Manuel kâr oranı (%)</span>
          <input className={input} type="text" inputMode="decimal" placeholder="Örn. 17,5"
            value={customMarkup} disabled={disabled} onChange={e=>onManualRateChange(e.target.value)}/>
          {invalidCustom?<p role="alert" className="mt-1 text-xs text-red-600">0 ile 1000 arasında geçerli bir oran girin.</p>:null}
        </label>:null}
        {!canApply?<p className="mt-1.5 text-xs text-amber-700">Kâr eklemek için önce alış fiyatını girin.</p>:null}
      </div>
      <div className="grid grid-cols-2 gap-2">
        <label className="block min-w-0"><span className={label}>Satış (KDV hariç)</span>
          <DukkanMoneyInput className={input} disabled={disabled}
            value={netText??(derivedNet===null?"":derivedNet.toFixed(2))}
            onValueChange={v=>{
              enteredNet.current=true;setNetText(v);
              const gross=priceWithVat(v,vat.rate);
              onPriceChange("salePrice",gross===null?"":gross.toFixed(2));
            }} onBlur={()=>setNetText(null)}/></label>
        <label className="block min-w-0"><span className={label}>Satış (KDV dahil)</span>
          <DukkanMoneyInput className={input+" font-bold"} value={salePrice} disabled={disabled}
            onValueChange={v=>{enteredNet.current=false;onPriceChange("salePrice",v);}}/></label>
      </div>
      <p className="text-[11px] leading-4 text-slate-500">Ürüne KDV dahil fiyat kaydedilir; B2B mağazasında bu fiyat görünür.</p>
      {children}
      <div className="rounded-xl border border-[#d9e6f6] bg-[#f7faff] p-3" aria-live="polite">
        <dl className="space-y-1 text-xs text-slate-600">
          {([["Satış (KDV hariç)",preview?.saleNet],["Satıştaki KDV",preview?.saleVat],["Alış (KDV hariç)",preview?.purchaseNet]] as const).map(([name,value])=>
            <div key={name} className="flex justify-between gap-2"><dt>{name}</dt><dd className="tabular-nums">{value===undefined?"—":money(value)}</dd></div>)}
        </dl>
        <div className="mt-2 flex items-baseline justify-between gap-2 border-t border-[#d9e6f6] pt-2">
          <span className="text-sm font-bold text-[#122b4f]">Birim net kâr</span>
          <strong className={"text-lg tabular-nums "+(preview?tone(preview.profit):"text-slate-400")}>{preview?money(preview.profit):"—"}</strong>
        </div>
        {preview?<p className="mt-1 text-right text-xs text-slate-600">Alışa göre {rate(preview.markupPercent)} · Satışa göre {rate(preview.marginPercent)}</p>:null}
        {campaign?<div className="mt-2 flex items-baseline justify-between gap-2 border-t border-[#d9e6f6] pt-2 text-xs">
          <span className="font-semibold text-amber-900">Kampanyada net kâr</span>
          <strong className={"text-sm tabular-nums "+tone(campaign.profit)}>{money(campaign.profit)}</strong>
        </div>:null}
      </div>
      <p className="text-[11px] leading-4 text-slate-500">Net kâr KDV'siz satış ve alış farkıdır; kargo, komisyon ve diğer giderler düşülmez.</p>
    </div>
  </section>;
}
