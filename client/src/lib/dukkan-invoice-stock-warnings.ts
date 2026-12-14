/** Per-product demand includes duplicate lines; original quantities are credited only when editing a posted sale. */
export function invoiceStockWarnings(
  lines:ReadonlyArray<{productId:string;quantity:string}>,
  products:ReadonlyArray<{id?:unknown;stock?:unknown;name?:unknown}>,
  original:ReadonlyArray<{product_id?:unknown;quantity?:unknown}>=[],
){
  const demand=new Map<string,number>(), previous=new Map<string,number>();
  for(const l of lines){const n=Number(l.quantity);if(l.productId&&Number.isFinite(n)&&n>0)demand.set(l.productId,(demand.get(l.productId)||0)+n);}
  for(const l of original){const id=String(l.product_id??"");const n=Number(l.quantity);if(id&&Number.isFinite(n)&&n>0)previous.set(id,(previous.get(id)||0)+n);}
  const result=new Map<string,{name:string;available:number;required:number;missing:number}>();
  for(const [id,required] of demand){const product=products.find(p=>p.id!=null&&String(p.id)===id);if(!product||product.stock==null||!Number.isFinite(Number(product.stock)))continue;
    const available=Number(product.stock)+(previous.get(id)||0);
    if(required>available)result.set(id,{name:String(product.name||"Ürün"),available,required,missing:required-Math.max(0,available)});
  }
  return result;
}
