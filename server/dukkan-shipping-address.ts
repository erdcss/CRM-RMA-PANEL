type Row=Record<string,unknown>;
const clean=(v:unknown)=>typeof v==="string"?v.trim():"";
const record=(v:unknown):Row=>v&&typeof v==="object"&&!Array.isArray(v)?v as Row:{};
const street=(v:Row)=>clean(v.addressLine)||clean(v.address_line)||clean(v.address);
const format=(v:Row)=>[street(v),clean(v.district),clean(v.city),clean(v.postalCode)||clean(v.postal_code)].filter(Boolean).join(" / ");
export const hasShippingStreet=(doc:Row)=>Boolean(street(doc));
function shippingSource(doc:Row,saved?:Row){
 const delivery=record(doc.shipping_address),billing=record(doc.billing_details);
 const pickup=clean(doc.shipping_method)==="pickup"||clean(delivery.method)==="pickup";
 // Pickup snapshot is our own warehouse, never print that as the customer's address.
 const orderAddress=doc.kind==="sale"?(!pickup&&street(delivery)?delivery:street(billing)?billing:null):null;
 const cariShipping:Row={address:doc.cari_shipping_address,city:doc.cari_shipping_city,district:doc.cari_shipping_district};
 return orderAddress||(doc.kind==="sale"&&street(cariShipping)?cariShipping:undefined)||(street(doc)?doc:undefined)||(saved&&street(saved)?saved:undefined);
}
export function resolveShippingRegion(doc:Row,saved?:Row){
 const source=shippingSource(doc,saved);return {city:clean(source?.city),district:clean(source?.district)};
}
export function resolveShippingParty(doc:Row,saved?:Row){
 const source=shippingSource(doc,saved);
 return {
  name:clean(doc.party_name),
  address:source?format(source):"",
  phone:clean(source?.phone)||clean(doc.phone)||clean(doc.mobile_number)||clean(doc.phone_secondary),
  contact:clean(source?.recipient)||clean(doc.contact_primary)
 };
}

/** Use the saved carrier contact, never the recipient's personal phone. */
export function resolveFreightContact(doc:Row){
 const saved=record(doc.freight_snapshot);
 if(doc.kind==="sale"&&clean(doc.shipping_type).toLocaleLowerCase("tr-TR")==="ambar"&&clean(saved.name))return {freightName:clean(saved.name).slice(0,100),freightPhone:clean(saved.phone).slice(0,45)};
 const delivery=record(doc.shipping_address),details=record(doc.shipping_details);
 const freight=clean(doc.shipping_method)==="freight"||clean(delivery.method)==="freight";
 if(doc.kind!=="sale"||!freight)return {freightName:"",freightPhone:""};
 return {
  freightName:(clean(delivery.freightCompany)||clean(details.companyName)||clean(details.freightCompany)).slice(0,100),
  freightPhone:(clean(delivery.freightPhone)||clean(details.phone)||clean(details.freightPhone)).slice(0,45)
 };
}
