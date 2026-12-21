import { Platform } from "react-native";
import { requireOptionalNativeModule } from "expo-modules-core";
import * as SecureStore from "expo-secure-store";

export type BusinessPrinter = { id: string; name: string; model?: string; rssi?: number; source?: "bluetooth" | "manual"; systemConnected?: boolean };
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

export function manualBusinessPrinter(deviceName: string): BusinessPrinter {
  const name = deviceName.trim();
  if (name.length < 3 || name.length > 80 || /[\r\n]/.test(name) || !/D110|NIIMBOT|^D11/i.test(name)) {
    throw new Error("NIIMBOT uygulamasında görünen tam D110_M Bluetooth cihaz adını yazın.");
  }
  return { id: name, name, source: "manual" };
}

async function connectWithTimeout(native: NativePrinter, id: string): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      native.connectPrinter(id),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("NIIMBOT bağlantı yanıtı zaman aşımına uğradı.")), 20000);
      }),
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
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
      await connectWithTimeout(native, selected.id);
    } catch (error) {
      if (selected.source === "bluetooth" || selected.source === "manual") throw new Error("NIIMBOT yazıcı bağlantısı kurulamadı (" + selected.name + "). Resmi NIIMBOT uygulamasındaki bağlantıyı kesin, uygulamayı kapatıp yazıcıyı yeniden açın ve tekrar deneyin.");
      throw error;
    }
  }
  await SecureStore.setItemAsync(PRINTER_KEY, JSON.stringify(selected));
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      native.printBarcodeLabel({ value, widthMm: 40, heightMm: 12, copies: 1, mode: "product", requiresConfirmedCompletion: true }),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("Yazıcıdan baskı onayı alınamadı. Etiket çıktıysa pencereyi kapatabilirsiniz.")), 45000);
      }),
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}
