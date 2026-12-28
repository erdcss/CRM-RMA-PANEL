import { useEffect, useState } from "react";
import { Alert, Image, ScrollView, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { apiFetch } from "../../lib/api";
import { openPublicPage, PRIVACY_URL, SUPPORT_URL } from "../../lib/legal-links";
import { pickAndUploadSellerImage, pickAndUploadSellerVideo } from "../../lib/marketplace-media";
import { orderImageUri } from "../../lib/order-image";
import type { SupplierProfile, SupplierReel, SupplierStats } from "../../lib/supplier-data";
import { shortDate } from "../../ui/theme";
import { Btn, Card, Empty, Field, Notice, P, Row, SectionTitle, Sheet, Tag, Thumb, count, errorText, u, type Tone } from "./ui";

const states: Record<string, { label: string; tone: Tone }> = {
  pending: { label: "Onayda", tone: "warn" }, approved: { label: "Onaylandı", tone: "good" }, rejected: { label: "Düzeltilecek", tone: "bad" } };
const stateOf = (status: string, live?: boolean) => live ? { label: "Yayında", tone: "good" as Tone } : states[status] || states.pending;

export type StorePage = "design" | "reels" | "status";
export function StoreTab({ profile, stats, blocked, onAdminDemo, onPage, onUnblock, onLogout }: {
  profile: SupplierProfile | null; stats: SupplierStats | null; blocked: number; onAdminDemo?: () => void;
  onPage: (p: StorePage) => void; onUnblock: () => void; onLogout: () => void | Promise<void>;
}) {
  const open = !!profile && !profile.is_admin_paused && !profile.is_holiday;
  const logout = () => Alert.alert("Çıkış yapılsın mı?", "Yeniden girmek için e-posta ve şifreniz gerekir.", [
    { text: "Vazgeç", style: "cancel" }, { text: "Çıkış yap", style: "destructive", onPress: () => {
      void Promise.resolve(onLogout()).catch(e => Alert.alert("Çıkış yapılamadı", errorText(e, "Yeniden deneyin."))); } }]);
  return <View style={u.content}>
    <Card style={t.head}>
      <View style={t.mark}><Text style={t.markText}>{(profile?.company_name || "?").trim().charAt(0).toLocaleUpperCase("tr-TR")}</Text></View>
      <View style={[u.flex, { gap: 5 }]}><Text style={t.name}>{profile?.company_name || "Mağazanız"}</Text>
        {profile ? <Tag tone={open ? "good" : "bad"}>{open ? "Satışa açık" : profile.is_admin_paused ? "Satışa kapalı" : "Tatil modunda"}</Tag> : null}
        <Text style={u.meta}>{count(stats?.followers)} takipçi, {count(stats?.productCount)} ürün</Text></View>
    </Card>
    <SectionTitle>Mağaza</SectionTitle>
    <Card style={u.list}>
      <Row icon="storefront-outline" title="Vitrin" text="Logo, kapak görseli ve tanıtım yazısı" onPress={() => onPage("design")} />
      <View style={u.divider}><Row icon="videocam-outline" title="Ürün videoları" value={stats ? String(stats.reels?.length || 0) : undefined} onPress={() => onPage("reels")} /></View>
      <View style={u.divider}><Row icon="calendar-outline" title="Satış durumu ve tatil" value={profile ? (open ? "Açık" : "Kapalı") : undefined} onPress={() => onPage("status")} /></View>
    </Card>
    <SectionTitle>Yardım ve hesap</SectionTitle>
    <Card style={u.list}>
      <Row icon="help-circle-outline" title="Destek" onPress={() => void openPublicPage(SUPPORT_URL)} />
      <View style={u.divider}><Row icon="shield-checkmark-outline" title="Gizlilik Politikası" onPress={() => void openPublicPage(PRIVACY_URL)} /></View>
      {blocked ? <View style={u.divider}><Row icon="person-remove-outline" title="Engellenen müşteriler" value={String(blocked)}
        onPress={() => Alert.alert("Engeller kaldırılsın mı?", blocked + " müşterinin mesajları yeniden görünür.", [
          { text: "Vazgeç", style: "cancel" }, { text: "Engelleri kaldır", onPress: onUnblock }])} /></View> : null}
      {onAdminDemo ? <View style={u.divider}><Row icon="swap-horizontal-outline" title="Yönetici görünümü" text="Demo hesaba özel örnek ekranlar" onPress={onAdminDemo} /></View> : null}
      <View style={u.divider}><Row icon="log-out-outline" title="Çıkış yap" danger onPress={logout} /></View>
    </Card>
  </View>;
}

type StoreContent = { title?: string; tagline?: string; accent?: string; logoUrl?: string | null; bannerUrl?: string | null; sections?: string[] };
const accents = ["#FACC15", "#EA580C", "#DC2626", "#BE185D", "#7C3AED", "#2563EB", "#0F766E", "#15803D", "#111827"];
export function DesignSheet({ company, verified, onClose, onSaved }: { company: string; verified: boolean; onClose: () => void; onSaved: (m: string) => void }) {
  const [ready, setReady] = useState(false), [busy, setBusy] = useState<"" | "logo" | "banner" | "save">(""), [error, setError] = useState("");
  const [current, setCurrent] = useState<{ status: string; is_live: boolean; review_note?: string | null } | null>(null);
  const [d, setD] = useState<StoreContent>({ title: company, tagline: "", accent: accents[0] });
  const [dirty, setDirty] = useState(false);
  const change = (x: StoreContent) => { setD(v => ({ ...v, ...x })); setDirty(true); };
  const load = () => { setError(""); void apiFetch<{ content?: StoreContent; status: string; is_live: boolean; review_note?: string } | null>("/api/marketplace/seller/store")
    .then(store => { if (store?.content) { setD(store.content); setCurrent(store); } setReady(true); })
    .catch(e => setError(errorText(e, "Vitrin bilgileri yüklenemedi."))); };
  useEffect(load, []);
  async function pick(kind: "logo" | "banner") {
    setBusy(kind); setError("");
    try { const url = await pickAndUploadSellerImage(); if (url) change(kind === "logo" ? { logoUrl: url } : { bannerUrl: url }); }
    catch (e) { setError(errorText(e, "Görsel yüklenemedi.")); } finally { setBusy(""); }
  }
  async function save() {
    if (!d.title?.trim()) { setError("Mağaza adını yazın."); return; }
    setBusy("save"); setError("");
    try {
      await apiFetch("/api/marketplace/seller/store", { method: "POST", body: JSON.stringify({ title: d.title.trim(), tagline: (d.tagline || "").trim(),
        accent: d.accent || accents[0], logoUrl: d.logoUrl || null, bannerUrl: d.bannerUrl || null,
        sections: d.sections?.length ? d.sections : ["banner", "categories", "products", "reels", "about"] }) });
      onSaved(verified ? "Vitrininiz yayında." : "Vitrin onaya gönderildi.");
    } catch (e) { setError(errorText(e, "Vitrin kaydedilemedi.")); setBusy(""); }
  }
  const banner = orderImageUri(d.bannerUrl);
  return <Sheet title="Vitrin" onClose={onClose} footer={<>
    {error ? <Notice tone="bad">{error}</Notice> : null}
    {ready ? <Btn title={verified ? "Kaydet ve yayınla" : "Onaya gönder"} busy={busy === "save"} disabled={!!busy || !dirty} onPress={() => void save()} />
      : <Btn title="Yeniden yükle" kind="plain" disabled={!error} onPress={load} />}
  </>}>
    <ScrollView contentContainerStyle={u.content} keyboardShouldPersistTaps="handled">
      <Card style={t.preview}>
        <View style={[t.banner, { backgroundColor: d.accent || accents[0] }]}>{banner ? <Image source={{ uri: banner }} style={u.fill} resizeMode="cover" /> : null}</View>
        <View style={t.previewRow}><Thumb uri={d.logoUrl} size={58} />
          <View style={u.flex}><Text style={t.name} numberOfLines={1}>{d.title || "Mağaza adı"}</Text><Text style={u.meta} numberOfLines={2}>{d.tagline || "Tanıtım yazınız burada görünür."}</Text></View></View>
      </Card>
      {current?.status === "rejected" ? <Notice tone="bad">{"İnceleme notu: " + (current.review_note || "Bilgileri kontrol edip yeniden gönderin.")}</Notice> : null}
      <View style={t.pair}>
        <View style={u.flex}><Btn title="Logo" kind="plain" icon="image-outline" busy={busy === "logo"} disabled={!ready || !!busy} onPress={() => void pick("logo")} /></View>
        <View style={u.flex}><Btn title="Kapak görseli" kind="plain" icon="images-outline" busy={busy === "banner"} disabled={!ready || !!busy} onPress={() => void pick("banner")} /></View>
      </View>
      <Card style={{ gap: 14 }}>
        <Field label="Mağaza adı" value={d.title || ""} onChangeText={title => change({ title })} editable={ready} maxLength={120} />
        <Field label="Tanıtım yazısı" value={d.tagline || ""} onChangeText={tagline => change({ tagline })} editable={ready} multiline maxLength={250} />
        <View style={u.field}><Text style={u.label}>Mağaza rengi</Text><View style={t.colors}>
          {accents.map((c, i) => { const on = (d.accent || "").toUpperCase() === c;
            return <TouchableOpacity key={c} accessibilityRole="button" accessibilityState={{ selected: on }} accessibilityLabel={"Renk " + (i + 1)} disabled={!ready}
              onPress={() => change({ accent: c })} style={[t.color, { backgroundColor: c }]}>{on ? <Ionicons name="checkmark" size={22} color={i === 0 ? P.ink : "#FFFFFF"} /> : null}</TouchableOpacity>; })}
        </View></View>
      </Card>
    </ScrollView>
  </Sheet>;
}

export function ReelsSheet({ reels, onClose, onChanged }: { reels: SupplierReel[]; onClose: () => void; onChanged: () => Promise<void> }) {
  const [title, setTitle] = useState(""), [video, setVideo] = useState(""), [cover, setCover] = useState("");
  const [busy, setBusy] = useState<"" | "video" | "cover" | "send" | "delete">(""), [progress, setProgress] = useState(0);
  const [notice, setNotice] = useState<{ tone: Tone; text: string } | null>(null);
  async function run(kind: typeof busy, work: () => Promise<void>, fallback: string) {
    if (busy) return; setBusy(kind); setNotice(null);
    try { await work(); } catch (e) { setNotice({ tone: "bad", text: errorText(e, fallback) }); } finally { setBusy(""); }
  }
  const send = () => run("send", async () => {
    await apiFetch("/api/marketplace/seller/reels", { method: "POST", body: JSON.stringify({ title: title.trim(), videoUrl: video, thumbnailUrl: cover || null, productId: null }) });
    setTitle(""); setVideo(""); setCover(""); await onChanged(); setNotice({ tone: "good", text: "Video onaya gönderildi." });
  }, "Video gönderilemedi.");
  const remove = (r: SupplierReel) => Alert.alert("Video silinsin mi?", "“" + r.title + "” kalıcı olarak silinir.", [{ text: "Vazgeç", style: "cancel" },
    { text: "Sil", style: "destructive", onPress: () => void run("delete", async () => {
      await apiFetch("/api/marketplace/seller/reels/" + r.id, { method: "DELETE" }); await onChanged(); setNotice({ tone: "good", text: "Video silindi." });
    }, "Video silinemedi.") }]);
  return <Sheet title="Ürün videoları" onClose={onClose}>
    <ScrollView contentContainerStyle={u.content} keyboardShouldPersistTaps="handled">
      {notice ? <Notice tone={notice.tone}>{notice.text}</Notice> : null}
      <Card style={{ gap: 12 }}>
        <Text style={u.section}>Yeni video</Text>
        <Field label="Başlık" value={title} onChangeText={setTitle} maxLength={160} />
        <Btn title={busy === "video" ? "Yükleniyor %" + Math.round(progress * 100) : video ? "Video hazır, değiştir" : "Video seç"} kind="plain" icon={video ? "checkmark-circle-outline" : "videocam-outline"}
          busy={busy === "video"} disabled={!!busy} onPress={() => void run("video", async () => { setProgress(0); const x = await pickAndUploadSellerVideo(setProgress); if (x) setVideo(x); }, "Video yüklenemedi.")} />
        <Btn title={cover ? "Kapak hazır, değiştir" : "Kapak görseli ekle (isteğe bağlı)"} kind="plain" icon={cover ? "checkmark-circle-outline" : "image-outline"}
          busy={busy === "cover"} disabled={!!busy} onPress={() => void run("cover", async () => { const x = await pickAndUploadSellerImage(); if (x) setCover(x); }, "Kapak yüklenemedi.")} />
        <Btn title="Onaya gönder" busy={busy === "send"} disabled={!!busy || !title.trim() || !video} onPress={() => void send()} />
        <Text style={u.meta}>MP4, en fazla 60 MB. Video incelendikten sonra mağazanızda yayınlanır.</Text>
      </Card>
      {reels.length ? <Card style={u.list}>{reels.map((r, i) => { const st = stateOf(r.status, r.is_live);
        return <View key={String(r.id)} style={[t.reel, i > 0 && u.divider]}><Thumb uri={r.thumbnail_url} />
          <View style={[u.flex, { gap: 5 }]}><Text style={u.title}>{r.title}</Text><Tag tone={st.tone}>{st.label}</Tag>
            {r.status === "rejected" && r.review_note ? <Text style={u.meta}>{r.review_note}</Text> : null}</View>
          <TouchableOpacity accessibilityRole="button" accessibilityLabel={r.title + ", sil"} disabled={!!busy} onPress={() => remove(r)} style={t.trash}>
            <Ionicons name="trash-outline" size={21} color={P.bad} /></TouchableOpacity></View>; })}</Card>
        : <Empty icon="videocam-outline" title="Henüz video yok" text="Kısa ürün videoları mağaza sayfanızda görünür." />}
    </ScrollView>
  </Sheet>;
}

export function StatusSheet({ profile, onClose, onChanged }: { profile: SupplierProfile; onClose: () => void; onChanged: () => Promise<void> }) {
  const [busy, setBusy] = useState(false), [notice, setNotice] = useState<{ tone: Tone; text: string } | null>(null);
  async function patch(path: string, body: object, ok: string) {
    setBusy(true); setNotice(null);
    try { await apiFetch(path, { method: "PATCH", body: JSON.stringify(body) }); await onChanged(); setNotice({ tone: "good", text: ok }); }
    catch (e) { setNotice({ tone: "bad", text: errorText(e, "Durum değiştirilemedi.") }); } finally { setBusy(false); }
  }
  const settings = "/api/marketplace/seller/settings";
  const start = () => Alert.alert("Tatil modu açılsın mı?", "Ürünleriniz satıştan kalkar ve mağaza sıralamanız düşer. Kapattığınızda satış 24 saat sonra başlar.", [
    { text: "Vazgeç", style: "cancel" }, { text: "Tatil modunu aç", style: "destructive", onPress: () => void patch(settings, { holidayMode: true, confirmConsequences: true }, "Tatil modu açıldı.") }]);
  const stop = () => Alert.alert("Tatil modu kapatılsın mı?", "Ürünleriniz 24 saat sonra yeniden satışa açılır.", [
    { text: "Vazgeç", style: "cancel" }, { text: "Açılışı planla", onPress: () => void patch(settings, { holidayMode: false }, "Yeniden açılış planlandı.") }]);
  return <Sheet title="Satış durumu" onClose={onClose}><ScrollView contentContainerStyle={u.content}>
    {notice ? <Notice tone={notice.tone}>{notice.text}</Notice> : null}
    {profile.is_admin_paused ? <Card style={{ gap: 10 }}><Text style={u.section}>Mağazanız satışa kapalı</Text>
      <Text style={u.body}>Çalışkan ekibi mağazanızı kapattı. Onaylı ürünleriniz duruyor, satışa kendiniz yeniden açabilirsiniz.</Text>
      <Btn title="Satışa aç" busy={busy} onPress={() => void patch("/api/marketplace/seller/pause", { paused: false }, "Mağazanız satışa açıldı.")} /></Card> : null}
    <Card style={{ gap: 10 }}><Text style={u.section}>Tatil modu</Text>
      <Text style={u.body}>{!profile.is_holiday ? "Sipariş hazırlayamayacağınız günlerde ürünlerinizi geçici olarak satıştan kaldırır."
        : profile.holiday_reactivate_at ? "Satışlar şu tarihte yeniden başlayacak: " + shortDate(profile.holiday_reactivate_at) : "Tatil modu açık. Ürünleriniz satışta görünmüyor."}</Text>
      {!profile.is_holiday ? <Btn title="Tatil modunu aç" kind="plain" busy={busy} onPress={start} />
        : !profile.holiday_reactivate_at ? <Btn title="Tatil modunu kapat" busy={busy} onPress={stop} /> : null}</Card>
  </ScrollView></Sheet>;
}
const t = StyleSheet.create({
  head: { flexDirection: "row", alignItems: "center", gap: 14 }, mark: { width: 62, height: 62, borderRadius: 14, backgroundColor: P.yellow, alignItems: "center", justifyContent: "center" },
  markText: { color: P.ink, fontSize: 28, fontWeight: "900" }, name: { color: P.text, fontSize: 18, fontWeight: "800" },
  preview: { padding: 0, overflow: "hidden" }, banner: { height: 110 }, previewRow: { flexDirection: "row", gap: 12, alignItems: "center", padding: 14 },
  pair: { flexDirection: "row", gap: 10 }, colors: { flexDirection: "row", flexWrap: "wrap", gap: 9 }, color: { width: 44, height: 44, borderRadius: 11, alignItems: "center", justifyContent: "center" },
  reel: { flexDirection: "row", gap: 12, alignItems: "center", padding: 12 }, trash: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
});
