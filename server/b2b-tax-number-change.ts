import {canReviewB2BApplication} from "./b2b-application-rejection";

type Queryable={query:(sql:string,values?:unknown[])=>Promise<{rows:any[]}>};
export type TaxNumberChange={ok:true;taxNumber:string;changed:boolean}|{ok:false;status:404|409;error:string};
const duplicate={ok:false,status:409,error:"Bu vergi numarası başka bir hesapta kayıtlı."} as const;
const reviewAccounts=["Çalışkan B2B - Apple İnceleme","Çalışkan B2B - Google Play İnceleme"];

/**
 * Corrects the tax number of an application that is not active yet. The tax
 * office and verification belonged to the old number, so both are cleared.
 * Expects a checked number; runs in its own transaction on the given client.
 */
export async function changeB2BTaxNumber(c:Queryable,input:{id:number;actor:number;taxNumber:string}):Promise<TaxNumberChange>{
  await c.query("BEGIN");
  try{
    const refuse=async(result:TaxNumberChange)=>{await c.query("ROLLBACK");return result;};
    const old=(await c.query("SELECT role,company_name,tax_number,tax_office,tax_verified,application_status,is_active FROM users WHERE id=$1 FOR UPDATE",[input.id])).rows[0];
    if(!old||old.role!=="b2b_customer"||reviewAccounts.includes(old.company_name))return refuse({ok:false,status:404,error:"Firma bulunamadı."});
    if(!canReviewB2BApplication(old.application_status,old.is_active))return refuse({ok:false,status:409,error:"Vergi numarası yalnızca bekleyen veya reddedilen başvurularda düzenlenebilir."});
    if(old.tax_number===input.taxNumber)return refuse({ok:true,taxNumber:input.taxNumber,changed:false});
    if((await c.query("SELECT 1 FROM users WHERE id<>$1 AND tax_number=$2 LIMIT 1",[input.id,input.taxNumber])).rows.length)return refuse(duplicate);
    await c.query("CREATE TABLE IF NOT EXISTS b2b_tax_number_change_audit(id BIGSERIAL PRIMARY KEY,customer_id INTEGER NOT NULL,admin_id INTEGER NOT NULL,old_tax_number TEXT,new_tax_number TEXT NOT NULL,old_tax_office TEXT,old_verified BOOLEAN NOT NULL,created_at TIMESTAMPTZ NOT NULL DEFAULT NOW())");
    await c.query("UPDATE users SET tax_number=$2,tax_office=NULL,tax_verified=0 WHERE id=$1",[input.id,input.taxNumber]);
    await c.query("INSERT INTO b2b_tax_number_change_audit(customer_id,admin_id,old_tax_number,new_tax_number,old_tax_office,old_verified) VALUES($1,$2,$3,$4,$5,$6)",
      [input.id,input.actor,old.tax_number,input.taxNumber,old.tax_office,Number(old.tax_verified)===1]);
    await c.query("COMMIT");
    return {ok:true,taxNumber:input.taxNumber,changed:true};
  }catch(error){
    await c.query("ROLLBACK").catch(()=>undefined);
    // The unique index also covers a number registered at the same moment.
    if((error as {code?:string})?.code==="23505")return duplicate;
    throw error;
  }
}
