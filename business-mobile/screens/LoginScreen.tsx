import { useState } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, StatusBar, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { BusinessAuthUser } from "../lib/auth";
import { signIn } from "../lib/auth";
import { openPublicPage, PRIVACY_URL, SUPPORT_URL } from "../lib/legal-links";
import { Btn, Field, Notice, P, u } from "./supplier/ui";

export function LoginScreen({ onSuccess }: { background?: string | null; onSuccess: (user: BusinessAuthUser) => void }) {
  const [email, setEmail] = useState(""), [password, setPassword] = useState("");
  const [visible, setVisible] = useState(false), [busy, setBusy] = useState(false), [message, setMessage] = useState("");
  const insets = useSafeAreaInsets();
  const submit = async () => {
    const address = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address) || !password) { setMessage("Geçerli e-posta adresinizi ve şifrenizi girin."); return; }
    if (busy) return;
    setBusy(true); setMessage("");
    try { const session = await signIn(address, password); onSuccess(session.user); }
    catch (error) { setMessage(error instanceof Error ? error.message : "Giriş yapılamadı. Yeniden deneyin."); }
    finally { setBusy(false); }
  };
  return <View style={[l.root, { paddingTop: insets.top }]}>
    <StatusBar barStyle="light-content" backgroundColor={P.ink} />
    <KeyboardAvoidingView style={l.page} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <ScrollView contentContainerStyle={l.scroll} keyboardShouldPersistTaps="handled" bounces={false} keyboardDismissMode="on-drag">
        <View style={l.head}>
          <View style={l.mark}><Ionicons name="cube" size={28} color={P.ink} /></View>
          <Text style={l.brand}>Çalışkan Business</Text>
          <Text style={l.title} accessibilityRole="header">Toptan satışınızı telefondan yönetin.</Text>
          <Text style={l.sub}>Siparişler, stok, fiyat ve müşteri mesajları tek uygulamada.</Text>
        </View>
        <View style={l.form}>
          <Text style={l.formTitle}>Tedarikçi girişi</Text>
          <Field label="E-posta" value={email} onChangeText={setEmail} placeholder="ornek@firma.com" autoCapitalize="none" autoCorrect={false}
            keyboardType="email-address" textContentType="username" autoComplete="email" returnKeyType="next" />
          <View>
            <Field label="Şifre" value={password} onChangeText={setPassword} secureTextEntry={!visible} textContentType="password" autoComplete="password"
              autoCapitalize="none" autoCorrect={false} returnKeyType="go" onSubmitEditing={() => void submit()} />
            <TouchableOpacity accessibilityRole="button" onPress={() => setVisible(v => !v)} style={l.show}>
              <Text style={l.link}>{visible ? "Şifreyi gizle" : "Şifreyi göster"}</Text></TouchableOpacity>
          </View>
          {message ? <Notice tone="bad">{message}</Notice> : null}
          <Btn title="Giriş yap" busy={busy} onPress={() => void submit()} />
          <Text style={u.meta}>Hesaplar Çalışkan tarafından açılır. İlk şifrenizi henüz belirlemediyseniz Çalışkan B2B web sitesinden tamamlayın.</Text>
          <View style={l.legal}>
            <TouchableOpacity accessibilityRole="link" onPress={() => void openPublicPage(PRIVACY_URL)} style={l.legalItem}><Text style={l.link}>Gizlilik Politikası</Text></TouchableOpacity>
            <TouchableOpacity accessibilityRole="link" onPress={() => void openPublicPage(SUPPORT_URL)} style={l.legalItem}><Text style={l.link}>Destek</Text></TouchableOpacity>
          </View>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  </View>;
}
const l = StyleSheet.create({
  root: { flex: 1, backgroundColor: P.ink }, page: { flex: 1, backgroundColor: P.bg }, scroll: { flexGrow: 1 },
  head: { backgroundColor: P.ink, paddingHorizontal: 22, paddingTop: 22, paddingBottom: 30 },
  mark: { width: 54, height: 54, borderRadius: 13, backgroundColor: P.yellow, alignItems: "center", justifyContent: "center" },
  brand: { color: P.onInk, fontSize: 16, fontWeight: "800", marginTop: 14 },
  title: { color: P.onInk, fontSize: 30, lineHeight: 36, fontWeight: "900", letterSpacing: -0.6, marginTop: 14 },
  sub: { color: P.onInkSoft, fontSize: 15, lineHeight: 22, marginTop: 8 },
  form: { padding: 22, gap: 15 }, formTitle: { color: P.text, fontSize: 20, fontWeight: "800" },
  show: { minHeight: 44, justifyContent: "center", alignSelf: "flex-end" }, link: { color: P.text, fontSize: 14, fontWeight: "700", textDecorationLine: "underline" },
  legal: { flexDirection: "row", gap: 22 }, legalItem: { minHeight: 44, justifyContent: "center" },
});
