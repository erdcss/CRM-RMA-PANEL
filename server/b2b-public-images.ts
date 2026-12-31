/** Sizes the website may ask for; a fixed list keeps the thumbnail cache bounded. */
const WIDTHS = new Set([128, 256, 512, 1024, 1600]);

export function requestedImageWidth(value: unknown): number | null {
  const width = typeof value === "string" && /^\d{2,4}$/.test(value) ? Number(value) : 0;
  return WIDTHS.has(width) ? width : null;
}

export function parseEmbeddedImage(value: unknown): { mime: string; body: Buffer } | null {
  if (typeof value !== "string") return null;
  const match = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/s.exec(value);
  return match ? { mime: match[1], body: Buffer.from(match[2], "base64") } : null;
}

export function isFooterImageField(field: string, fields: readonly string[]): boolean {
  return field.endsWith("Image") && fields.includes(field);
}

/** Every page loads the footer settings: send addresses instead of the embedded store badges. */
export function footerWithImageUrls<T extends Record<string, unknown>>(footer: T, version: number): T {
  return Object.fromEntries(Object.entries(footer).map(([key, value]) => [
    key,
    key.endsWith("Image") && parseEmbeddedImage(value)
      ? "/api/public/b2b-footer-image/" + key + "?v=" + version
      : value,
  ])) as T;
}
