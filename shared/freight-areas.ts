import {TURKEY_PROVINCES} from "./turkey-freight-regions";
export type FreightArea={provinceId:number;districtIds:number[]};
export const regionSearch=(v:unknown)=>String(v??"").toLocaleLowerCase("tr-TR").normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/ı/g,"i");
export function validFreightAreas(areas:FreightArea[]){
 const seen=new Set<number>();
 return areas.every(a=>{
  const p=TURKEY_PROVINCES.find(p=>p.id===a.provinceId);
  if(!p||seen.has(a.provinceId))return false;
  seen.add(a.provinceId);
  return new Set(a.districtIds).size===a.districtIds.length&&a.districtIds.every(id=>p.districts.some(d=>d.id===id));
 });
}
export function freightAreasText(areas:FreightArea[]){
 return areas.map(a=>{
  const p=TURKEY_PROVINCES.find(p=>p.id===a.provinceId);
  if(!p)return "";
  const districts=p.districts.filter(d=>a.districtIds.includes(d.id));
  return p.name+(districts.length&&districts.length!==p.districts.length?" ("+districts.map(d=>d.name).join(", ")+")":"");
 }).filter(Boolean).join("; ");
}
export function parseLegacyFreightAreas(text:string):FreightArea[]{
 const names=text.split(/[,;\n]+/).map(x=>regionSearch(x.trim())).filter(Boolean);
 return TURKEY_PROVINCES.filter(p=>names.includes(regionSearch(p.name))).map(p=>({provinceId:p.id,districtIds:[]}));
}
