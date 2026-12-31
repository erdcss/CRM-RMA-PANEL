// Dashboard VAT calculator. Works in kuruş so that net + KDV always equals the
// gross total. As on an invoice line, KDV is taken from the line total
// (unit price x quantity), not from separately rounded units.
import { parsePriceInput } from "./dukkan-profit-price";

export const VAT_QUICK_RATES = [1, 10, 20] as const;
export type VatMode = "excluded" | "included";
export type VatAmounts = { net: number; vat: number; gross: number };
export type VatResult = { rate: number; quantity: number; unit: VatAmounts; total: VatAmounts };

const MAX_MINOR = 100_000_000_000;

export function parseVatRate(value: string | number): number | null {
  const raw = String(value).trim().replace(",", ".");
  if (!/^\d{1,3}(?:\.\d{0,2})?$/.test(raw)) return null;
  const rate = Number(raw);
  return rate <= 100 ? rate : null;
}

export function parseQuantity(value: string | number): number | null {
  const raw = String(value).trim();
  if (!/^\d{1,7}$/.test(raw)) return null;
  const quantity = Number(raw);
  return quantity >= 1 ? quantity : null;
}

function split(minor: number, rate: number, mode: VatMode): VatAmounts {
  const basisPoints = Math.round(rate * 100);
  if (mode === "excluded") {
    const vat = Math.floor((minor * basisPoints + 5_000) / 10_000);
    return { net: minor / 100, vat: vat / 100, gross: (minor + vat) / 100 };
  }
  const net = Math.round((minor * 10_000) / (10_000 + basisPoints));
  return { net: net / 100, vat: (minor - net) / 100, gross: minor / 100 };
}

export function calculateVat(input: {
  amount: string | number;
  quantity: string | number;
  rate: string | number;
  mode: VatMode;
}): VatResult | null {
  const amount = parsePriceInput(input.amount);
  const quantity = parseQuantity(input.quantity);
  const rate = parseVatRate(input.rate);
  if (amount === null || quantity === null || rate === null) return null;
  const unitMinor = Math.round(amount * 100);
  const totalMinor = unitMinor * quantity;
  if (unitMinor < 1 || totalMinor > MAX_MINOR) return null;
  return {
    rate,
    quantity,
    unit: split(unitMinor, rate, input.mode),
    total: split(totalMinor, rate, input.mode),
  };
}

export const foldTurkish = (value: unknown) =>
  String(value ?? "")
    .toLocaleLowerCase("tr-TR")
    .replace(/ı/g, "i")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");

export function searchVatProducts<
  T extends { name?: string | null; sku?: string | null; barcode?: string | null; brand?: string | null },
>(products: T[], query: string, limit = 8): T[] {
  const words = foldTurkish(query).split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const found: T[] = [];
  for (const product of products) {
    const text = foldTurkish([product.name, product.sku, product.barcode, product.brand].join(" "));
    if (words.every((word) => text.includes(word))) {
      found.push(product);
      if (found.length === limit) break;
    }
  }
  return found;
}
