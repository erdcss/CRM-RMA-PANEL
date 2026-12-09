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
  await c.query("COMMIT");return {status:"synced",eligible:customers.length,created,linked,already,conflicts};
 }catch(e){await c.query("ROLLBACK");throw e;}finally{c.release();}
}
const inflight=new Map<number,Promise<unknown>>(),last=new Map<number,number>();
export async function syncB2BCustomersIfDue(db:Pool,storeId:number){
 const active=inflight.get(storeId);if(active)return active;
 if(Date.now()-(last.get(storeId)||0)<60000)return;
 const job=syncB2BCustomers(db,storeId).then(result=>{last.set(storeId,Date.now());return result;}).finally(()=>inflight.delete(storeId));
 inflight.set(storeId,job);return job;
}
