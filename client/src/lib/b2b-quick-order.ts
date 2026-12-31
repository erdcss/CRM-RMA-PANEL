import {collectB2BProductImages} from "./b2b-product-gallery";
import type {UnifiedB2BProduct} from "./b2b-marketplace-products";
import {getB2BCart,addB2BCartItem,refreshB2BCart} from "./b2b-cart";
import {apiRequest,queryClient} from "./queryClient";
import {loadApprovedSupplierProduct} from "./b2b-marketplace-products";

export function quickOrderQuantity(product:UnifiedB2BProduct,currentBoxes=0){
 const pack=Math.max(1,Number(product.units_per_box)||1),min=Math.max(1,Number(product.min_order_qty)||1),stock=Number(product.stock)||0;
 const price=product.price==null?NaN:Number(product.price);
 if(!Number.isSafeInteger(pack)||!Number.isSafeInteger(min)||!Number.isSafeInteger(currentBoxes)||currentBoxes<0||!Number.isFinite(price)||price<=0)throw Error("Ürün siparişe açık değil.");
 if(product.allow_backorder===true&&!product.marketplace&&!String(product.id).startsWith("mp-")){if(currentBoxes+min>10000)throw Error("Sipariş miktarı sınırı aşıldı.");}else if((currentBoxes+min)*pack>stock)throw Error("Mevcut siparişlerinizle birlikte yeterli stok bulunmuyor.");
 return {pack,min,stock,price,totalBoxes:currentBoxes+min};
}
export async function quickAddB2BOrder(product:UnifiedB2BProduct){
 const session=await (await apiRequest("GET","/api/auth/me")).json();
 if(session?.role!=="b2b_customer"||session.isActive!==true)throw Error("Sipariş eklemek için onaylı hesabınızla giriş yapın.");
 const id=String(product.id),supplier=product.marketplace===true||id.startsWith("mp-");
 const latest:UnifiedB2BProduct=supplier?await loadApprovedSupplierProduct(id):await (await apiRequest("GET","/api/b2b/products/"+encodeURIComponent(id)+"?compact=1")).json();
 if(String(latest.id)!==id)throw Error("Ürün bilgileri doğrulanamadı.");
 let quantity:number,pack:number,price:number;
 if(supplier){
   const cart=await (await apiRequest("GET","/api/marketplace/cart")).json() as {items?:Array<{product_id:number;boxes:number;delivery_mode?:string}>};
   const existing=cart.items?.find(row=>Number(row.product_id)===Number(latest.marketplace_product_id));
   const order=quickOrderQuantity(latest,Number(existing?.boxes||0));
   await apiRequest("POST","/api/marketplace/cart",{productId:latest.marketplace_product_id,boxes:order.totalBoxes,deliveryMode:existing?.delivery_mode==="warehouse"?"warehouse":"direct"});
   refreshB2BCart();void queryClient.invalidateQueries({queryKey:["/api/marketplace/cart"]});
   quantity=order.min;pack=order.pack;price=order.price;
 }else{
   const existing=getB2BCart().find(row=>row.productId===id);
   const order=quickOrderQuantity(latest,existing?.quantity||0);
   addB2BCartItem({productId:id,sku:String(latest.sku||""),name:String(latest.name||"Ürün"),image:latest.image_data||latest.image_url||latest.images?.[0]||null,price:order.price,quantity:order.min,minOrderQty:order.min,unitsPerBox:order.pack,stock:order.stock,allowBackorder:latest.allow_backorder===true});
   if(getB2BCart().find(row=>row.productId===id)?.quantity!==order.totalBoxes)throw Error("Sipariş listesi güncellenemedi.");
   quantity=order.min;pack=order.pack;price=order.price;
 }
 return {id,name:latest.name||"Ürün",quantity,pack,price,image:collectB2BProductImages(latest)[0]||null};
}
