import { useState, type ComponentProps, type ReactNode } from "react";
import {
  ActivityIndicator, Image, KeyboardAvoidingView, Modal, Platform, ScrollView, StyleSheet,
  Text, TextInput, TouchableOpacity, View, type TextInputProps,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { orderImageUri } from "../../lib/order-image";

/** Supplier workspace look: ink header, light work surface, yellow kept for the next action. */
export const P = {
  ink: "#0B1626", inkSoft: "#1B2A40", onInk: "#FFFFFF", onInkSoft: "#A9B7CA",
  bg: "#F2F4F7", card: "#FFFFFF", line: "#DFE4EB", text: "#0B1626", soft: "#566377",
  yellow: "#FFCC00", yellowSoft: "#FFF4C7",
  good: "#0A6B43", goodSoft: "#DDF3E7", warn: "#8A5200", warnSoft: "#FFEBCC", bad: "#A61B12", badSoft: "#FDE4E1",
};
export type IconName = ComponentProps<typeof Ionicons>["name"];
export type Tone = "good" | "warn" | "bad" | "info";
export const toneColors: Record<Tone, { fg: string; bg: string }> = {
  good: { fg: P.good, bg: P.goodSoft }, warn: { fg: P.warn, bg: P.warnSoft },
  bad: { fg: P.bad, bg: P.badSoft }, info: { fg: P.ink, bg: P.yellowSoft },
};
export function tl(value: unknown, decimals = false) {
  const n = Number(value);
  if (value === null || value === undefined || !Number.isFinite(n)) return "—";
  return n.toLocaleString("tr-TR", { minimumFractionDigits: decimals ? 2 : 0, maximumFractionDigits: 2 }) + " ₺";
}
export function count(value: number | null | undefined) {
  return value === null || value === undefined ? "—" : value.toLocaleString("tr-TR");
}
export function errorText(e: unknown, fallback: string) { return e instanceof Error ? e.message : fallback; }

export function TopBar({ title, subtitle, onBack, right }: {
  title: string; subtitle?: string; onBack?: () => void; right?: ReactNode;
}) {
  return <View style={u.top}>
    {onBack ? <TouchableOpacity accessibilityRole="button" accessibilityLabel="Geri" onPress={onBack} style={u.topIcon}>
      <Ionicons name="chevron-back" size={24} color={P.onInk} />
    </TouchableOpacity> : null}
    <View style={u.flex}>
      <Text style={u.topTitle} numberOfLines={1} accessibilityRole="header">{title}</Text>
      {subtitle ? <Text style={u.topSub} numberOfLines={1}>{subtitle}</Text> : null}
    </View>
    {right}
  </View>;
}
export function TopAction({ icon, label, onPress }: { icon: IconName; label: string; onPress: () => void }) {
  return <TouchableOpacity accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={u.topAction}>
    <Ionicons name={icon} size={18} color={P.ink} /><Text style={u.topActionText}>{label}</Text>
  </TouchableOpacity>;
}
export function Card({ children, style }: { children: ReactNode; style?: object }) {
  return <View style={[u.card, style]}>{children}</View>;
}
export function SectionTitle({ children, action, onAction }: { children: string; action?: string; onAction?: () => void }) {
  return <View style={u.sectionRow}>
    <Text style={u.section} accessibilityRole="header">{children}</Text>
    {action ? <TouchableOpacity accessibilityRole="button" onPress={onAction} style={u.sectionAction}>
      <Text style={u.sectionActionText}>{action}</Text></TouchableOpacity> : null}
  </View>;
}
export function Tag({ tone, children }: { tone: Tone; children: string }) {
  const c = toneColors[tone];
  return <View style={[u.tag, { backgroundColor: c.bg }]}><Text style={[u.tagText, { color: c.fg }]}>{children}</Text></View>;
}
export function Btn({ title, onPress, kind = "main", icon, disabled, busy }: {
  title: string; onPress: () => void; kind?: "main" | "dark" | "plain" | "danger"; icon?: IconName; disabled?: boolean; busy?: boolean;
}) {
  const fg = kind === "dark" ? P.onInk : kind === "danger" ? P.bad : P.ink;
  return <TouchableOpacity accessibilityRole="button" accessibilityState={{ disabled: !!(disabled || busy), busy: !!busy }}
    disabled={disabled || busy} onPress={onPress} activeOpacity={0.8}
    style={[u.btn, kind === "main" && u.btnMain, kind === "dark" && u.btnDark, kind === "plain" && u.btnPlain,
      kind === "danger" && u.btnDanger, disabled && !busy && u.dim]}>
    {busy ? <ActivityIndicator color={fg} /> : icon ? <Ionicons name={icon} size={19} color={fg} /> : null}
    <Text style={[u.btnText, { color: fg }]}>{title}</Text>
  </TouchableOpacity>;
}
export function Chips<T extends string>({ items, value, onChange }: {
  items: Array<{ key: T; label: string; n?: number }>; value: T; onChange: (key: T) => void;
}) {
  return <ScrollView horizontal showsHorizontalScrollIndicator={false} style={u.chipScroll} contentContainerStyle={u.chips}
    keyboardShouldPersistTaps="handled">
    {items.map(item => {
      const on = item.key === value;
      return <TouchableOpacity key={item.key} accessibilityRole="button" accessibilityState={{ selected: on }}
        onPress={() => onChange(item.key)} style={[u.chip, on && u.chipOn]}>
        <Text style={[u.chipText, on && u.chipTextOn]}>{item.label}{item.n === undefined ? "" : "  " + item.n}</Text>
      </TouchableOpacity>;
    })}
  </ScrollView>;
}
export function SearchBox({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  return <View style={u.search}>
    <Ionicons name="search-outline" size={19} color={P.soft} />
    <TextInput accessibilityLabel={placeholder} value={value} onChangeText={onChange} placeholder={placeholder}
      placeholderTextColor={P.soft} style={u.searchInput} autoCorrect={false} returnKeyType="search" />
    {value ? <TouchableOpacity accessibilityRole="button" accessibilityLabel="Aramayı temizle" onPress={() => onChange("")} style={u.clear}>
      <Ionicons name="close-circle" size={19} color={P.soft} /></TouchableOpacity> : null}
  </View>;
}
export function Field({ label, hint, suffix, error, ...input }: TextInputProps & {
  label: string; hint?: string; suffix?: string; error?: string;
}) {
  const [focus, setFocus] = useState(false);
  return <View style={u.field}>
    <Text style={u.label}>{label}</Text>
    <View style={[u.inputRow, focus && u.inputFocus, !!error && u.inputBad]}>
      <TextInput {...input} accessibilityLabel={label} placeholderTextColor={P.soft}
        style={[u.input, input.multiline && u.multi]}
        onFocus={e => { setFocus(true); input.onFocus?.(e); }} onBlur={e => { setFocus(false); input.onBlur?.(e); }} />
      {suffix ? <Text style={u.suffix}>{suffix}</Text> : null}
    </View>
    {error ? <Text style={u.fieldError}>{error}</Text> : hint ? <Text style={u.hint}>{hint}</Text> : null}
  </View>;
}
export function Notice({ tone, children }: { tone: Tone; children: string }) {
  const c = toneColors[tone];
  return <View accessibilityRole="alert" style={[u.notice, { backgroundColor: c.bg }]}>
    <Text style={[u.noticeText, { color: c.fg }]}>{children}</Text></View>;
}
export function Empty({ icon, title, text, action, onAction }: {
  icon: IconName; title: string; text: string; action?: string; onAction?: () => void;
}) {
  return <View style={u.empty}>
    <Ionicons name={icon} size={30} color={P.soft} />
    <Text style={u.emptyTitle}>{title}</Text><Text style={u.emptyText}>{text}</Text>
    {action && onAction ? <Btn title={action} onPress={onAction} /> : null}
  </View>;
}
export function Thumb({ uri, size = 56 }: { uri: unknown; size?: number }) {
  const source = orderImageUri(uri);
  const [failed, setFailed] = useState<string | null>(null);
  return <View style={[u.thumb, { width: size, height: size }]}>
    {source && failed !== source
      ? <Image source={{ uri: source }} style={u.fill} resizeMode="contain" onError={() => setFailed(source)} />
      : <Ionicons name="cube-outline" size={size * 0.42} color={P.soft} />}
  </View>;
}
/** The supplier ships boxes, so box count leads every order row. */
export function BoxCount({ boxes }: { boxes: number | null }) {
  return <View style={u.box} accessibilityLabel={boxes === null ? "Koli bilgisi yok" : boxes + " koli"}>
    <Text style={u.boxN} numberOfLines={1} adjustsFontSizeToFit>{count(boxes)}</Text><Text style={u.boxT}>koli</Text>
  </View>;
}
export function Row({ icon, title, text, value, onPress, danger }: {
  icon: IconName; title: string; text?: string; value?: string; onPress: () => void; danger?: boolean;
}) {
  return <TouchableOpacity accessibilityRole="button" onPress={onPress} style={u.row}>
    <Ionicons name={icon} size={22} color={danger ? P.bad : P.ink} />
    <View style={u.flex}><Text style={[u.rowTitle, danger && { color: P.bad }]}>{title}</Text>
      {text ? <Text style={u.rowText}>{text}</Text> : null}</View>
    {value ? <Text style={u.rowValue}>{value}</Text> : null}
    {danger ? null : <Ionicons name="chevron-forward" size={18} color={P.soft} />}
  </TouchableOpacity>;
}
export function Sheet({ title, onClose, children, footer }: {
  title: string; onClose: () => void; children: ReactNode; footer?: ReactNode;
}) {
  // SafeAreaView measures no insets inside an iOS Modal, which put the back button under the camera.
  // The hook reads them from the app root, so they stay correct here.
  const insets = useSafeAreaInsets();
  return <Modal visible animationType="slide" onRequestClose={onClose} presentationStyle="fullScreen">
    <View style={[u.sheetTop, { paddingTop: insets.top }]}>
      <TopBar title={title} onBack={onClose} />
      <KeyboardAvoidingView style={u.sheetBody} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        {children}
        {footer ? <View style={[u.footer, { paddingBottom: Math.max(11, insets.bottom) }]}>{footer}</View> : null}
      </KeyboardAvoidingView>
    </View>
  </Modal>;
}
export const u = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 }, fill: { width: "100%", height: "100%" }, dim: { opacity: 0.45 },
  top: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 16, paddingVertical: 10, minHeight: 60, backgroundColor: P.ink },
  topIcon: { width: 44, height: 44, marginLeft: -12, alignItems: "center", justifyContent: "center" },
  topTitle: { color: P.onInk, fontSize: 22, fontWeight: "800", letterSpacing: -0.3 },
  topSub: { color: P.onInkSoft, fontSize: 13, marginTop: 2 },
  topAction: { flexDirection: "row", alignItems: "center", gap: 5, minHeight: 44, borderRadius: 10, backgroundColor: P.yellow, paddingHorizontal: 13 },
  topActionText: { color: P.ink, fontSize: 14, fontWeight: "800" },
  card: { backgroundColor: P.card, borderRadius: 14, borderWidth: 1, borderColor: P.line, padding: 14 },
  sectionRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", minHeight: 44, marginTop: 8 },
  section: { color: P.text, fontSize: 17, fontWeight: "800" },
  sectionAction: { minHeight: 44, justifyContent: "center", paddingLeft: 14 },
  sectionActionText: { color: P.text, fontSize: 14, fontWeight: "700", textDecorationLine: "underline" },
  tag: { borderRadius: 6, paddingHorizontal: 8, paddingVertical: 3, alignSelf: "flex-start" },
  tagText: { fontSize: 12, fontWeight: "700" },
  btn: { minHeight: 50, borderRadius: 12, flexDirection: "row", gap: 8, alignItems: "center", justifyContent: "center", paddingHorizontal: 16 },
  btnMain: { backgroundColor: P.yellow }, btnDark: { backgroundColor: P.ink },
  btnPlain: { backgroundColor: P.card, borderWidth: 1, borderColor: P.line }, btnDanger: { backgroundColor: P.badSoft },
  btnText: { fontSize: 15, fontWeight: "800", textAlign: "center" },
  chipScroll: { flexGrow: 0 }, chips: { gap: 8, paddingRight: 8 },
  chip: { minHeight: 44, borderRadius: 10, paddingHorizontal: 14, justifyContent: "center", borderWidth: 1, borderColor: P.line, backgroundColor: P.card },
  chipOn: { backgroundColor: P.ink, borderColor: P.ink }, chipText: { color: P.text, fontSize: 14, fontWeight: "700" }, chipTextOn: { color: P.onInk },
  search: { flexDirection: "row", alignItems: "center", gap: 8, minHeight: 48, borderRadius: 12, borderWidth: 1, borderColor: P.line, backgroundColor: P.card, paddingLeft: 13 },
  searchInput: { flex: 1, minWidth: 0, color: P.text, fontSize: 16, minHeight: 46 }, clear: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  field: { gap: 6 }, label: { color: P.text, fontSize: 14, fontWeight: "700" },
  inputRow: { flexDirection: "row", alignItems: "center", borderWidth: 1, borderColor: "#B9C3D0", borderRadius: 11, backgroundColor: P.card, paddingHorizontal: 13 },
  inputFocus: { borderColor: P.ink, borderWidth: 2, paddingHorizontal: 12 }, inputBad: { borderColor: P.bad },
  input: { flex: 1, minWidth: 0, color: P.text, fontSize: 16, minHeight: 48 }, multi: { minHeight: 96, paddingTop: 13, paddingBottom: 13, textAlignVertical: "top" },
  suffix: { color: P.soft, fontSize: 15, fontWeight: "700", marginLeft: 8 },
  hint: { color: P.soft, fontSize: 13, lineHeight: 18 }, fieldError: { color: P.bad, fontSize: 13, fontWeight: "600" },
  notice: { borderRadius: 11, padding: 13 }, noticeText: { fontSize: 14, lineHeight: 20, fontWeight: "600" },
  empty: { alignItems: "center", gap: 8, paddingVertical: 36, paddingHorizontal: 24 },
  emptyTitle: { color: P.text, fontSize: 17, fontWeight: "800", textAlign: "center" },
  emptyText: { color: P.soft, fontSize: 14, lineHeight: 20, textAlign: "center", marginBottom: 6 },
  thumb: { borderRadius: 10, backgroundColor: "#F6F7F9", borderWidth: 1, borderColor: P.line, overflow: "hidden", alignItems: "center", justifyContent: "center" },
  box: { width: 56, height: 56, borderRadius: 10, backgroundColor: P.yellowSoft, alignItems: "center", justifyContent: "center", paddingHorizontal: 4 },
  boxN: { color: P.ink, fontSize: 21, fontWeight: "900", fontVariant: ["tabular-nums"] }, boxT: { color: P.ink, fontSize: 12, fontWeight: "600", marginTop: -2 },
  row: { flexDirection: "row", alignItems: "center", gap: 13, minHeight: 60, paddingHorizontal: 14, paddingVertical: 10 },
  rowTitle: { color: P.text, fontSize: 15, fontWeight: "700" }, rowText: { color: P.soft, fontSize: 13, lineHeight: 18, marginTop: 2 },
  rowValue: { color: P.soft, fontSize: 14, fontWeight: "600" },
  sheetTop: { flex: 1, backgroundColor: P.ink }, sheetBody: { flex: 1, backgroundColor: P.bg },
  footer: { backgroundColor: P.card, borderTopWidth: 1, borderTopColor: P.line, paddingHorizontal: 16, paddingTop: 11, paddingBottom: 11, gap: 9 },
  content: { padding: 16, paddingBottom: 32, gap: 12 }, list: { padding: 0, overflow: "hidden" }, divider: { borderTopWidth: 1, borderTopColor: P.line },
  title: { color: P.text, fontSize: 15, fontWeight: "700" }, body: { color: P.text, fontSize: 14, lineHeight: 20 }, meta: { color: P.soft, fontSize: 13, lineHeight: 18 },
  amount: { color: P.text, fontSize: 16, fontWeight: "800", fontVariant: ["tabular-nums"] },
});
