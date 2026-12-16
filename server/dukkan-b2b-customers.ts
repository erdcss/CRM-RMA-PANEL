import type {Pool,PoolClient} from "pg";
export const B2B_PARTY_SCHEMA=`
CREATE TABLE IF NOT EXISTS dukkan_b2b_party_links(
 store_id BIGINT NOT NULL, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 party_id BIGINT NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
 PRIMARY KEY(store_id,user_id), FOREIGN KEY(store_id,party_id) REFERENCES dukkan_parties(store_id,id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS dukkan_b2b_party_links_party_idx ON dukkan_b2b_party_links(store_id,party_id);
`;
type DB=Pool|PoolClient;
const str=(v:unknown)=>String(v??"").trim();
const nameKey=(v:unknown)=>str(v).toLocaleLowerCase("tr-TR").normalize("NFD").replace(/\p{M}/gu,"").replace(/ı/g,"i").replace(/[^a-z0-9]+/g," ").trim();
const taxKey=(v:unknown)=>{const s=str(v).replace(/\s/g,"");return /^\d{10,11}$/.test(s)?s:"";};
const emailKey=(v:unknown)=>{const s=str(v).toLowerCase();return /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(s)?s:"";};
type Party={id:string|number;type:string;name:string;tax_number?:string|null;email?:string|null};
type Customer={id:number;company_name?:string;first_name?:string;last_name?:string;email?:string;username?:string;tax_number?:string;phone?:string;tax_office?:string};
function customerName(u:Customer){return str(u.company_name)||[str(u.first_name),str(u.last_name)].filter(Boolean).join(" ")||emailKey(u.email)||emailKey(u.username);}
export function decideB2BParty(u:Customer,parties:Party[]){
 const tax=taxKey(u.tax_number),email=emailKey(u.email)||emailKey(u.username);
 const matches=parties.filter(p=>(tax&&taxKey(p.tax_number)===tax)||(email&&emailKey(p.email)===email));
 if(matches.length>1)return {kind:"conflict" as const};
 if(matches.length===1){const p=matches[0];
   if(tax&&taxKey(p.tax_number)&&taxKey(p.tax_number)!==tax)return {kind:"conflict" as const};
   return {kind:"link" as const,party:p};
 }
 // Identical company names without a reliable identifier need manual review.
 if(parties.some(p=>nameKey(p.name)===nameKey(customerName(u))))return {kind:"conflict" as const};
 if(!customerName(u)||(!tax&&!email))return {kind:"conflict" as const};
 return {kind:"create" as const};
}
export async function linkedB2BParty(db:DB,storeId:number,userId:unknown){
 const uid=Number(userId);if(!Number.isSafeInteger(uid)||uid<1)return null;
 const r=await db.query("SELECT p.id FROM dukkan_b2b_party_links l JOIN dukkan_parties p ON p.store_id=l.store_id AND p.id=l.party_id WHERE l.store_id=$1 AND l.user_id=$2 AND p.type IN ('customer','both')",[storeId,uid]);
 return r.rows[0]?.id??null;
}
// An existing cari is authoritative. Only fill missing address components from
// the earliest paid/approved order, never shipping addresses or another account.
export function cariBillingAddress(p:{address?:unknown;city?:unknown;district?:unknown;tax_number?:unknown;user_tax_number?:unknown;link_count?:unknown},billing:unknown){
 const current={address:str(p.address),city:str(p.city),district:str(p.district)};
 const b=billing&&typeof billing==="object"?billing as Record<string,unknown>:{};
 const tax=taxKey(p.tax_number),accountTax=taxKey(p.user_tax_number),orderTax=taxKey(b.taxNumber);
 const fallback={address:str(b.addressLine),city:str(b.city),district:str(b.district)};
 const keys=["address","city","district"] as const;
 if(Number(p.link_count)!==1||!tax||tax!==orderTax||(str(p.user_tax_number)&&accountTax!==tax)||!fallback.address||!fallback.city||!fallback.district)return {address:current,changed:false};
 // If any existing component contradicts the historical address, do not mix the two.
 if(keys.some(k=>current[k]&&nameKey(current[k])!==nameKey(fallback[k])))return {address:current,changed:false};
 const result={address:current.address||fallback.address,city:current.city||fallback.city,district:current.district||fallback.district};
 return {address:result,changed:keys.some(k=>!current[k]&&!!result[k])};
}
const approvedBillingOrderSql="LOWER(COALESCE(o.status,'')) IN ('paid','approved','processing','completed','shipped','delivered') AND COALESCE(o.fulfillment_status,'') <> 'cancelled' AND ((o.payment_method='card' AND LOWER(COALESCE(o.payment_status,''))='success') OR (o.payment_method='bank_transfer' AND o.payment_status='bank_confirmed')) AND COALESCE(o.order_number,'')<>'' AND o.order_number !~* '^(DEMO|TEST|SAMPLE)-'";
async function cariBillingRows(db:DB,storeId:number|string,userId:number|null,lock:boolean){
 const result=await db.query("SELECT p.id,p.name,p.tax_number,p.tax_office,p.address,p.city,p.district,u.tax_number AS user_tax_number,l.user_id,(SELECT COUNT(*) FROM dukkan_b2b_party_links x WHERE x.store_id=l.store_id AND x.party_id=l.party_id) AS link_count,first_order.billing_details AS first_billing,first_order.order_number AS first_order_number FROM dukkan_b2b_party_links l JOIN dukkan_parties p ON p.store_id=l.store_id AND p.id=l.party_id JOIN users u ON u.id=l.user_id LEFT JOIN LATERAL (SELECT o.billing_details,o.order_number FROM b2b_orders o WHERE o.user_id=l.user_id AND "+approvedBillingOrderSql+" ORDER BY o.created_at ASC NULLS LAST,o.id::text ASC LIMIT 1) first_order ON TRUE WHERE l.store_id=$1 AND ($2::integer IS NULL OR l.user_id=$2) AND p.type IN ('customer','both') AND u.role='b2b_customer' AND u.is_active=1 AND u.application_status='approved' AND COALESCE(u.company_name,'')<>'Çalışkan B2B - Google Play İnceleme'"+(lock?" FOR UPDATE OF p":""),[storeId,userId]);
 return result.rows;
}
async function persistCariBillingAddress(db:DB,storeId:number|string,p:any,next:ReturnType<typeof cariBillingAddress>){
 if(!next.changed)return false;
 const a=next.address;
 const result=await db.query("UPDATE dukkan_parties SET address=COALESCE(NULLIF(BTRIM(address),''),$3),city=COALESCE(NULLIF(BTRIM(city),''),$4),district=COALESCE(NULLIF(BTRIM(district),''),$5) WHERE store_id=$1 AND id=$2 AND COALESCE(BTRIM(tax_number),'')=$6 AND (SELECT COUNT(*) FROM dukkan_b2b_party_links WHERE store_id=$1 AND party_id=$2)=1 RETURNING id",[storeId,p.id,a.address,a.city,a.district,taxKey(p.tax_number)]);
 return result.rows.length===1;
}
// Separate delivery snapshot, never reuse pickup warehouse or carrier address.
export function cariShippingAddress(p:any,billing:unknown,shipping:unknown,method:unknown){
 const current={address:str(p.shipping_address),city:str(p.shipping_city),district:str(p.shipping_district)};
 const s=shipping&&typeof shipping==="object"?shipping as Record<string,unknown>:{};
 const b=billing&&typeof billing==="object"?billing as Record<string,unknown>:{};
 if(str(method).toLowerCase()==="pickup"||str(s.method).toLowerCase()==="pickup")return {address:current,changed:false};
 return cariBillingAddress({...p,...current},{taxNumber:b.taxNumber,addressLine:s.addressLine||s.address_line||s.address,city:s.city,district:s.district});
}
export async function backfillShippingAddresses(db:DB,storeId:number|string){
 const rows=(await db.query("SELECT p.id,p.tax_number,p.shipping_address,p.shipping_city,p.shipping_district,u.tax_number AS user_tax_number,(SELECT COUNT(*) FROM dukkan_b2b_party_links x WHERE x.store_id=l.store_id AND x.party_id=l.party_id) AS link_count,first_order.billing_details,first_order.shipping_address AS order_shipping,first_order.shipping_method FROM dukkan_b2b_party_links l JOIN dukkan_parties p ON p.store_id=l.store_id AND p.id=l.party_id JOIN users u ON u.id=l.user_id LEFT JOIN LATERAL (SELECT o.billing_details,o.shipping_address,o.shipping_method FROM b2b_orders o WHERE o.user_id=l.user_id AND "+approvedBillingOrderSql+" ORDER BY o.created_at ASC NULLS LAST,o.id::text ASC LIMIT 1) first_order ON TRUE WHERE l.store_id=$1 AND p.type IN ('customer','both') AND u.role='b2b_customer' AND u.is_active=1 AND u.application_status='approved' AND COALESCE(u.company_name,'')<>'Çalışkan B2B - Google Play İnceleme' FOR UPDATE OF p",[storeId])).rows;
 let updated=0;
 for(const p of rows){
  const next=cariShippingAddress(p,p.billing_details,p.order_shipping,p.shipping_method);
  if(!next.changed)continue;
  const r=await db.query("UPDATE dukkan_parties SET shipping_address=COALESCE(NULLIF(BTRIM(shipping_address),''),$3),shipping_city=COALESCE(NULLIF(BTRIM(shipping_city),''),$4),shipping_district=COALESCE(NULLIF(BTRIM(shipping_district),''),$5) WHERE store_id=$1 AND id=$2 AND COALESCE(BTRIM(tax_number),'')=$6 AND (SELECT COUNT(*) FROM dukkan_b2b_party_links WHERE store_id=$1 AND party_id=$2)=1 RETURNING id",[storeId,p.id,next.address.address,next.address.city,next.address.district,taxKey(p.tax_number)]);
  updated+=r.rows.length;
 }
 return updated;
}
export async function backfillB2BCariBillingAddresses(db:DB,storeId:number|string){
 const rows=await cariBillingRows(db,storeId,null,true);
 let updated=0;
 for(const p of rows)if(await persistCariBillingAddress(db,storeId,p,cariBillingAddress(p,p.first_billing)))updated++;
 return updated;
}
// The existing B2B bridge uses the unique Caliskan Group store. Never infer a
// cari from a company name, or use an unrelated store or shared party link.
export async function resolveEdmCariRecipient(db:DB,userId:unknown,billingTax:unknown,persist=false){
 const uid=Number(userId);
 const fail=(reason:string)=>({recipient:null,reason,addressSource:null as string|null});
 if(!Number.isSafeInteger(uid)||uid<1)return fail("B2B müşteri bağlantısı bulunamadı.");
 const stores=(await db.query("SELECT id,name FROM dukkan_stores")).rows.filter(s=>nameKey(s.name)==="caliskan group");
 if(stores.length!==1)return fail("Ana Çalışkan Group mağazası tekil olarak bulunamadı.");
 const sid=stores[0].id;
 const rows=await cariBillingRows(db,sid,uid,persist);
 if(rows.length!==1||Number(rows[0].link_count)!==1)return fail("Bu müşteriye ait tekil bağlı cari hesap bulunamadı. Cari eşleşmesini kontrol edin.");
 const p=rows[0],tax=taxKey(p.tax_number),orderTax=taxKey(billingTax);
 if(!tax||!orderTax||tax!==orderTax||(str(p.user_tax_number)&&taxKey(p.user_tax_number)!==tax))return fail("Cari, müşteri ve sipariş VKN/TCKN bilgileri eşleşmiyor. Cari hesabı kontrol edin.");
 const next=cariBillingAddress(p,p.first_billing);
 if(persist&&next.changed&&!await persistCariBillingAddress(db,sid,p,next))return fail("Cari hesabın adresi kaydedilemedi; tekrar kontrol edin.");
 const a=next.address;
 const recipient={name:str(p.name).slice(0,200),taxId:tax,taxOffice:str(p.tax_office).slice(0,100),city:a.city.slice(0,100),district:a.district.slice(0,100),address:a.address.slice(0,500)};
 if(!recipient.name||!recipient.taxOffice||!recipient.city||!recipient.district||!recipient.address)return fail("Cari hesapta resmi unvan, vergi dairesi veya fatura adresi eksik. İlk onaylı siparişten güvenli biçimde tamamlanamadı.");
 return {recipient,reason:null,addressSource:next.changed?String(p.first_order_number||"ilk onaylı sipariş"):null};
}
export async function syncB2BCustomers(db:Pool,requestedStoreId?:number){
 const c=await db.connect();
 try{
  await c.query("BEGIN");
  await c.query("SELECT pg_advisory_xact_lock(hashtext('dukkan-b2b-customer-sync'))");
  const stores=(await c.query("SELECT id,name FROM dukkan_stores")).rows.filter(s=>nameKey(s.name)==="caliskan group");
  if(stores.length!==1||(requestedStoreId!==undefined&&Number(stores[0].id)!==requestedStoreId)){await c.query("COMMIT");return {status:"not_primary_store",created:0,linked:0,conflicts:0};}
  const sid=stores[0].id;
  const customers=(await c.query("SELECT id,company_name,first_name,last_name,email,username,tax_number,tax_office,phone FROM users WHERE role='b2b_customer' AND is_active=1 AND application_status='approved' AND COALESCE(company_name,'')<>'Çalışkan B2B - Google Play İnceleme' ORDER BY id")).rows as Customer[];
  const parties=(await c.query("SELECT id,type,name,tax_number,email FROM dukkan_parties WHERE store_id=$1 ORDER BY id",[sid])).rows as Party[];
  const existing=new Set((await c.query("SELECT user_id FROM dukkan_b2b_party_links WHERE store_id=$1",[sid])).rows.map(r=>Number(r.user_id)));
  let created=0,linked=0,conflicts=0,already=0;
  for(const u of customers){
   if(existing.has(u.id)){already++;continue;}
   const decision=decideB2BParty(u,parties);
   if(decision.kind==="conflict"){conflicts++;continue;}
   let party:Party;
   if(decision.kind==="link"){
    party=decision.party;
    if(party.type==="supplier"){
     await c.query("UPDATE dukkan_parties SET type='both' WHERE store_id=$1 AND id=$2 AND type='supplier'",[sid,party.id]);
     party.type="both";
    }
    linked++;
   }else{
    party=(await c.query("INSERT INTO dukkan_parties(store_id,type,name,tax_number,tax_office,phone,email,contact_primary) VALUES($1,'customer',$2,$3,$4,$5,$6,$7) RETURNING id,type,name,tax_number,email",[sid,customerName(u),taxKey(u.tax_number)||null,str(u.tax_office)||null,str(u.phone)||null,emailKey(u.email)||emailKey(u.username)||null,[str(u.first_name),str(u.last_name)].filter(Boolean).join(" ")||null])).rows[0];
    parties.push(party);created++;
   }
   await c.query("INSERT INTO dukkan_b2b_party_links(store_id,user_id,party_id) VALUES($1,$2,$3) ON CONFLICT(store_id,user_id) DO NOTHING",[sid,u.id,party.id]);
  }
  const addressesUpdated=await backfillB2BCariBillingAddresses(c,sid);
  const shippingAddressesUpdated=await backfillShippingAddresses(c,sid);
  await c.query("COMMIT");return {status:"synced",eligible:customers.length,created,linked,already,conflicts,addressesUpdated,shippingAddressesUpdated};
 }catch(e){await c.query("ROLLBACK");throw e;}finally{c.release();}
}
const inflight=new Map<number,Promise<unknown>>(),last=new Map<number,number>();
export async function syncB2BCustomersIfDue(db:Pool,storeId:number){
 const active=inflight.get(storeId);if(active)return active;
 if(Date.now()-(last.get(storeId)||0)<60000)return;
 const job=syncB2BCustomers(db,storeId).then(result=>{last.set(storeId,Date.now());return result;}).finally(()=>inflight.delete(storeId));
 inflight.set(storeId,job);return job;
}
