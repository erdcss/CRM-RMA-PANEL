import type {PoolClient} from "pg";
import {z} from "zod";
import {createHash} from "node:crypto";
export const CARI_MOVEMENT_EDIT_SCHEMA_SQL = "ALTER TABLE dukkan_cari_entries ADD COLUMN IF NOT EXISTS corrected_document_date DATE; CREATE TABLE IF NOT EXISTS dukkan_cari_movement_audit(id BIGSERIAL PRIMARY KEY,store_id BIGINT NOT NULL,party_id BIGINT NOT NULL,entry_id BIGINT NOT NULL,actor_id INTEGER NOT NULL,previous_data JSONB NOT NULL,next_data JSONB NOT NULL,reason TEXT NOT NULL,changed_at TIMESTAMPTZ NOT NULL DEFAULT NOW())";
const fail=(message:string,status=409):never=>{throw Object.assign(Error(message),{status});};
const amount=z.number().finite().min(0).max(9999999999).refine(v=>Math.abs(v*100-Math.round(v*100))<.001);
const date=z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(v=>{const d=new Date(v+"T00:00:00Z");return !Number.isNaN(d.getTime())&&d.toISOString().slice(0,10)===v;});
export const movementEditSchema=z.object({token:z.string().length(64),date,debit:amount,credit:amount,description:z.string().trim().min(1).max(500),reason:z.string().trim().max(500).optional().default("")}).refine(v=>v.debit===0||v.credit===0,"Borç veya alacak alanından yalnız biri dolu olmalıdır.");
type Change=z.infer<typeof movementEditSchema>;
type Row=Record<string,any>;
const same=(a:unknown,b:unknown)=>Math.round(Number(a)*100)===Math.round(Number(b)*100);
export function movementEditable(r:Row){
 if(r.invoice_id!=null||r.voided_at||["sale","purchase"].includes(r.archived_kind))return false;
 // Never alter an imported or manually posted invoice via the ledger.
 if(r.payment_id!=null)return r.payment_exists===true&&!r.payment_shared;
 if(r.archived_kind)return ["collection","payment","opening","other","adjustment","debit","credit"].includes(r.archived_kind);
 return true;
}
export function movementToken(r:Row){return createHash("sha256").update(JSON.stringify([String(r.id),r.debit,r.credit,r.description,r.created_at,r.document_date,r.payment_id,r.payment_amount,r.payment_direction,r.payment_method,r.payment_bank_id,r.payment_note,r.payment_document_no,r.import_id,r.import_revision,r.opening_id,r.bank_snapshot])).digest("hex");}
export const CARI_MOVEMENT_FIELDS="e.id,e.debit,e.credit,e.description,e.created_at,e.invoice_id,e.payment_id,COALESCE(a.document_date,p.paid_on,o.opened_on,e.corrected_document_date,e.created_at::date)::text AS document_date,a.id AS import_id,a.kind AS archived_kind,a.voided_at,a.revision AS import_revision,o.entry_id AS opening_id,p.id IS NOT NULL AS payment_exists,p.amount AS payment_amount,p.direction AS payment_direction,p.method AS payment_method,p.bank_id AS payment_bank_id,p.note AS payment_note,p.document_no AS payment_document_no,EXISTS(SELECT 1 FROM dukkan_cari_entries ee WHERE ee.store_id=e.store_id AND ee.payment_id=e.payment_id AND ee.id<>e.id) AS payment_shared,COALESCE((SELECT jsonb_agg(to_jsonb(b) ORDER BY b.id) FROM dukkan_bank_movements b WHERE b.store_id=e.store_id AND b.payment_id=e.payment_id),'[]'::jsonb) AS bank_snapshot";
export const CARI_MOVEMENT_JOINS=" LEFT JOIN dukkan_cari_import_entries a ON a.entry_id=e.id AND a.store_id=e.store_id AND a.party_id=e.party_id LEFT JOIN dukkan_payments p ON p.id=e.payment_id AND p.store_id=e.store_id AND p.party_id=e.party_id LEFT JOIN dukkan_cari_openings o ON o.entry_id=e.id AND o.store_id=e.store_id AND o.party_id=e.party_id ";
export function movementPreview(r:Row){return {id:r.id,debit:r.debit,credit:r.credit,description:r.description,created_at:r.created_at,document_date:r.document_date,editable:movementEditable(r),edit_token:movementToken(r),payment_direction:r.payment_direction,archived_kind:r.archived_kind};}
async function lockMovement(c:PoolClient,sid:number,partyId:number,entryId:number){
 // Serialize with the same party lock used by payment creation.
 const party=await c.query("SELECT id FROM dukkan_parties WHERE store_id=$1 AND id=$2 FOR UPDATE",[sid,partyId]);
 if(!party.rowCount)fail("Cari hesap bulunamadı.",404);
 const locked=await c.query("SELECT * FROM dukkan_cari_entries WHERE store_id=$1 AND party_id=$2 AND id=$3 FOR UPDATE",[sid,partyId,entryId]);
 if(!locked.rowCount)fail("Cari hareket bulunamadı.",404);
 const entry=locked.rows[0];
 if(entry.payment_id!=null){
  await c.query("SELECT id FROM dukkan_payments WHERE store_id=$1 AND party_id=$2 AND id=$3 FOR UPDATE",[sid,partyId,entry.payment_id]);
  await c.query("SELECT id FROM dukkan_bank_movements WHERE store_id=$1 AND payment_id=$2 ORDER BY id FOR UPDATE",[sid,entry.payment_id]);
 }
 await c.query("SELECT id FROM dukkan_cari_import_entries WHERE store_id=$1 AND party_id=$2 AND entry_id=$3 FOR UPDATE",[sid,partyId,entryId]);
 await c.query("SELECT entry_id FROM dukkan_cari_openings WHERE store_id=$1 AND party_id=$2 AND entry_id=$3 FOR UPDATE",[sid,partyId,entryId]);
 const read=async()=> (await c.query("SELECT "+CARI_MOVEMENT_FIELDS+" FROM dukkan_cari_entries e "+CARI_MOVEMENT_JOINS+" WHERE e.store_id=$1 AND e.party_id=$2 AND e.id=$3",[sid,partyId,entryId])).rows[0];
 const prev=await read();
 return {prev,read};
}
export async function editCariMovement(c:PoolClient,sid:number,partyId:number,entryId:number,actor:number,change:Change){
 const {prev,read}=await lockMovement(c,sid,partyId,entryId);
 if(!movementEditable(prev))fail("Bu hareket faturaya veya başka bir kayda bağlı. İlgili belge üzerinden düzenleyin.",403);
 if(movementToken(prev)!==change.token)fail("Hareket değişmiş. Cari kartını yenileyip tekrar deneyin.");
 const value=change.debit+change.credit;
 const direction=prev.payment_direction||prev.archived_kind;
 if(["payment","collection"].includes(direction)){
  if((direction==="payment"&&change.credit!==0)||(direction==="collection"&&change.debit!==0)||value<=0)fail("Ödeme/tahsilat yönü korunmalı ve tutar sıfırdan büyük olmalıdır.",400);
 }
 if(prev.payment_id!=null){
  if(!same(prev.payment_amount,Number(prev.debit)+Number(prev.credit)))fail("Ödeme ile cari hareket tutarı tutarsız. Önce bağlı kayıtlar kontrol edilmeli.");
  const bank=prev.bank_snapshot as Row[];
  if(prev.payment_method==="bank"){
   const expected=direction==="collection"?Number(prev.payment_amount):-Number(prev.payment_amount);
   if(bank.length!==1||String(bank[0].bank_id)!==String(prev.payment_bank_id)||!same(bank[0].amount,expected))fail("Banka bağlantısı tutarsız. Banka kaydını kontrol edin.");
   await c.query("UPDATE dukkan_bank_movements SET amount=$3,note=$4 WHERE store_id=$1 AND id=$2",[sid,bank[0].id,direction==="collection"?value:-value,change.description]);
  }else if(bank.length)fail("Ödeme türü ve banka kaydı tutarsız.");
  await c.query("UPDATE dukkan_payments SET amount=$4,paid_on=$5::date,note=$6 WHERE store_id=$1 AND party_id=$2 AND id=$3",[sid,partyId,prev.payment_id,value,change.date,change.description]);
 }
 if(prev.import_id!=null)await c.query("UPDATE dukkan_cari_import_entries SET document_date=$4::date,source_description=$5,revision=revision+1,edited_at=NOW(),edited_by=$6 WHERE store_id=$1 AND party_id=$2 AND id=$3",[sid,partyId,prev.import_id,change.date,change.description,actor]);
 if(prev.opening_id!=null)await c.query("UPDATE dukkan_cari_openings SET opened_on=$4::date WHERE store_id=$1 AND party_id=$2 AND entry_id=$3",[sid,partyId,entryId,change.date]);
 // Keep the original creation timestamp. Store the corrected document date separately
 // for non-invoice records, so reports use the same date as the card.
 await c.query("UPDATE dukkan_cari_entries SET debit=$4,credit=$5,description=$6,corrected_document_date=$7::date WHERE store_id=$1 AND party_id=$2 AND id=$3",[sid,partyId,entryId,change.debit,change.credit,change.description,change.date]);
 const next=await read();
 await c.query("INSERT INTO dukkan_cari_movement_audit(store_id,party_id,entry_id,actor_id,previous_data,next_data,reason) VALUES($1,$2,$3,$4,$5::jsonb,$6::jsonb,$7)",[sid,partyId,entryId,actor,JSON.stringify(prev),JSON.stringify(next),change.reason]);
 return movementPreview(next);
}
export const movementDeleteSchema=z.object({token:z.string().length(64),reason:z.string().trim().max(500).optional().default("")});
/** Remove a non-invoice movement together with its own payment and bank record, so
 * the account, cash and bank balances stay consistent. The audit keeps all of them. */
export async function deleteCariMovement(c:PoolClient,sid:number,partyId:number,entryId:number,actor:number,input:z.infer<typeof movementDeleteSchema>){
 // Same lock as statement and Excel imports, which also write these rows.
 await c.query("SELECT pg_advisory_xact_lock($1,$2)",[31031,sid]);
 const {prev}=await lockMovement(c,sid,partyId,entryId);
 if(!movementEditable(prev))fail("Bu hareket faturaya veya başka bir kayda bağlı. İlgili belge üzerinden silin.",403);
 if(movementToken(prev)!==input.token)fail("Hareket değişmiş. Cari kartını yenileyip tekrar deneyin.");
 const bank=(prev.bank_snapshot||[]) as Row[];
 if(prev.payment_id!=null&&bank.length>(prev.payment_method==="bank"?1:0))fail("Ödeme ile banka kaydı tutarsız. Önce banka kaydını kontrol edin.");
 await c.query("INSERT INTO dukkan_cari_movement_audit(store_id,party_id,entry_id,actor_id,previous_data,next_data,reason) VALUES($1,$2,$3,$4,$5::jsonb,$6::jsonb,$7)",[sid,partyId,entryId,actor,JSON.stringify(prev),JSON.stringify({deleted:true}),input.reason]);
 await c.query("DELETE FROM dukkan_cari_excel_rows WHERE store_id=$1 AND entry_id=$2",[sid,entryId]);
 if(prev.import_id!=null){
  await c.query("DELETE FROM dukkan_archive_invoice_audit WHERE store_id=$1 AND import_entry_id=$2",[sid,prev.import_id]);
  await c.query("DELETE FROM dukkan_cari_import_lines WHERE import_entry_id=$1",[prev.import_id]);
  await c.query("DELETE FROM dukkan_cari_import_entries WHERE store_id=$1 AND party_id=$2 AND id=$3",[sid,partyId,prev.import_id]);
 }
 if(prev.opening_id!=null)await c.query("DELETE FROM dukkan_cari_openings WHERE store_id=$1 AND party_id=$2 AND entry_id=$3",[sid,partyId,entryId]);
 const removed=await c.query("DELETE FROM dukkan_cari_entries WHERE store_id=$1 AND party_id=$2 AND id=$3",[sid,partyId,entryId]);
 if(removed.rowCount!==1)fail("Cari hareket silinemedi. Sayfayı yenileyip tekrar deneyin.");
 if(prev.payment_id!=null){
  await c.query("DELETE FROM dukkan_bank_movements WHERE store_id=$1 AND payment_id=$2",[sid,prev.payment_id]);
  await c.query("DELETE FROM dukkan_payments WHERE store_id=$1 AND party_id=$2 AND id=$3",[sid,partyId,prev.payment_id]);
 }
 return {id:prev.id,deleted:true,bankUpdated:bank.length>0};
}
