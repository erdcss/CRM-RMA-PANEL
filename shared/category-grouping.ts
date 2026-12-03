/** Group all category labels containing Turkish "çay" without changing product records. */
export const TEA_CATEGORY_NAME="Çay Makineleri";
const rawCategoryKey=(value:unknown)=>String(value??"").normalize("NFKC").trim().replace(/\s+/g," ").toLocaleLowerCase("tr-TR");
export const isTeaCategory=(value:unknown)=>rawCategoryKey(value).includes("çay");
export const groupedCategoryKey=(value:unknown)=>isTeaCategory(value)?rawCategoryKey(TEA_CATEGORY_NAME):rawCategoryKey(value);
export const groupedCategoryName=(value:unknown)=>isTeaCategory(value)?TEA_CATEGORY_NAME:String(value??"").normalize("NFKC").trim().replace(/\s+/g," ");
