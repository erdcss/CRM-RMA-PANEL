import {resolveInvoiceFormForStore} from "../shared/dukkan-invoice-forms";
import {orderedBoxes} from "../shared/b2b-order-shipments";
import {ADMIN_PAID_B2B_ORDER_SQL} from "./b2b-approved-order-filter";
import {isValidB2BOrderId} from "./b2b-order-reference-schema";
import {linkedB2BParty} from "./dukkan-b2b-customers";
import {resolveFreightContact,resolveShippingParty,resolveShippingRegion} from "./dukkan-shipping-address";

type Queryable={query:(sql:string,values?:any[])=>Promise<{rows:any[]}>};
const fail=(message:string,status=409):never=>{throw Object.assign(new Error(message),{status});};
const clean=(value:unknown)=>String(value??"").trim();

/** Label and freight receipt data of a paid freight order, before it has an invoice. Read only. */
export async function b2bOrderShippingLabel(db:Queryable,storeId:number,orderId:string){
  if(!isValidB2BOrderId(orderId))fail("Geçersiz sipariş.",400);
  const order=(await db.query("SELECT order_number,user_id,customer_email,items,billing_details,shipping_method,shipping_address,shipping_details,fulfillment_status FROM b2b_orders WHERE id::text=$1 AND ("+ADMIN_PAID_B2B_ORDER_SQL+")",[orderId])).rows[0];
  if(!order)fail("Ödemesi onaylanmış sipariş bulunamadı.",404);
  if(order.fulfillment_status==="cancelled")fail("İptal edilmiş sipariş için sevkiyat belgesi hazırlanamaz.");
  if(order.shipping_method!=="freight")fail("Bu siparişte gönderim seçeneği ambar değil.");
  const store=(await db.query("SELECT name FROM dukkan_stores WHERE id=$1",[storeId])).rows[0];
  if(!store)fail("Mağaza bulunamadı.",404);
  // Once invoiced, both documents carry the invoice number; the caller loads the invoice label.
  const invoice=(await db.query("SELECT id::text AS id FROM dukkan_invoices WHERE store_id=$1 AND b2b_order_id=$2 AND status='posted' LIMIT 1",[storeId,orderId])).rows[0];
  if(invoice)return {invoiceId:String(invoice.id)};
  const partyId=await linkedB2BParty(db as any,storeId,order.user_id);
  const party=partyId?(await db.query("SELECT name AS party_name,address,district,city,shipping_address AS cari_shipping_address,shipping_city AS cari_shipping_city,shipping_district AS cari_shipping_district,phone,mobile_number,phone_secondary,contact_primary FROM dukkan_parties WHERE store_id=$1 AND id=$2",[storeId,partyId])).rows[0]:null;
  const billing=order.billing_details||{},form=(await db.query("SELECT settings FROM dukkan_invoice_form_templates WHERE store_id=$1 AND kind='sale'",[storeId])).rows[0];
  const config=resolveInvoiceFormForStore("sale",form?.settings,store.name);
  // The same address rules as the invoice label: the order's delivery snapshot comes first.
  const doc={...party,...order,kind:"sale",shipping_type:"Ambar",party_name:clean(billing.companyName)||clean(party?.party_name)||clean(order.shipping_address?.recipient)||clean(order.customer_email)};
  return {invoiceNo:clean(order.order_number),shippingType:"Ambar",packageCount:orderedBoxes(order.items)||null,storeName:store.name,companyEmail:config.companyEmail||"",
    receiverRegion:resolveShippingRegion(doc),...resolveFreightContact(doc),
    sender:{name:config.companyName||store.name,address:config.companyAddress||"",phone:config.companyPhone||"",contact:config.warehouseContact||""},
    receiver:resolveShippingParty(doc)};
}
