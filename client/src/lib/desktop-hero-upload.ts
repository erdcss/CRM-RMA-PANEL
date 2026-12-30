import {
  DESKTOP_HERO_HEIGHT, DESKTOP_HERO_PURPOSE, DESKTOP_HERO_WIDTH, desktopHeroSizeError, heroGradientFromPixels,
  isDesktopHeroSize, removePlainBackground, transparentShare, type HeroGradient,
} from "@shared/desktop-hero";

const MAX_SOURCE_BYTES = 25 * 1024 * 1024;
const MAX_UPLOAD_BYTES = 3 * 1024 * 1024;

const toBlob = (canvas: HTMLCanvasElement, quality: number) =>
  new Promise<Blob | null>(resolve => canvas.toBlob(resolve, "image/webp", quality));
const toDataUrl = (blob: Blob) => new Promise<string>((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result || ""));
  reader.onerror = () => reject(new Error("Görsel okunamadı."));
  reader.readAsDataURL(blob);
});
async function loadImage(file: Blob): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    return image;
  } catch {
    throw new Error("Görsel açılamadı. PNG, WebP veya JPG yükleyin.");
  } finally {
    URL.revokeObjectURL(url);
  }
}

export type PreparedHeroBanner = {
  imageId: string; imageWidth: number; imageHeight: number;
  gradient: HeroGradient; backgroundRemoved: boolean;
};

/**
 * Check the size, make sure the artwork has no background, read its colours
 * and upload it as a compact WebP that keeps the transparency.
 */
export async function uploadDesktopHeroBanner(file: Blob): Promise<PreparedHeroBanner> {
  if (file.size > MAX_SOURCE_BYTES) throw new Error("Görsel en fazla 25 MB olabilir.");
  const image = await loadImage(file);
  const size = { width: image.naturalWidth, height: image.naturalHeight };
  if (!isDesktopHeroSize(size)) throw new Error(desktopHeroSizeError(size));

  const canvas = document.createElement("canvas");
  canvas.width = Math.min(size.width, DESKTOP_HERO_WIDTH);
  canvas.height = Math.round(canvas.width * DESKTOP_HERO_HEIGHT / DESKTOP_HERO_WIDTH);
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("Tarayıcı görseli işleyemedi.");
  context.imageSmoothingQuality = "high";
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  const pixels = context.getImageData(0, 0, canvas.width, canvas.height);

  let backgroundRemoved = false;
  if (transparentShare(pixels) < 0.02) {
    if (!removePlainBackground(pixels)) {
      throw new Error("Bu görselin arka planı var. Arka plansız (şeffaf) PNG veya WebP yükleyin. Düz renk arka planlar otomatik temizlenir.");
    }
    context.putImageData(pixels, 0, 0);
    backgroundRemoved = true;
  }
  if (transparentShare(pixels) > 0.99) throw new Error("Görselde görünen bir içerik bulunamadı.");

  let blob: Blob | null = null;
  for (const quality of [0.92, 0.85, 0.75]) {
    blob = await toBlob(canvas, quality);
    if (blob && blob.size <= MAX_UPLOAD_BYTES) break;
  }
  if (!blob || blob.size > MAX_UPLOAD_BYTES) {
    throw new Error("Görsel 3 MB altına indirilemedi. Chrome ile deneyin veya daha küçük bir WebP yükleyin.");
  }

  const response = await fetch("/api/admin/homepage/media", {
    method: "POST", credentials: "include", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ dataUrl: await toDataUrl(blob), purpose: DESKTOP_HERO_PURPOSE }),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || "Görsel kaydedilemedi.");
  if (!/^[a-f0-9]{32}$/.test(String(result.id))) throw new Error("Görsel kimliği geçersiz.");
  return {
    imageId: String(result.id), imageWidth: canvas.width, imageHeight: canvas.height,
    gradient: heroGradientFromPixels(pixels), backgroundRemoved,
  };
}
