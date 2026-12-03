import assert from "node:assert/strict";
import {renameHomeBrand,removeHomeBrand,brandNameKey,catalogBrandCounts} from "../client/src/lib/home-brand-edit";
const original={brands:["Arzum","Philips","Beko"],brandImageIds:{Arzum:"a".repeat(32),Philips:"b".repeat(32)}};
const renamed=renameHomeBrand(original,"Arzum","  ARZUM  ");
assert.deepEqual(renamed.brands,["ARZUM","Philips","Beko"]);
assert.deepEqual(renamed.brandImageIds,{ARZUM:"a".repeat(32),Philips:"b".repeat(32)});
assert.equal(original.brands[0],"Arzum");
assert.throws(()=>renameHomeBrand(original,"Beko"," PHILIPS "),/zaten/);
assert.throws(()=>renameHomeBrand(original,"Beko"," "),/karakter/);
assert.equal(brandNameKey("PHİLİPS"),brandNameKey("Philips"));
assert.deepEqual(removeHomeBrand(original,"Arzum"),{brands:["Philips","Beko"],brandImageIds:{Philips:"b".repeat(32)}});
console.log("PASS: brand rename, logo transfer, duplicate prevention and removal");

const counts=catalogBrandCounts([{id:1,brand:"Philips"},{id:2,brand:" PHİLİPS "},{id:"2",brand:"PHILIPS"},{id:3,brand:" Beko "},{id:4,brand:" "},{id:5,brand:null}]);
assert.deepEqual(counts.map(({key,count})=>({key,count})),[{key:"beko",count:1},{key:"philips",count:2}]);
assert.equal(catalogBrandCounts([]).length,0);
console.log("PASS: case-insensitive brand grouping, unique product counts and empty catalog");
