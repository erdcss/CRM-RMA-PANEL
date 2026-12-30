/**
 * Desktop homepage hero: full-width artwork without a background, shown on a
 * gradient derived from the artwork's own colours. Shared by the admin editor,
 * the API and the B2B storefront so all three agree on size and colour rules.
 */
export const DESKTOP_HERO_WIDTH = 2880;
export const DESKTOP_HERO_HEIGHT = 1200;
export const DESKTOP_HERO_MIN_WIDTH = 1920;
export const DESKTOP_HERO_PURPOSE = "homepage_desktop_hero";
export const DESKTOP_HERO_MAX_BANNERS = 8;
export const DESKTOP_HERO_READY_IMAGE = "/hero/caliskan-banner.webp";

export type HeroGradient = { from: string; to: string; floor: string };
/** Brand yellow, used for the ready-made banner and for colourless artwork. */
export const DEFAULT_HERO_GRADIENT: HeroGradient = { from: "#ffcc00", to: "#ffc400", floor: "#f0ae00" };

export type DesktopHeroBanner = {
  id: string;
  title: string;
  imageId: string;
  imageWidth?: number;
  imageHeight?: number;
  gradient: HeroGradient;
  showButtons: boolean;
  linkType: "none" | "product" | "page" | "url" | "category" | "subcategory";
  productId: string | number | null;
  pagePath: string;
  externalUrl: string;
  category?: string;
  subcategoryId?: string;
};
export type DesktopHero = {
  enabled: boolean;
  autoPlay: boolean;
  intervalMs: number;
  banners: DesktopHeroBanner[];
};

type Size = { width: number; height: number };
export function isDesktopHeroSize(size: Size | null | undefined): boolean {
  if (!size) return false;
  // 12:5 with a one-pixel tolerance for design tools that round the height.
  return size.width >= DESKTOP_HERO_MIN_WIDTH &&
    Math.abs(size.width * DESKTOP_HERO_HEIGHT / DESKTOP_HERO_WIDTH - size.height) <= 1;
}
export function desktopHeroSizeError(size: Size | null | undefined): string {
  return `Banner ${DESKTOP_HERO_WIDTH} × ${DESKTOP_HERO_HEIGHT} px (12:5) olmalıdır.` +
    (size ? ` Seçilen görsel: ${size.width} × ${size.height} px.` : " Görsel ölçüleri okunamadı.");
}

const hexColor = /^#[0-9a-f]{6}$/i;
export function normalizeHeroGradient(raw: unknown): HeroGradient {
  const value = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const colors = [value.from, value.to, value.floor];
  if (!colors.every(color => typeof color === "string" && hexColor.test(color))) return { ...DEFAULT_HERO_GRADIENT };
  const [from, to, floor] = colors as string[];
  return { from: from.toLowerCase(), to: to.toLowerCase(), floor: floor.toLowerCase() };
}

export type Pixels = { data: Uint8ClampedArray | Uint8Array; width: number; height: number };

/** Share of pixels that let the page background through. */
export function transparentShare({ data }: Pixels): number {
  let clear = 0;
  for (let i = 3; i < data.length; i += 4) if (data[i] < 128) clear++;
  return data.length ? clear / (data.length / 4) : 0;
}

/**
 * Remove a plain background (for example white studio paper) by clearing only
 * the area connected to the edges, so the same colour inside a product stays.
 * Returns false, leaving the pixels untouched, when the edges are not plain.
 */
export function removePlainBackground({ data, width, height }: Pixels): boolean {
  const edge: number[] = [];
  for (let x = 0; x < width; x++) edge.push(x, (height - 1) * width + x);
  for (let y = 1; y < height - 1; y++) edge.push(y * width, y * width + width - 1);
  const median = (channel: number) => {
    const values = edge.map(p => data[p * 4 + channel]).sort((a, b) => a - b);
    return values[values.length >> 1];
  };
  const base = [median(0), median(1), median(2)];
  const distance = (p: number) => Math.max(
    Math.abs(data[p * 4] - base[0]), Math.abs(data[p * 4 + 1] - base[1]), Math.abs(data[p * 4 + 2] - base[2]));
  const near = 14, far = 40;
  if (edge.filter(p => distance(p) <= near).length < edge.length * 0.9) return false;

  const seen = new Uint8Array(width * height);
  const queue = new Int32Array(width * height);
  let head = 0, tail = 0;
  const visit = (p: number) => {
    if (seen[p]) return;
    seen[p] = 1;
    const d = distance(p);
    if (d >= far) return;
    // Pixels between "near" and "far" are the soft outline: fade, do not spread.
    if (d > near) { data[p * 4 + 3] = Math.min(data[p * 4 + 3], Math.round(255 * (d - near) / (far - near))); return; }
    data[p * 4 + 3] = 0;
    queue[tail++] = p;
  };
  edge.forEach(visit);
  while (head < tail) {
    const p = queue[head++], x = p % width;
    if (x > 0) visit(p - 1);
    if (x < width - 1) visit(p + 1);
    if (p >= width) visit(p - width);
    if (p < width * (height - 1)) visit(p + width);
  }
  return true;
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  const a = s * Math.min(l, 1 - l);
  const channel = (n: number) => {
    const k = (n + h / 30) % 12;
    return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))));
  };
  return [channel(0), channel(8), channel(4)];
}
export function relativeLuminance([r, g, b]: [number, number, number]): number {
  const linear = [r, g, b].map(value => { const c = value / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
  return linear[0] * 0.2126 + linear[1] * 0.7152 + linear[2] * 0.0722;
}
/** The shade of a hue with the requested brightness, so black text stays readable on every colour. */
function shade(hue: number, saturation: number, luminance: number): string {
  let low = 0, high = 1;
  for (let i = 0; i < 20; i++) {
    const middle = (low + high) / 2;
    if (relativeLuminance(hslToRgb(hue, saturation, middle)) < luminance) low = middle; else high = middle;
  }
  return "#" + hslToRgb(hue, saturation, (low + high) / 2).map(v => v.toString(16).padStart(2, "0")).join("");
}

/** Pick the artwork's most prominent colour and turn it into the hero gradient. */
export function heroGradientFromPixels({ data }: Pixels): HeroGradient {
  const BINS = 36;
  const weight = new Float64Array(BINS), saturationSum = new Float64Array(BINS), hueSum = new Float64Array(BINS);
  let opaque = 0, colored = 0;
  // About 60 thousand samples are plenty and keep large artwork fast.
  const step = Math.max(1, Math.floor(data.length / 4 / 60_000)) * 4;
  for (let i = 0; i < data.length; i += step) {
    if (data[i + 3] < 200) continue;
    opaque++;
    const r = data[i] / 255, g = data[i + 1] / 255, b = data[i + 2] / 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b), delta = max - min, l = (max + min) / 2;
    if (delta < 0.12 || l < 0.12 || l > 0.94) continue;
    const s = delta / (1 - Math.abs(2 * l - 1));
    if (s < 0.3) continue;
    let h = max === r ? ((g - b) / delta) % 6 : max === g ? (b - r) / delta + 2 : (r - g) / delta + 4;
    h = (h * 60 + 360) % 360;
    const bin = Math.floor(h / (360 / BINS)) % BINS;
    // Vivid pixels count more than dull ones.
    const w = delta;
    weight[bin] += w; hueSum[bin] += w * h; saturationSum[bin] += w * s;
    colored++;
  }
  if (!opaque || colored / opaque < 0.03) return { ...DEFAULT_HERO_GRADIENT };
  let best = 0, bestWeight = -1;
  for (let i = 0; i < BINS; i++) {
    const total = weight[i] + 0.6 * (weight[(i + 1) % BINS] + weight[(i + BINS - 1) % BINS]);
    if (total > bestWeight && weight[i] > 0) { best = i; bestWeight = total; }
  }
  const hue = hueSum[best] / weight[best];
  const saturation = Math.min(1, Math.max(0.7, saturationSum[best] / weight[best]));
  return { from: shade(hue, saturation, 0.66), to: shade(hue, saturation, 0.5), floor: shade(hue, saturation, 0.38) };
}
