/** Ask for a brand image at the size it is shown; the uploaded originals are 0.2-1.2 MB. */
export function sizedBrandImage(source: string | null | undefined, width: 128 | 256 | 512 | 1024): string | null {
  if (!source) return null;
  return source.startsWith("/api/public/branding-asset/")
    ? source + (source.includes("?") ? "&" : "?") + "w=" + width
    : source;
}
