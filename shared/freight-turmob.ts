export type FreightTurmobAddress={type:string;city:string;district:string;address:string};
export type FreightTurmobPreview={identityMatched:boolean;status:{code:string;description:string;state:string};record:null|{name:string;taxOffice:string;addresses:FreightTurmobAddress[]}};
export type FreightTaxFields={legalName:string;taxOffice:string;address:string};
export function freightTurmobAddress(a:FreightTurmobAddress):string{
 if(!a.address.trim())return "";
 return [a.address.trim(),a.district.trim(),a.city.trim()].filter(Boolean).join(" / ").slice(0,1000);
}
export function freightTaxFields(preview:FreightTurmobPreview,addressIndex?:number):FreightTaxFields|null{
 if(!preview.identityMatched||!preview.record)return null;
 const r=preview.record;
 const addresses=r.addresses.filter(a=>Boolean(freightTurmobAddress(a)));
 const selected=addressIndex!==undefined?addresses[addressIndex]:addresses.length===1?addresses[0]:undefined;
 return {legalName:r.name.trim().slice(0,500),taxOffice:r.taxOffice.trim().slice(0,500),address:selected?freightTurmobAddress(selected):""};
}
