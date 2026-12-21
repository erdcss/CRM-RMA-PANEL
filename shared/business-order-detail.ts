// Order snapshots are authoritative. Keep missing values distinct from zero.
// In the live checkout quantity means boxes and unitPrice is the price per unit.
export type OrderLineNumbers = {
  boxes: number | null;
  unitsPerBox: number | null;
  totalUnits: number | null;
  price: number | null;
  total: number | null;
};

export function orderNumberValue(value: unknown): number | null {
  if (typeof value !== "number" && (typeof value !== "string" || !value.trim())) return null;
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : null;
}
const whole = (value: unknown): number | null => {
  const n = orderNumberValue(value);
  return n !== null && Number.isSafeInteger(n) ? n : null;
};
const positive = (value: unknown): number | null => {
  const n = whole(value);
  return n !== null && n > 0 ? n : null;
};
export function normalizeOrderLine(item: Record<string, unknown>): OrderLineNumbers {
  const quantity = whole(item.quantity) ?? whole(item.qty);
  let unitsPerBox = positive(item.unitsPerBox) ?? positive(item.units_per_box);
  const recordedUnits=whole(item.totalUnits)??whole(item.total_units);
  // Only recover missing package values from explicit, exactly divisible snapshots.
  // A legacy quantity without package metadata is still treated as units.
  let boxes = whole(item.boxes) ?? (unitsPerBox !== null ? quantity : null);
  if(boxes===null && unitsPerBox!==null && recordedUnits!==null && recordedUnits%unitsPerBox===0)boxes=recordedUnits/unitsPerBox;
  if(unitsPerBox===null && boxes!==null && boxes>0 && recordedUnits!==null && recordedUnits>0 && recordedUnits%boxes===0)unitsPerBox=recordedUnits/boxes;
  const totalUnits = recordedUnits ??
    (boxes !== null && unitsPerBox !== null ? boxes * unitsPerBox : boxes === null ? quantity : null);
  const price = orderNumberValue(item.unitPrice) ?? orderNumberValue(item.price);
  const total = orderNumberValue(item.total) ?? orderNumberValue(item.totalPrice) ??
    (price !== null && totalUnits !== null ? Math.round(price * totalUnits * 100) / 100 : null);
  return { boxes, unitsPerBox, totalUnits, price, total };
}
export function sumKnown(values: Array<number | null>): number | null {
  if (!values.length || values.some(value => value === null)) return null;
  return Math.round(values.reduce<number>((sum, value) => sum + (value ?? 0), 0) * 100) / 100;
}
export function paymentLabel(value?: string | null): string {
  switch (String(value ?? "").trim().toLowerCase()) {
    case "bank_transfer": return "Havale / EFT";
    case "card": case "iyzico": case "iyzico_3ds": return "Kredi / Banka Kartı";
    default: return "Belirtilmedi";
  }
}
export function deliveryLabel(value?: string | null): string {
  switch (String(value ?? "").trim().toLowerCase()) {
    case "cargo": return "PTT Kargo / Kargo";
    case "freight": return "Ambar / Nakliye";
    case "pickup": return "Mağazadan Teslim";
    case "warehouse": return "Depo Teslim";
    case "direct": return "Doğrudan Teslimat";
    default: return "Belirtilmedi";
  }
}
export function paymentStatusLabel(value?: string | null): string {
  switch (String(value ?? "").trim().toLowerCase()) {
    case "success": case "paid": case "bank_confirmed": return "Ödeme alındı";
    case "customer_reported_paid": return "Havale kontrolü bekleniyor";
    case "pending": case "initializing": case "3ds_pending": return "Ödeme bekleniyor";
    case "failure": case "initialize_failed": return "Ödeme başarısız";
    default: return value?.startsWith("3ds_failed") ? "Ödeme başarısız" : "Belirtilmedi";
  }
}
