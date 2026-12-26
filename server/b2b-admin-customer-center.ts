import {createHash,randomUUID} from "node:crypto";
import {ensureMarketingSchema} from "./b2b-whatsapp-marketing";
import type {Express,RequestHandler,Request} from "express";
import {storage} from "./storage";
import {pool} from "./db";
import {ensureInvoiceMailTables} from "./b2b-invoice-mail";
import {normalizeTaxNumber} from "../shared/tax-number";
import {changeB2BTaxNumber} from "./b2b-tax-number-change";
import {canReviewB2BApplication,latestB2BRejection} from "./b2b-application-rejection";

const eligible=(u:any)=>u?.role==="b2b_customer" && u.companyName!=="Çalışkan B2B - Apple İnceleme" && u.companyName!=="Çalışkan B2B - Google Play İnceleme"
  && ["pending","approved","rejected"].includes(String(u.applicationStatus));
const safe=(u:any)=>({
  id:u.id,username:u.username,email:u.email,phone:u.phone,companyName:u.companyName,
  firstName:u.firstName,lastName:u.lastName,companyCategory:u.companyCategory,
  taxNumber:u.taxNumber,taxOffice:u.taxOffice,taxVerified:u.taxVerified===1,
  applicationStatus:u.applicationStatus,isActive:u.isActive===1,
  mustChangePassword:u.mustChangePassword===1,createdAt:u.createdAt,
  approvedAt:u.approvedAt,credentialsSentAt:u.credentialsSentAt,
});
const validId=(raw:unknown)=>{
  const v=String(raw||"");
  return /^[1-9]\d{0,9}$/.test(v)&&Number.isSafeInteger(Number(v))?Number(v):null;
};
function fail(res:any,error:unknown){
  console.error("[b2b-admin-customer-center]",error);
  return res.status(500).json({error:"B2B müşteri verileri alınamadı."});
}
const noStore=(res:any)=>res.setHeader("Cache-Control","private, no-store");

export function registerB2BAdminCustomerCenter(app:Express,requireAdmin:RequestHandler, sessionUserId:(req:Request)=>number|undefined,
  sendMail:(message:{to:string;subject:string;text:string;html:string})=>Promise<void>,mailReady:()=>boolean) {
  let remindersReady=false;
  app.post("/api/admin/b2b-customers/:id/password-reminder",requireAdmin,async(req,res)=>{
    noStore(res);
    const id=validId(req.params.id);
    if(!id||req.body?.confirmed!==true)return res.status(400).json({error:"Gönderim onayı gerekli."});
    if(!pool||!mailReady())return res.status(503).json({error:"Veritabanı veya e-posta servisi hazır değil."});
    try{
      const u=await storage.getUser(id);
      const to=u?.email?.trim()||"";
      if(!u||!eligible(u)||u.applicationStatus!=="approved"||u.isActive!==1||u.mustChangePassword!==1||
        !/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(to)||to!==req.body.email){
        return res.json({status:"skipped"});
      }
      if(!remindersReady){
        await pool.query(`CREATE TABLE IF NOT EXISTS b2b_password_reminders (
          mailbox_hash text PRIMARY KEY, claimed_at timestamptz NOT NULL, claim_id text NOT NULL
        )`);
        remindersReady=true;
      }
      const key=createHash("sha256").update(to.toLowerCase()).digest("hex");
      const claim=randomUUID();
      // Recheck at reservation time. Concurrent admins share a single rolling cooldown.
      const reserved=await pool.query(`INSERT INTO b2b_password_reminders(mailbox_hash,claimed_at,claim_id)
        SELECT $1,now(),$2 FROM users WHERE id=$3 AND email=$4 AND role='b2b_customer'
          AND application_status='approved' AND is_active=1 AND must_change_password=1
        ON CONFLICT(mailbox_hash) DO UPDATE SET claimed_at=now(),claim_id=excluded.claim_id
          WHERE b2b_password_reminders.claimed_at <= now()-interval '24 hours'
        RETURNING claim_id`,[key,claim,id,u.email]);
      if(!reserved.rowCount)return res.json({status:"skipped"});
      const intro="Çalışkan B2B hesabınız onaylandı. İlk şifrenizi oluşturmak için daha önce e-posta ile gönderdiğimiz tek kullanımlık şifreyle giriş yapın.";
      const help="Şifrenizi bulamıyorsanız giriş ekranında “Şifremi Unuttum” seçeneğini kullanabilirsiniz.";
      const url="https://b2b.ecalisgan.com/uye-girisi";
      try{
        await sendMail({to,subject:"Çalışkan B2B hesabınız için ilk şifrenizi oluşturun",
          text:["Merhaba,",intro,url,help,"Çalışkan B2B"].join("\n\n"),
          html:`<div style="font:16px/1.6 Arial,sans-serif;color:#172033"><p>Merhaba,</p><p>${intro}</p>
            <a href="${url}" style="display:inline-block;background:#1d4ed8;color:white;padding:10px 18px;border-radius:8px">Çalışkan B2B’ye giriş yap</a>
            <p>${help}</p><p>Çalışkan B2B</p></div>`});
      }catch{
        await pool.query("DELETE FROM b2b_password_reminders WHERE mailbox_hash=$1 AND claim_id=$2",[key,claim]);
        return res.json({status:"failed"});
      }
      return res.json({status:"sent"});
    }catch{
      return res.status(500).json({error:"Hatırlatma işlemi tamamlanamadı."});
    }
  });

  app.patch("/api/admin/b2b-customer-center/:id/phone",requireAdmin,async(req,res)=>{
    noStore(res);
    const id=validId(req.params.id),actor=Number(sessionUserId(req)||0);
    const raw=typeof req.body?.phone==="string"?req.body.phone.trim():"";
    const normalize=(v:string)=>{const d=v.replace(/\D/g,"");return /^5\d{9}$/.test(d)?"90"+d:/^05\d{9}$/.test(d)?"9"+d:d;};
    const phone=normalize(raw);
    if(!id||!/^\+?[0-9 ()-]{10,24}$/.test(raw)||!/^905\d{9}$/.test(phone))return res.status(400).json({error:"Geçerli Türkiye cep telefonu girin."});
    if(!actor||!pool)return res.status(503).json({error:"Yönetici oturumu veya veritabanı erişimi yok."});
    try{
      await ensureMarketingSchema();
      const c=await pool.connect();
      try{
        await c.query("BEGIN");
        await c.query("SELECT pg_advisory_xact_lock(hashtext('b2b_customer_phone_change'))");
        const old=(await c.query("SELECT id,role,phone,company_name FROM users WHERE id=$1 FOR UPDATE",[id])).rows[0];
        if(!old||old.role!=="b2b_customer"||["Çalışkan B2B - Apple İnceleme","Çalışkan B2B - Google Play İnceleme"].includes(old.company_name)){await c.query("ROLLBACK");return res.status(404).json({error:"Firma bulunamadı."});}
        const duplicate=await c.query("SELECT id FROM users WHERE id<>$1 AND RIGHT(regexp_replace(COALESCE(phone,''),'[^0-9]','','g'),10)=RIGHT($2,10) LIMIT 1",[id,phone]);
        if(duplicate.rowCount){await c.query("ROLLBACK");return res.status(409).json({error:"Bu numara başka bir hesapta kayıtlı."});}
        if(normalize(String(old.phone||""))!==phone){
          await c.query("UPDATE b2b_wa_marketing_consent SET opted_in=FALSE,agreed_at=NULL,updated_at=NOW() WHERE user_id=$1",[id]);
          await c.query("UPDATE b2b_wa_marketing_deliveries SET status='skipped',error_code='phone_changed',updated_at=NOW() WHERE user_id=$1 AND status='pending'",[id]);
        }
        await c.query("CREATE TABLE IF NOT EXISTS b2b_phone_change_audit(id BIGSERIAL PRIMARY KEY,customer_id INTEGER NOT NULL,admin_id INTEGER NOT NULL,old_phone TEXT,new_phone TEXT NOT NULL,created_at TIMESTAMPTZ NOT NULL DEFAULT NOW())");
        await c.query("UPDATE users SET phone=$2 WHERE id=$1",[id,phone]);
        await c.query("INSERT INTO b2b_phone_change_audit(customer_id,admin_id,old_phone,new_phone) VALUES($1,$2,$3,$4)",[id,actor,old.phone,phone]);
        await c.query("COMMIT");
        return res.json({ok:true,phone});
      }catch(e){await c.query("ROLLBACK").catch(()=>{});throw e;}finally{c.release();}
    }catch(e){return fail(res,e);}
  });
  app.patch("/api/admin/b2b-customer-center/:id/tax-number",requireAdmin,async(req,res)=>{
    noStore(res);
    const id=validId(req.params.id),actor=Number(sessionUserId(req)||0);
    const taxNumber=normalizeTaxNumber(req.body?.taxNumber);
    if(!id)return res.status(400).json({error:"Geçersiz firma numarası."});
    if(!taxNumber)return res.status(400).json({error:"Vergi numarası geçersiz. 10 haneli VKN veya 11 haneli TCKN girin; rakamları kontrol edin."});
    if(!actor||!pool)return res.status(503).json({error:"Yönetici oturumu veya veritabanı erişimi yok."});
    try{
      const c=await pool.connect();
      try{
        const result=await changeB2BTaxNumber(c,{id,actor,taxNumber});
        return result.ok?res.json(result):res.status(result.status).json({error:result.error});
      }finally{c.release();}
    }catch(error){console.error("[b2b-tax-number]",error);return res.status(500).json({error:"Vergi numarası kaydedilemedi."});}
  });
    app.get("/api/admin/b2b-customers",requireAdmin,async(_req,res)=>{
    noStore(res);
    try {
      const users=await storage.listUsers();
      return res.json(users.filter(u=>eligible(u)&&u.applicationStatus==="approved"&&u.isActive===1).map(safe));
    }catch(error){return fail(res,error);}
  });

  // Manual tax verification is an authenticated administrator action, never a public
  // taxpayer-service response. Record the actor and previous values for accountability.
  // Explicit manual review. CheckUser is e-invoice registry evidence, not proof of
  // a tax office, a legal address, or applicant ownership.
  app.patch("/api/admin/b2b-customer-center/:id/tax-review",requireAdmin,async(req,res)=>{
    noStore(res);
    const id=validId(req.params.id),actor=Number(sessionUserId(req)||0);
    const body=req.body||{};
    const read=(key:string,max:number)=>typeof body[key]==="string"?body[key].trim().slice(0,max):"";
    const taxNumber=read("taxNumber",20),taxOffice=read("taxOffice",180),companyName=read("companyName",240);
    const addressLine=read("addressLine",700),city=read("city",100),district=read("district",100);
    if(!id||!actor||body.confirmed!==true||!/^\d{10,11}$/.test(taxNumber)||taxOffice.length<2||
       (body.saveCompany===true&&companyName.length<2)||
       (body.saveAddress===true&&(!city||!district||addressLine.length<5))||
       typeof body.saveCompany!=="boolean"||typeof body.saveAddress!=="boolean"){
      return res.status(400).json({error:"Vergi dairesini, seçili bilgileri ve manuel teyidi kontrol edin."});
    }
    if(!pool)return res.status(503).json({error:"Veritabanı erişilemiyor."});
    try{
      const c=await pool.connect();
      try{
        await c.query("BEGIN");
        const old=(await c.query("SELECT id,role,company_name,phone,tax_number,tax_office,tax_verified,application_status,is_active FROM users WHERE id=$1 FOR UPDATE",[id])).rows[0];
        if(!old||old.role!=="b2b_customer"||["Çalışkan B2B - Apple İnceleme","Çalışkan B2B - Google Play İnceleme"].includes(old.company_name)){
          await c.query("ROLLBACK");return res.status(404).json({error:"Firma bulunamadı."});
        }
        if(!canReviewB2BApplication(old.application_status,old.is_active)||String(old.tax_number||"")!==taxNumber){
          await c.query("ROLLBACK");return res.status(409).json({error:"Başvuru veya vergi numarası değişti. Sayfayı yenileyin."});
        }
        await c.query("CREATE TABLE IF NOT EXISTS b2b_tax_verification_audit (id BIGSERIAL PRIMARY KEY,customer_id INTEGER NOT NULL,admin_id INTEGER NOT NULL,old_tax_office TEXT,new_tax_office TEXT,old_verified BOOLEAN NOT NULL,new_verified BOOLEAN NOT NULL,note TEXT,created_at TIMESTAMPTZ DEFAULT NOW())");
        const title=body.saveCompany?companyName:old.company_name;
        await c.query("UPDATE users SET tax_office=$2,tax_verified=1,company_name=$3 WHERE id=$1",[id,taxOffice,title]);
        let addressId:number|null=null;
        if(body.saveAddress){
          // Do not change any existing delivery/default address; avoid duplicate on retry.
          const existing=await c.query("SELECT id FROM b2b_addresses WHERE user_id=$1 AND city=$2 AND district=$3 AND address_line=$4 LIMIT 1",[id,city,district,addressLine]);
          if(existing.rows[0])addressId=Number(existing.rows[0].id);
          else{
            const inserted=await c.query("INSERT INTO b2b_addresses(user_id,title,recipient,phone,city,district,address_line,is_default) VALUES($1,'Vergi adresi (manuel teyit)',$2,$3,$4,$5,$6,FALSE) RETURNING id",[id,title||null,old.phone||null,city,district,addressLine]);
            addressId=Number(inserted.rows[0].id);
          }
        }
        const note=JSON.stringify({method:"manual_review",companyBefore:old.company_name,companyAfter:title,addressId}).slice(0,2000);
        await c.query("INSERT INTO b2b_tax_verification_audit(customer_id,admin_id,old_tax_office,new_tax_office,old_verified,new_verified,note) VALUES($1,$2,$3,$4,$5,TRUE,$6)",[id,actor,old.tax_office,taxOffice,old.tax_verified===1,note]);
        await c.query("COMMIT");
        return res.json({ok:true,verificationMethod:"manual",addressId,taxVerified:true});
      }catch(error){await c.query("ROLLBACK").catch(()=>{});throw error;}finally{c.release();}
    }catch{ return res.status(500).json({error:"Vergi bilgileri kaydedilemedi."}); }
  });
  app.patch("/api/admin/b2b-customer-center/:id/tax",requireAdmin,async(req,res)=>{
    noStore(res);
    const id=validId(req.params.id);
    if(!id)return res.status(400).json({error:"Geçersiz firma numarası."});
    const taxOffice=typeof req.body?.taxOffice==="string" ? req.body.taxOffice.trim().slice(0,180) : "";
    const verified=req.body?.taxVerified;
    const note=typeof req.body?.note==="string" ? req.body.note.trim().slice(0,500) : "";
    if(typeof verified!=="boolean" || (verified && taxOffice.length<2)){
      return res.status(400).json({error:"Vergi dairesi ve manuel teyit durumunu kontrol edin."});
    }
    const actor=Number(sessionUserId(req)||0);
    if(!actor)return res.status(401).json({error:"Yönetici oturumu gerekiyor."});
    if(!pool)return res.status(503).json({error:"Veritabanı erişilemiyor."});
    const transaction=await pool.connect();
    try {
      await transaction.query("BEGIN");
      const existing=await transaction.query(
        "SELECT id,role,tax_office,tax_verified FROM users WHERE id=$1 FOR UPDATE",[id],
      );
      if(existing.rows[0]?.role!=="b2b_customer"){
        await transaction.query("ROLLBACK");
        return res.status(404).json({error:"B2B firması bulunamadı."});
      }
      await transaction.query(
        "CREATE TABLE IF NOT EXISTS b2b_tax_verification_audit ("+
        "id BIGSERIAL PRIMARY KEY,customer_id INTEGER NOT NULL,admin_id INTEGER NOT NULL,"+
        "old_tax_office TEXT,new_tax_office TEXT,old_verified BOOLEAN NOT NULL,"+
        "new_verified BOOLEAN NOT NULL,note TEXT,created_at TIMESTAMPTZ DEFAULT NOW())",
      );
      await transaction.query("UPDATE users SET tax_office=$2,tax_verified=$3 WHERE id=$1",
        [id,taxOffice||null,verified?1:0]);
      await transaction.query(
        "INSERT INTO b2b_tax_verification_audit "+
        "(customer_id,admin_id,old_tax_office,new_tax_office,old_verified,new_verified,note) "+
        "VALUES($1,$2,$3,$4,$5,$6,$7)",
        [id,actor,existing.rows[0].tax_office,taxOffice||null,existing.rows[0].tax_verified===1,verified,note||null],
      );
      await transaction.query("COMMIT");
      return res.json({ok:true,taxOffice:taxOffice||null,taxVerified:verified,
        verificationMethod:verified?"manual":"unverified"});
    }catch(error){
      await transaction.query("ROLLBACK").catch(()=>{});
      return fail(res,error);
    }finally{transaction.release();}
  });

  app.get("/api/admin/b2b-customer-center/:id",requireAdmin,async(req,res)=>{
    noStore(res);
    const id=validId(req.params.id);
    if(!id)return res.status(400).json({error:"Geçersiz firma numarası."});
    try {
      const user=await storage.getUser(id);
      if(!eligible(user))return res.status(404).json({error:"B2B firması bulunamadı."});
      const customer={...safe(user),
        rejection:user?.applicationStatus==="rejected"?await latestB2BRejection(id):null};
      const empty={orderCount:0,orderTotal:0,paidTotal:0,awaitingPayment:0,
        returnCount:0,invoiceCount:0,invoiceTotal:0,supportCount:0,openSupport:0,
        addressCount:0,ledgerEntryCount:0};
      if(customer.applicationStatus!=="approved"||!pool) {
        return res.json({customer,stats:empty,orders:[],returns:[],invoices:[],support:[],addresses:[],ledger:[]});
      }
      const email=String(user!.email||user!.username||"").toLowerCase();
      // Legacy orders without a user_id can still be matched by their original email.
      const ordersQuery=`FROM b2b_orders o WHERE (o.user_id=$1 OR
         (o.user_id IS NULL AND LOWER(COALESCE(o.customer_email,''))=$2))
         AND COALESCE(o.status,'') <> 'payment_failed'
         AND COALESCE(o.payment_status,'') NOT IN ('FAILURE','initialize_failed')
         AND COALESCE(o.payment_status,'') NOT LIKE '3ds_failed%'`;
      await ensureInvoiceMailTables(pool as any);
      const [s,orders,returns,invoices,support,addresses,misc,reg]=await Promise.all([
        pool.query(`SELECT COUNT(*)::int AS count,
          COALESCE(SUM(o.total_amount),0)::text AS order_total,
          COALESCE(SUM(CASE WHEN o.payment_status IN ('SUCCESS','bank_confirmed')
            THEN o.total_amount ELSE 0 END),0)::text AS paid_total,
          COUNT(*) FILTER (WHERE o.payment_status IS NULL OR
            o.payment_status NOT IN ('SUCCESS','bank_confirmed'))::int AS awaiting_payment
          `+ordersQuery,[id,email]),
        pool.query(`SELECT o.id::text,o.order_number,o.status,o.item_count,o.total_amount::text,
          o.payment_status,o.payment_method,o.shipping_method,o.created_at
          `+ordersQuery+` ORDER BY o.created_at DESC,o.id DESC LIMIT 100`,[id,email]),
        pool.query(`SELECT id::text,order_number,status,reason,created_at FROM b2b_returns
          WHERE user_id=$1 ORDER BY created_at DESC,id DESC LIMIT 100`,[id]),
        pool.query(`SELECT i.id::text,i.invoice_number,i.order_number,i.total_amount::text,i.created_at,
          COALESCE(i.source,'manual') AS source,
          COALESCE(i.download_url LIKE '/api/b2b/invoices/%/file',FALSE) AS has_file,
          mail.state AS mail_state,mail.sent_at AS mail_sent_at
          FROM b2b_invoices i LEFT JOIN LATERAL (SELECT m.state,m.sent_at FROM b2b_invoice_mails m
            WHERE m.invoice_id=i.id AND m.user_id=i.user_id ORDER BY m.id DESC LIMIT 1) mail ON TRUE
          WHERE i.user_id=$1 ORDER BY i.created_at DESC,i.id DESC LIMIT 100`,[id]),
        pool.query(`SELECT id::text,subject,status,created_at FROM b2b_support_tickets
          WHERE user_id=$1 ORDER BY created_at DESC,id DESC LIMIT 100`,[id]),
        pool.query(`SELECT id::text,title,recipient,phone,city,district,address_line,postal_code,
          is_default,created_at FROM b2b_addresses
          WHERE user_id=$1 ORDER BY is_default DESC,created_at DESC LIMIT 50`,[id]),
        pool.query(`SELECT
          (SELECT COUNT(*)::int FROM b2b_returns WHERE user_id=$1) AS returns,
          (SELECT COUNT(*)::int FROM b2b_invoices WHERE user_id=$1) AS invoices,
          (SELECT COALESCE(SUM(total_amount),0)::text FROM b2b_invoices WHERE user_id=$1) AS invoice_total,
          (SELECT COUNT(*)::int FROM b2b_support_tickets WHERE user_id=$1) AS support,
          (SELECT COUNT(*)::int FROM b2b_support_tickets WHERE user_id=$1 AND status IN ('open','pending')) AS open_support,
          (SELECT COUNT(*)::int FROM b2b_addresses WHERE user_id=$1) AS addresses`,[id]),
        pool.query("SELECT to_regclass('public.b2b_ledger_entries') IS NOT NULL AS registered"),
      ]);
      let ledger:any[]=[];
      let ledgerEntryCount=0;
      if(reg.rows[0]?.registered){
        const [items,ct]=await Promise.all([
          pool.query(`SELECT e.id::text,e.type,e.amount_cents::text,e.description,
            e.effective_on,e.created_at,e.voided_at,c.name AS contact_name
            FROM b2b_ledger_entries e
            JOIN b2b_ledger_contacts c ON c.id=e.contact_id AND c.user_id=e.user_id
            WHERE e.user_id=$1 ORDER BY e.created_at DESC,e.id DESC LIMIT 100`,[id]),
          pool.query("SELECT COUNT(*)::int AS count FROM b2b_ledger_entries WHERE user_id=$1",[id]),
        ]);
        ledger=items.rows;
        ledgerEntryCount=Number(ct.rows[0]?.count||0);
      }
      const a=s.rows[0]||{},b=misc.rows[0]||{};
      return res.json({customer,stats:{
        orderCount:Number(a.count||0),orderTotal:Number(a.order_total||0),
        paidTotal:Number(a.paid_total||0),awaitingPayment:Number(a.awaiting_payment||0),
        returnCount:Number(b.returns||0),invoiceCount:Number(b.invoices||0),
        invoiceTotal:Number(b.invoice_total||0),supportCount:Number(b.support||0),
        openSupport:Number(b.open_support||0),addressCount:Number(b.addresses||0),
        ledgerEntryCount,
      },orders:orders.rows,returns:returns.rows,invoices:invoices.rows,
        support:support.rows,addresses:addresses.rows,ledger,
        listLimit:100});
    }catch(error){return fail(res,error);}
  });

  // All rows are pageable, unlike the 100-row overview. Payment card data,
  // passwords and private authentication tokens are excluded.
  app.get("/api/admin/b2b-customer-center/:id/activity",requireAdmin,async(req,res)=>{
    noStore(res);
    const id=validId(req.params.id);
    if(!id)return res.status(400).json({error:"Geçersiz firma numarası."});
    const page=Math.max(1,Math.min(10000,Number.parseInt(String(req.query.page||"1"),10)||1));
    try {
      const user=await storage.getUser(id);
      if(!eligible(user))return res.status(404).json({error:"B2B firması bulunamadı."});
      if(!pool||user!.applicationStatus!=="approved")return res.json({rows:[],page,total:0,hasMore:false});
      const email=String(user!.email||user!.username||"").toLowerCase();
      const reg=await pool.query("SELECT to_regclass('public.b2b_ledger_entries') IS NOT NULL AS registered");
      const ledgerSql=reg.rows[0]?.registered ? `
        UNION ALL SELECT e.id::text,'ledger'::text,
          (CASE e.type WHEN 'debt' THEN 'Borç' WHEN 'payment' THEN 'Ödeme'
            WHEN 'receivable' THEN 'Alacak' ELSE 'Tahsilat' END)::text,
          LEFT(COALESCE(c.name,'')||' · '||COALESCE(e.description,''),240),
          (e.amount_cents::numeric/100)::text,
          (CASE WHEN e.voided_at IS NOT NULL THEN 'voided' ELSE e.type END)::text,e.created_at
          FROM b2b_ledger_entries e
          LEFT JOIN b2b_ledger_contacts c ON c.id=e.contact_id AND c.user_id=e.user_id
          WHERE e.user_id=$1` : "";
      const query=`WITH events AS (
        SELECT o.id::text AS id,'order'::text AS type,'Sipariş'::text AS title,
          LEFT(COALESCE(o.order_number,''),240) AS detail,o.total_amount::text AS amount,
          COALESCE(o.payment_status,o.status,'')::text AS status,o.created_at AS happened_at
          FROM b2b_orders o WHERE (o.user_id=$1 OR
            (o.user_id IS NULL AND LOWER(COALESCE(o.customer_email,''))=$2))
        UNION ALL SELECT r.id::text,'return'::text,'İade talebi'::text,
          LEFT(COALESCE(r.order_number,'')||' · '||COALESCE(r.reason,''),240),
          NULL::text,COALESCE(r.status,''),r.created_at
          FROM b2b_returns r WHERE r.user_id=$1
        UNION ALL SELECT i.id::text,'invoice'::text,'Fatura'::text,
          LEFT(COALESCE(i.invoice_number,'')||' · '||COALESCE(i.order_number,''),240),
          i.total_amount::text,'issued'::text,i.created_at
          FROM b2b_invoices i WHERE i.user_id=$1
        UNION ALL SELECT t.id::text,'support'::text,'Destek talebi'::text,
          LEFT(COALESCE(t.subject,''),240),NULL::text,COALESCE(t.status,''),t.created_at
          FROM b2b_support_tickets t WHERE t.user_id=$1
        UNION ALL SELECT a.id::text,'address'::text,'Adres eklendi'::text,
          LEFT(COALESCE(a.title,'')||' · '||COALESCE(a.city,''),240),
          NULL::text,'saved'::text,a.created_at
          FROM b2b_addresses a WHERE a.user_id=$1`+ledgerSql+
        `) SELECT *,COUNT(*) OVER()::int AS total_count
        FROM events ORDER BY happened_at DESC NULLS LAST,type,id DESC
        LIMIT $3 OFFSET $4`;
      const result=await pool.query(query,[id,email,40,(page-1)*40]);
      const total=Number(result.rows[0]?.total_count||0);
      const rows=result.rows.map(({total_count,...row}:any)=>row);
      return res.json({rows,page,total,hasMore:page*40<total});
    }catch(error){return fail(res,error);}
  });
}
