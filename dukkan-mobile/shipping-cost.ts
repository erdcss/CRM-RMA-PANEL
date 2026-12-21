export type ShippingCostPayer = "buyer" | "company";
export type ShippingCostInput = {shippingCostPayer?: unknown; shippingCostAmount?: unknown;shippingCarrierName?:unknown};
export type ShippingCost = {payer: ShippingCostPayer | null; amount: string | null};
export type StoredShippingCost = {shipping_type?: unknown; shipping_cost_payer?: unknown; shipping_cost_amount?: unknown};

export function isShippingCostType(value: unknown): boolean {
  return typeof value === "string" && ["ambar","kargo","nakliye"].includes(value.trim().toLocaleLowerCase("tr-TR"));
}

function invalid(message: string): never {
  throw Object.assign(new Error(message), {status: 422});
}

// Validate exact cents; do not silently round or accept exponent notation.
export function shippingAmount(value: unknown): string {
  if (typeof value !== "string" && typeof value !== "number") invalid("Nakliye tutarını TL olarak girin.");
  if (typeof value === "number" && (!Number.isFinite(value) || value < 0)) invalid("Nakliye tutarı geçersiz veya negatif olamaz.");
  const text = String(value).trim().replace(",", ".");
  if (!/^\d{1,9}(?:\.\d{1,2})?$/.test(text)) invalid("Nakliye tutarı en fazla iki ondalık basamaklı, 0–999.999.999,99 TL arasında olmalıdır.");
  const [whole, fraction = ""] = text.split(".");
  return String(Number(whole)) + "." + fraction.padEnd(2, "0");
}

export function normalizeShippingCost(
  kind: string, shippingType: unknown, input: ShippingCostInput,
  options: {previous?: StoredShippingCost; required?: boolean} = {}
): ShippingCost {
  const relevant = kind === "sale" && isShippingCostType(shippingType);
  const payerProvided = input.shippingCostPayer !== undefined;
  const amountProvided = input.shippingCostAmount !== undefined;
  const previous = options.previous;
  if (!relevant) {
    if ((payerProvided && input.shippingCostPayer !== null && input.shippingCostPayer !== "") ||
        (amountProvided && input.shippingCostAmount !== null && input.shippingCostAmount !== "")) {
      invalid("Nakliye ücreti yalnızca Ambar, Kargo veya Nakliye tipindeki satış faturalarında kullanılabilir.");
    }
    return {payer:null,amount:null};
  }
  const sameType = String(previous?.shipping_type ?? "").trim().toLocaleLowerCase("tr-TR") === String(shippingType ?? "").trim().toLocaleLowerCase("tr-TR");
  const raw = payerProvided ? input.shippingCostPayer : sameType ? previous?.shipping_cost_payer : null;
  if (raw === null || raw === undefined || raw === "") {
    if (amountProvided && input.shippingCostAmount !== null && input.shippingCostAmount !== "") invalid("Nakliye ücretini karşılayan tarafı seçin.");
    if (options.required) invalid("Nakliye ücretini karşılayan tarafı seçin.");
    return {payer:null,amount:null};
  }
  if (raw !== "buyer" && raw !== "company") invalid("Nakliye ücretini karşılayan taraf geçersiz.");
  if (raw === "buyer") {
    if (amountProvided && input.shippingCostAmount !== null && input.shippingCostAmount !== "") invalid("Alıcı karşılıyorsa nakliye tutarı girilemez.");
    return {payer:"buyer",amount:null};
  }
  const amount = amountProvided ? input.shippingCostAmount : sameType && previous?.shipping_cost_payer === "company" ? previous.shipping_cost_amount : undefined;
  return {payer:"company",amount:shippingAmount(amount)};
}

export function shippingCostNote(record: StoredShippingCost & {package_count?: unknown; freight_snapshot?: {name?: unknown} | null; shipping_carrier_name?: unknown}): string {
  if (!isShippingCostType(record.shipping_type)) return "";
  const parts = ["Gönderim: "+String(record.shipping_type)];
  const carrier = record.freight_snapshot?.name || record.shipping_carrier_name;
  parts.push("Taşıyıcı: "+(carrier?String(carrier):"Belirtilmedi"));
  parts.push("Koli: "+(record.package_count!=null?String(record.package_count):"Belirtilmedi"));
  parts.push("Nakliye: "+(record.shipping_cost_payer === "buyer" ? "Alıcı karşılıyor" :
    record.shipping_cost_payer === "company" ? "Çalışkan karşılıyor" : "Karşılayan taraf bilinmiyor"));
  if (record.shipping_cost_payer === "company" && record.shipping_cost_amount != null)
    parts.push("Tutar: "+Number(record.shipping_cost_amount).toLocaleString("tr-TR",{minimumFractionDigits:2,maximumFractionDigits:2})+" TL");
  return parts.join(" · ");
}

/** Convert form strings to the canonical API payload; inactive fields never leak into a sale. */
export function shippingCostFormPayload(kind:string,shippingType:unknown,payer:unknown,amount:unknown,required=false) {
  const relevant=kind==="sale"&&isShippingCostType(shippingType);
  const cost=normalizeShippingCost(kind,shippingType,relevant?{shippingCostPayer:payer||null,shippingCostAmount:payer==="company"?amount:null}:{},{required});
  return {shippingCostPayer:cost.payer,shippingCostAmount:cost.amount};
}

/** Preserve the named carrier on legacy edits; the registered Ambar snapshot remains authoritative. */
export function normalizeShippingCarrier(kind:string,shippingType:unknown,value:unknown,previous?:{shipping_type?:unknown;shipping_carrier_name?:unknown}):string|null {
  if(kind!=="sale"||!isShippingCostType(shippingType))return null;
  const sameType=String(previous?.shipping_type??"").trim().toLocaleLowerCase("tr-TR")===String(shippingType??"").trim().toLocaleLowerCase("tr-TR");
  const raw=value===undefined&&sameType?previous?.shipping_carrier_name:value;
  if(raw==null||raw==="")return null;
  if(typeof raw!=="string"||raw.trim().length>200||/[\u0000-\u001f\u007f]/.test(raw))invalid("Taşıyıcı firma adı geçersiz.");
  return raw.trim()||null;
}
