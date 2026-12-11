import {test} from "node:test";
import assert from "node:assert/strict";
import {TURKEY_PROVINCES} from "./turkey-freight-regions";
import {validFreightAreas,freightAreasText,parseLegacyFreightAreas,regionSearch} from "./freight-areas";
test("all Turkish provinces and districts are bundled with unique ids",()=>{
 assert.equal(TURKEY_PROVINCES.length,81);
 const districts=TURKEY_PROVINCES.flatMap(p=>p.districts);
 assert.equal(districts.length,973);
 assert.equal(new Set(districts.map(d=>d.id)).size,973);
 assert.equal(TURKEY_PROVINCES.find(p=>p.id===34)?.districts.length,39);
});
test("districts must belong to their selected province",()=>{
 const ist=TURKEY_PROVINCES.find(p=>p.id===34)!;
 const ank=TURKEY_PROVINCES.find(p=>p.id===6)!;
 assert.equal(validFreightAreas([{provinceId:34,districtIds:[ist.districts[0].id]}]),true);
 assert.equal(validFreightAreas([{provinceId:34,districtIds:[ank.districts[0].id]}]),false);
 assert.equal(validFreightAreas([{provinceId:34,districtIds:[]},{provinceId:34,districtIds:[]}]),false);
 assert.equal(validFreightAreas([{provinceId:999,districtIds:[]}]),false);
});
test("legacy names and Turkish search normalize; selected districts display",()=>{
 assert.equal(regionSearch("İSTANBUL"),regionSearch("istanbul"));
 assert.deepEqual(parseLegacyFreightAreas("istanbul, Ankara").map(a=>a.provinceId).sort((a,b)=>a-b),[6,34]);
 const ist=TURKEY_PROVINCES.find(p=>p.id===34)!;
 const district=ist.districts.find(d=>d.name==="Kadıköy")!;
 assert.equal(freightAreasText([{provinceId:34,districtIds:[district.id]},{provinceId:6,districtIds:[]}]),"İstanbul (Kadıköy); Ankara");
 assert.equal(freightAreasText([{provinceId:34,districtIds:ist.districts.map(d=>d.id)}]),"İstanbul");
});
