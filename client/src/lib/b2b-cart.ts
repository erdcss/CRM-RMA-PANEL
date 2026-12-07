import { useEffect, useMemo, useState } from "react";

export type B2BCartItem = {
  productId: string;
  sku: string;
  name: string;
  image: string | null;
  price: number;
  quantity: number; // ordered box count
  minOrderQty: number; // minimum box count
  unitsPerBox: number;
  stock: number; // stock in individual units
  allowBackorder?: boolean;
};

const STORAGE_KEY = "caliskan-b2b-order-draft-v2";
const EVENT_NAME = "caliskan-b2b-cart-change";
let cartSyncQueue=Promise.resolve();
let lastCartSync:{owner:string;payload:string;at:number}|null=null;
function syncCustomerCart(items:B2BCartItem[],ownedOnly=false){
  if(typeof window==="undefined")return;
  const payload=JSON.stringify({source:"web",items:items
    .filter(item=>!item.productId.startsWith("mp-"))
    .map(item=>({productId:item.productId,quantity:item.quantity}))});
  // Preserve mutation order; a slow add response must never restore a removed cart.
  cartSyncQueue=cartSyncQueue.catch(()=>undefined).then(async()=>{
    // Browser storage predates server-side carts and may contain a previous
    // firm's selections on a shared device: never attribute them to a new user.
    const session=await fetch("/api/auth/me",{credentials:"include",cache:"no-store"});
    if(!session.ok)return;
    const user=await session.json() as {id?:number;role?:string};
    if(user.role!=="b2b_customer"||!Number.isSafeInteger(user.id))return;
    const ownerKey="caliskan-b2b-cart-sync-owner";
    const lastOwner=window.localStorage.getItem(ownerKey);
    if(ownedOnly&&lastOwner!==String(user.id))return;
    if(lastOwner&&lastOwner!==String(user.id)&&items.length>0)return;
    if(!lastOwner||items.length===0)window.localStorage.setItem(ownerKey,String(user.id));
    if(ownedOnly&&lastCartSync?.owner===String(user.id)&&lastCartSync.payload===payload&&Date.now()-lastCartSync.at<30_000)return;
    const response=await fetch("/api/b2b/cart-tracking/snapshot",{
      method:"POST",credentials:"include",keepalive:true,
      headers:{"Content-Type":"application/json"},body:payload
    });
    if(!response.ok&&response.status!==401&&response.status!==403)
      throw new Error("Sepet görünürlüğü sunucuyla eşitlenemedi");
    if(response.ok){
      const saved=await response.json() as {items?:number};
      if(saved.items===items.filter(item=>!item.productId.startsWith("mp-")).length)
        lastCartSync={owner:String(user.id),payload,at:Date.now()};
    }
  });
  void cartSyncQueue.catch(error=>console.warn("B2B cart tracking unavailable",error));
}

export function maxBoxes(item: Pick<B2BCartItem, "stock" | "unitsPerBox" | "minOrderQty" | "allowBackorder">) {
  return item.allowBackorder ? Math.max(item.minOrderQty,10000) : Math.max(0, Math.floor(item.stock / Math.max(1, item.unitsPerBox)));
}

function normalize(items: unknown, preserveUnavailable = false): B2BCartItem[] {
  if (!Array.isArray(items)) return [];

  const result: B2BCartItem[] = [];
  for (const raw of items) {
    if (!raw || typeof raw !== "object") continue;
    const value = raw as Record<string, unknown>;
    const productId = String(value.productId || "").trim();
    const name = String(value.name || "").trim();
    const price = Number(value.price);
    const stock = Math.max(0, Number(value.stock || 0));
    const unitsPerBox = Math.max(1, Number(value.unitsPerBox || 1));
    const minOrderQty = Math.max(1, Number(value.minOrderQty || 1));
    const allowBackorder=value.allowBackorder===true&&!productId.startsWith("mp-");
    const availableBoxes = maxBoxes({stock,unitsPerBox,minOrderQty,allowBackorder});
    const requested = Math.max(minOrderQty, Number(value.quantity || minOrderQty));
    const quantity = preserveUnavailable ? requested : Math.min(availableBoxes, requested);

    if (
      !productId ||
      !name ||
      !Number.isFinite(price) ||
      price < 0 ||
      (!preserveUnavailable && availableBoxes < minOrderQty)
    ) {
      continue;
    }

    result.push({
      productId,
      sku: String(value.sku || ""),
      name,
      image: typeof value.image === "string" && value.image ? value.image : null,
      price,
      quantity,
      minOrderQty,
      unitsPerBox,
      stock,allowBackorder,
    });
  }

  return result.slice(0, 100);
}

export function getB2BCart(preserveUnavailable = false): B2BCartItem[] {
  if (typeof window === "undefined") return [];
  try {
    // Supplier selections belong to the signed-in account on the server, never browser storage.
    return normalize(JSON.parse(window.localStorage.getItem(STORAGE_KEY) || "[]"),preserveUnavailable).filter(item=>!item.productId.startsWith("mp-"));
  } catch {
    return [];
  }
}

function persist(items: B2BCartItem[]) {
  if (typeof window === "undefined") return;
  const normalized=normalize(items);
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(normalized));
  window.dispatchEvent(new CustomEvent(EVENT_NAME));
  syncCustomerCart(normalized);
}

export function addB2BCartItem(item: B2BCartItem) {
  if(item.productId.startsWith("mp-"))return; // Supplier orders are persisted through authenticated API.
  const current = getB2BCart();
  const index = current.findIndex((entry) => entry.productId === item.productId);
  const availableBoxes = maxBoxes(item);

  if (availableBoxes < item.minOrderQty) return;

  if (index >= 0) {
    const previous = current[index];
    const quantity = Math.min(
      availableBoxes,
      Math.max(item.minOrderQty, previous.quantity + item.quantity),
    );
    current[index] = { ...previous, ...item, quantity };
  } else {
    current.push({
      ...item,
      quantity: Math.min(
        availableBoxes,
        Math.max(item.minOrderQty, item.quantity),
      ),
    });
  }

  persist(current);
}

export function updateB2BCartQuantity(productId: string, quantity: number) {
  const current = getB2BCart().map((item) => {
    if (item.productId !== productId) return item;

    const availableBoxes = maxBoxes(item);
    return {
      ...item,
      quantity: Math.min(
        availableBoxes,
        Math.max(item.minOrderQty, quantity),
      ),
    };
  });
  persist(current);
}

export function removeB2BCartItem(productId: string) {
  persist(getB2BCart().filter((item) => item.productId !== productId));
}

export function clearB2BCart() {
  // Supplier selections are persisted on the server and never cleared by admin checkout.
  persist([]);
}

export function refreshB2BCart(){
  if(typeof window!=="undefined")window.dispatchEvent(new CustomEvent(EVENT_NAME));
}

export function useB2BCart() {
  const [items, setItems] = useState<B2BCartItem[]>([]);

  useEffect(() => {
    let mounted=true,version=0;
    const refresh = () => {
      const seq=++version;
      // An old local cart may belong to another account or contain a product
      // which became private. Verify its IDs against the authenticated API
      // BEFORE rendering any local product names/prices on this browser.
      setItems([]);
      void Promise.all([
        fetch("/api/b2b/products?compact=1",{credentials:"include",cache:"no-store"})
          .then(async r=>{if(!r.ok)throw Error("Catalog unavailable");return {ok:true,rows:await r.json() as Array<{id:string|number;stock?:number|null;allow_backorder?:boolean}>};})
          .catch(()=>({ok:false,rows:[] as Array<{id:string|number;stock?:number|null;allow_backorder?:boolean}>})),
        fetch("/api/marketplace/cart",{credentials:"include",cache:"no-store"})
          .then(async r=>{
            if(!r.ok)throw Error("Supplier selections unavailable");
            return r.json() as Promise<{items:Array<{
              product_id:number;sku:string;stock:number;boxes:number;price:number;unitsPerBox:number;
              content:{name:string;imageUrl?:string;minBoxes?:number};
            }>;}>;
          }).catch(()=>({items:[]})),
      ]).then(([catalog,supplier])=>{
        if(!mounted||seq!==version)return;
        const catalogue=new Map(catalog.rows.map(p=>[String(p.id),p] as const));
        const original=getB2BCart(true);
        const local=normalize(original.filter(item=>catalogue.has(item.productId)).map(item=>{
          const p=catalogue.get(item.productId)!;
          return {...item,stock:Math.max(0,Number(p.stock)||0),allowBackorder:p.allow_backorder===true};
        }));
        if(catalog.ok&&JSON.stringify(local)!==JSON.stringify(original)){
          window.localStorage.setItem(STORAGE_KEY,JSON.stringify(local));
          syncCustomerCart(local,true);
        }else if(catalog.ok&&local.length>0){
          // Recover previously unsynced carts only for their recorded owner.
          syncCustomerCart(local,true);
        }
        const remote:B2BCartItem[]=supplier.items.map(line=>({
          productId:"mp-"+line.product_id,sku:line.sku,name:line.content?.name||"Ürün",
          image:line.content?.imageUrl||null,price:Number(line.price)||0,
          quantity:Number(line.boxes)||1,minOrderQty:Math.max(1,Number(line.content?.minBoxes)||1),
          unitsPerBox:Math.max(1,Number(line.unitsPerBox)||1),stock:Math.max(0,Number(line.stock)||0)
        }));
        setItems([...remote,...local]);
      }).catch(()=>setItems([]));
    };
    refresh();
    window.addEventListener(EVENT_NAME, refresh);
    window.addEventListener("storage", refresh);
    window.addEventListener("focus", refresh);
    window.addEventListener("online", refresh);
    return () => {
      mounted=false;
      window.removeEventListener(EVENT_NAME, refresh);
      window.removeEventListener("storage", refresh);
      window.removeEventListener("focus", refresh);
      window.removeEventListener("online", refresh);
    };
  }, []);

  const itemCount = useMemo(
    () => items.reduce((sum, item) => sum + item.quantity, 0),
    [items],
  );
  const totalUnits = useMemo(
    () => items.reduce((sum, item) => sum + item.quantity * item.unitsPerBox, 0),
    [items],
  );
  const total = useMemo(
    () =>
      items.reduce(
        (sum, item) => sum + item.price * item.unitsPerBox * item.quantity,
        0,
      ),
    [items],
  );

  return { items, itemCount, totalUnits, total };
}
