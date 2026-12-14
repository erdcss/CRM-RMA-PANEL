import type {Express,RequestHandler} from "express";
import type {Pool,PoolClient} from "pg";
import {pool} from "./db";
import {ensurePrivateProductSchema,parseAssignedCustomerId} from "./b2b-private-products";
import {notifyMetaCatalogChange} from "./meta-catalog-sync";

// The same catalog product and stock are retained; only its online recipient changes.
// The conditional update rejects concurrent assignment to a different customer.
export const ASSIGN_CUSTOMER_PRODUCT_SQL="UPDATE b2b_products SET assigned_customer_id=$2,updated_at=NOW() WHERE id::text=$1 AND is_active IS DISTINCT FROM FALSE AND (assigned_customer_id IS NULL OR assigned_customer_id=$2) RETURNING id::text AS id,assigned_customer_id";
export const RELEASE_CUSTOMER_PRODUCT_SQL="UPDATE b2b_products SET assigned_customer_id=NULL,updated_at=NOW() WHERE id::text=$1 AND assigned_customer_id=$2 RETURNING id::text AS id,assigned_customer_id";
// The existing recipient FK cascades on customer deletion. Prevent that cascade
// from deleting a linked Dukkan product's catalog record. Unassign first.
export const PROTECT_LINKED_PRIVATE_PRODUCTS_SQL=[
 "CREATE OR REPLACE FUNCTION prevent_linked_private_recipient_delete() RETURNS trigger LANGUAGE plpgsql AS $fn$ DECLARE linked boolean; BEGIN IF to_regclass('public.dukkan_products') IS NOT NULL THEN EXECUTE 'SELECT EXISTS(SELECT 1 FROM b2b_products b JOIN dukkan_products d ON d.b2b_product_id=b.id::text WHERE b.assigned_customer_id=$1)' INTO linked USING OLD.id; IF linked THEN RAISE EXCEPTION 'Önce müşteriye özel bağlı ürünleri genel satışa açın.' USING ERRCODE='23503'; END IF; END IF; RETURN OLD; END $fn$",
 "DO $guard$ BEGIN IF NOT EXISTS(SELECT 1 FROM pg_trigger WHERE tgrelid='users'::regclass AND tgname='protect_linked_private_recipient_delete') THEN CREATE TRIGGER protect_linked_private_recipient_delete BEFORE DELETE ON users FOR EACH ROW EXECUTE FUNCTION prevent_linked_private_recipient_delete(); END IF; END $guard$"
].join(";\n")+";";
let guardReady:Promise<void>|null=null;
function ensureGuard(db:Pool){
 if(!guardReady)guardReady=(async()=>{const c=await db.connect();try{await c.query("BEGIN");await c.query("SELECT pg_advisory_xact_lock(78144629)");await c.query(PROTECT_LINKED_PRIVATE_PRODUCTS_SQL);await c.query("COMMIT");}catch(e){await c.query("ROLLBACK");throw e;}finally{c.release();}})().catch(e=>{guardReady=null;throw e;});
 return guardReady;
}
const fields="id::text AS id,sku,name,price,stock,is_active,assigned_customer_id,units_per_box,min_order_qty";
function customerId(raw:unknown){const parsed=parseAssignedCustomerId(raw);return parsed.ok?parsed.id:null;}
async function account(db:Pick<PoolClient,"query">,id:number,lock=false){
 return (await db.query("SELECT id,company_name,is_active,application_status FROM users WHERE id=$1 AND role='b2b_customer'"+(lock?" FOR UPDATE":""),[id])).rows[0];
}
export function registerCustomerExclusiveProducts(app:Express,requireAdmin:RequestHandler){
 const base="/api/admin/b2b-customers/:id/private-products";
 app.get(base,requireAdmin,async(req,res)=>{
  res.setHeader("Cache-Control","private,no-store");
  const id=customerId(req.params.id);if(!id)return res.status(400).json({error:"Geçersiz müşteri."});
  if(!pool)return res.status(503).json({error:"Veritabanına ulaşılamadı."});
  try{
   await ensurePrivateProductSchema();
   const user=await account(pool,id);if(!user)return res.status(404).json({error:"Müşteri bulunamadı."});
   const q=String(req.query.q||"").trim().slice(0,120),page=Math.max(1,Math.min(100000,Math.floor(Number(req.query.page)||1))),size=40;
   const [assigned,available]=await Promise.all([
    pool.query("SELECT "+fields+" FROM b2b_products WHERE assigned_customer_id=$1 ORDER BY name,id",[id]),
    pool.query("SELECT "+fields+" FROM b2b_products WHERE is_active IS DISTINCT FROM FALSE AND assigned_customer_id IS NULL AND ($1='' OR strpos(lower(concat_ws(' ',name,sku,barcode,brand)),lower($1))>0) ORDER BY name,id LIMIT $2 OFFSET $3",[q,size+1,(page-1)*size])
   ]);
   return res.json({assigned:assigned.rows,available:available.rows.slice(0,size),hasMore:available.rows.length>size,eligible:Number(user.is_active)===1&&user.application_status==="approved"});
  }catch(e){console.error("Customer exclusive product list failed",e);return res.status(500).json({error:"Ürünler alınamadı."});}
 });
 app.patch(base+"/:productId",requireAdmin,async(req,res)=>{
  res.setHeader("Cache-Control","private,no-store");
  const id=customerId(req.params.id),productId=String(req.params.productId||"").trim(),action=req.body?.action;
  if(!id||!productId||productId.length>128||!["assign","release"].includes(action))return res.status(400).json({error:"Geçersiz işlem."});
  if(!pool)return res.status(503).json({error:"Veritabanına ulaşılamadı."});
  try{
   await ensurePrivateProductSchema();await ensureGuard(pool);
   const c=await pool.connect();
   try{
    await c.query("BEGIN");
    const user=await account(c,id,true);
    if(!user){await c.query("ROLLBACK");return res.status(404).json({error:"Müşteri bulunamadı."});}
    if(action==="assign"&&(Number(user.is_active)!==1||user.application_status!=="approved")){await c.query("ROLLBACK");return res.status(409).json({error:"Yalnız aktif ve onaylı müşterilere ürün açılabilir."});}
    const result=await c.query(action==="assign"?ASSIGN_CUSTOMER_PRODUCT_SQL:RELEASE_CUSTOMER_PRODUCT_SQL,[productId,id]);
    if(!result.rowCount){await c.query("ROLLBACK");return res.status(409).json({error:"Ürün artık uygun değil veya başka müşteriye ait. Listeyi yenileyin."});}
    await c.query("COMMIT");
    notifyMetaCatalogChange();
    return res.json({ok:true,...result.rows[0]});
   }catch(e){await c.query("ROLLBACK");throw e;}finally{c.release();}
  }catch(e){console.error("Customer exclusive product update failed",e);return res.status(500).json({error:"Ürün görünürlüğü güncellenemedi."});}
 });
}
