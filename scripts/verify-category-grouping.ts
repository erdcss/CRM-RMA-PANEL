import assert from "node:assert/strict";
import {groupedCategoryKey,groupedCategoryName,TEA_CATEGORY_NAME,isTeaCategory} from "../shared/category-grouping";
const tea=["Çay Makinesi","ÇAY MAKİNESİ","Elektrikli Çay Makinesi","  Çay   Makineleri ","Çay Demleme","çaydanlık"];
for(const label of tea){assert.equal(groupedCategoryName(label),TEA_CATEGORY_NAME);assert.equal(groupedCategoryKey(label),groupedCategoryKey(TEA_CATEGORY_NAME));}
assert.equal(new Set(tea.map(groupedCategoryKey)).size,1);
assert.equal(groupedCategoryName("Elektrik"),"Elektrik");
assert.equal(groupedCategoryKey("ELEKTRİK"),"elektrik");
assert.equal(isTeaCategory("Kahve Makineleri"),false);
assert.equal(groupedCategoryKey(null),"");
console.log("PASS: tea category aliases collapse to one key; unrelated categories unchanged");
