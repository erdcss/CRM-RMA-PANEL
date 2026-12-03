type BrandConfig={brands:string[];brandImageIds?:Record<string,string>};
export const cleanBrandName=(name:string)=>name.normalize("NFKC").trim().replace(/\s+/g," ");
export const brandNameKey=(name:string)=>cleanBrandName(name).toLowerCase().replace(/i\u0307/g,"i").replace(/ı/g,"i");
export function renameHomeBrand(config:BrandConfig,oldName:string,newName:string):BrandConfig{
 const name=cleanBrandName(newName);
 if(!name||name.length>64)throw Error("1–64 karakter arasında bir marka adı girin.");
 if(!config.brands.includes(oldName))throw Error("Düzenlenecek marka bulunamadı.");
 if(config.brands.some(brand=>brand!==oldName&&brandNameKey(brand)===brandNameKey(name)))throw Error("Bu marka zaten listede bulunuyor.");
 const images={...config.brandImageIds};
 if(oldName!==name){
   const image=Object.prototype.hasOwnProperty.call(images,oldName)?images[oldName]:undefined;
   delete images[oldName];
   delete images[name];
   if(image)Object.defineProperty(images,name,{value:image,enumerable:true,writable:true,configurable:true});
 }
 return {brands:config.brands.map(brand=>brand===oldName?name:brand),brandImageIds:images};
}
export function removeHomeBrand(config:BrandConfig,name:string):BrandConfig{
 const images={...config.brandImageIds};delete images[name];
 return {brands:config.brands.filter(brand=>brand!==name),brandImageIds:images};
}

/** Count unique catalog product records, including inactive and private products.
 * Brand aliases differing only in case or whitespace share the same count. */
export function catalogBrandCounts(products:readonly {id:string|number;brand?:string|null}[]){
 const groups=new Map<string,{key:string;name:string;count:number}>();
 const seen=new Set<string>();
 for(const product of products){
   const name=cleanBrandName(product.brand||""),key=brandNameKey(name),id=String(product.id).trim();
   if(!key||!id||seen.has(id))continue;
   seen.add(id);
   const group=groups.get(key);
   if(group)group.count++;
   else groups.set(key,{key,name,count:1});
 }
 return [...groups.values()].sort((a,b)=>a.name.localeCompare(b.name,"tr-TR",{sensitivity:"base"}));
}
