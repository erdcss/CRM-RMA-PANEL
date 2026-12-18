import { Platform } from "react-native";
import { requireOptionalNativeModule } from "expo-modules-core";
import * as SecureStore from "expo-secure-store";

export type BusinessPrinter = { id: string; name: string; model?: string; rssi?: number; source?: "bluetooth" };
type NativePrinter = {
  isIntegrationAvailable(): Promise<boolean>;
  scanPrinters(): Promise<BusinessPrinter[]>;
  scanBusinessPrinters?(): Promise<BusinessPrinter[]>;
  connectPrinter(id: string): Promise<void>;
  getConnectionStatus(): Promise<{ connected: boolean; printer?: BusinessPrinter }>;
  printBarcodeLabel(options: { value: string; widthMm: number; heightMm: number; copies: number; mode: "product"; requiresConfirmedCompletion: boolean }): Promise<void>;
};
const PRINTER_KEY = "business-niimbot-printer-v1";

async function nativePrinter(): Promise<NativePrinter> {
  if (Platform.OS !== "ios") throw new Error("NIIMBOT doğrudan yazdırma şimdilik yalnızca iOS için destekleniyor.");
  const native = requireOptionalNativeModule<NativePrinter>("NiimbotPrinter");
  if (!native || !await native.isIntegrationAvailable()) {
    throw new Error("Bu uygulama sürümünde NIIMBOT SDK bulunmuyor. Yazıcı destekli iOS sürümü gerekli.");
  }
  return native;
}

export async function savedBusinessPrinter(): Promise<BusinessPrinter | null> {
  const raw = await SecureStore.getItemAsync(PRINTER_KEY);
  if (!raw) return null;
  try {
    const value = JSON.parse(raw);
    return typeof value.id === "string" && typeof value.name === "string" ? value : null;
  } catch { return null; }
}

export async function scanBusinessPrinters(): Promise<BusinessPrinter[]> {
  const native = await nativePrinter();
  return native.scanBusinessPrinters ? native.scanBusinessPrinters() : native.scanPrinters();
}

export async function printBusinessBarcode(value: string, printer?: BusinessPrinter): Promise<void> {
  if (!/^[0-9]{9}$/.test(value)) throw new Error("Yazdırılacak barkod 9 haneli olmalıdır.");
  const native = await nativePrinter();
  const saved = printer ?? await savedBusinessPrinter();
  const status = await native.getConnectionStatus();
  const selected = saved ?? (status.connected ? status.printer : undefined);
  if (!selected) throw new Error("Önce NIIMBOT yazıcınızı seçin.");
  if (!status.connected || status.printer?.id !== selected.id) {
    try {
      await native.connectPrinter(selected.id);
    } catch (error) {
      if (selected.source === "bluetooth") throw new Error("Yazıcı Bluetooth üzerinden bulundu fakat NIIMBOT bağlantısı kurulamadı. NIIMBOT uygulamasını kapatıp yazıcıyı yeniden açın ve tekrar arayın.");
      throw error;
    }
  }
  await SecureStore.setItemAsync(PRINTER_KEY, JSON.stringify(selected));
  await native.printBarcodeLabel({ value, widthMm: 40, heightMm: 12, copies: 1, mode: "product", requiresConfirmedCompletion: true });
}
