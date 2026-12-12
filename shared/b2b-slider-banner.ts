export const SLIDER_BANNER_WIDTH = 1600;
export const SLIDER_BANNER_HEIGHT = 400;
export const SLIDER_BANNER_PURPOSE = "homepage_slider_banner";
export type BannerDimensions = { width: number; height: number };
export function isExactSliderBannerSize(size: BannerDimensions | null | undefined): boolean {
  return size?.width === SLIDER_BANNER_WIDTH && size?.height === SLIDER_BANNER_HEIGHT;
}
export function sliderBannerSizeError(size: BannerDimensions | null | undefined): string {
  return "Banner görseli tam 1600 × 400 px (4:1) olmalıdır." +
    (size ? " Seçilen görsel: " + size.width + " × " + size.height + " px." : " Görsel ölçüleri okunamadı.");
}

export const MOBILE_SLIDER_BANNER_PURPOSE = "homepage_mobile_slider_banner";
export const MOBILE_SLIDER_BANNER_WIDTH = 1200;
export const MOBILE_SLIDER_BANNER_HEIGHT = 900;
export function isExactMobileSliderBannerSize(size: BannerDimensions | null | undefined): boolean {
 return size?.width===MOBILE_SLIDER_BANNER_WIDTH&&size?.height===MOBILE_SLIDER_BANNER_HEIGHT;
}
export function mobileSliderBannerSizeError(size: BannerDimensions | null | undefined): string {
 return "Mobil banner görseli tam 1200 × 900 px (4:3) olmalıdır."+(size?" Yüklenen: "+size.width+" × "+size.height+" px.":"");
}
