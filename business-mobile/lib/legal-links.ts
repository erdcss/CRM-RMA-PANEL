import { Alert, Linking } from "react-native";

/** Public pages: both open without signing in. */
export const PRIVACY_URL = "https://b2b.ecalisgan.com/privacy";
export const SUPPORT_URL = "https://b2b.ecalisgan.com/support";

export async function openPublicPage(url: string) {
  try {
    await Linking.openURL(url);
  } catch {
    Alert.alert("Sayfa açılamadı", "Lütfen tarayıcınızdan şu adresi açın: " + url);
  }
}
