import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Alert, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { apiFetch } from "../../lib/api";
import { shortDate } from "../../ui/theme";
import { Btn, Card, Empty, Notice, P, Sheet, errorText, u } from "./ui";

export type Chat = { id: string | number; latest_message?: string | null; buyer_user_id: number | string; created_at?: string };
type Msg = { id: string | number; author_user_id?: number | string; text: string; created_at: string };

export function MessagesTab({ chats, onOpen }: { chats: Chat[] | null; onOpen: (c: Chat) => void }) {
  if (!chats?.length) return <Empty icon="chatbubble-outline" title={chats ? "Açık görüşme yok" : "Mesajlar yükleniyor"}
    text={chats ? "Müşteriler mağazanızdan size yazdığında görüşme burada açılır." : "Birkaç saniye sürebilir."} />;
  return <View style={u.content}><Card style={u.list}>
    {chats.map((c, i) => <TouchableOpacity key={String(c.id)} accessibilityRole="button" onPress={() => onOpen(c)} style={[m.row, i > 0 && u.divider]}>
      <View style={m.avatar}><Ionicons name="person-outline" size={20} color={P.ink} /></View>
      <View style={u.flex}><Text style={u.title}>Müşteri {String(c.buyer_user_id)}</Text>
        <Text style={u.meta} numberOfLines={2}>{c.latest_message || "Mesaj yok"}</Text></View>
      <Ionicons name="chevron-forward" size={18} color={P.soft} />
    </TouchableOpacity>)}
  </Card></View>;
}

export function ChatSheet({ chat, onClose, onClosedChat, onBlock }: {
  chat: Chat; onClose: () => void; onClosedChat: (message: string) => void; onBlock: (buyer: string) => Promise<void>;
}) {
  const [messages, setMessages] = useState<Msg[] | null>(null);
  const [text, setText] = useState(""), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const scroll = useRef<ScrollView>(null);
  const path = "/api/marketplace/conversations/" + encodeURIComponent(String(chat.id));
  const load = useCallback(async () => {
    try { setMessages(await apiFetch<Msg[]>(path + "/messages")); setError(""); }
    catch (e) { setError(errorText(e, "Mesajlar yüklenemedi.")); }
  }, [path]);
  useEffect(() => { void load(); const t = setInterval(() => void load(), 15000); return () => clearInterval(t); }, [load]);
  async function send() {
    const body = text.trim();
    if (!body || busy) return;
    setBusy(true);
    try { await apiFetch(path + "/messages", { method: "POST", body: JSON.stringify({ text: body }) }); setText(""); await load(); }
    catch (e) { setError(errorText(e, "Mesaj gönderilemedi.")); }
    finally { setBusy(false); }
  }
  async function end(block: boolean) {
    setBusy(true);
    try {
      await apiFetch(path + "/close", { method: "POST", body: "{}" });
      if (block) await onBlock(String(chat.buyer_user_id));
      onClosedChat(block ? "Müşteri engellendi." : "Görüşme kapatıldı.");
    } catch (e) { setError(errorText(e, "Görüşme kapatılamadı.")); setBusy(false); }
  }
  const options = () => Alert.alert("Görüşme seçenekleri", "Kapatırsanız müşteri yeni görüşme başlatabilir. Engellerseniz bu telefonda mesajlarını artık görmezsiniz.", [
    { text: "Vazgeç", style: "cancel" },
    { text: "Görüşmeyi kapat", onPress: () => void end(false) },
    { text: "Müşteriyi engelle", style: "destructive", onPress: () => void end(true) }]);
  return <Sheet title={"Müşteri " + chat.buyer_user_id} onClose={onClose} footer={<View style={m.compose}>
    <TextInput accessibilityLabel="Mesajınız" value={text} onChangeText={setText} placeholder="Mesaj yazın" placeholderTextColor={P.soft}
      multiline maxLength={4000} style={m.input} />
    <TouchableOpacity accessibilityRole="button" accessibilityLabel="Gönder" disabled={busy || !text.trim()} onPress={() => void send()}
      style={[m.send, (busy || !text.trim()) && u.dim]}>{busy ? <ActivityIndicator color={P.ink} /> : <Ionicons name="arrow-up" size={22} color={P.ink} />}</TouchableOpacity>
  </View>}>
    <ScrollView ref={scroll} style={u.flex} contentContainerStyle={u.content} keyboardShouldPersistTaps="handled"
      onContentSizeChange={() => scroll.current?.scrollToEnd({ animated: false })}>
      <Btn title="Görüşmeyi kapat veya engelle" kind="plain" icon="ellipsis-horizontal" disabled={busy} onPress={options} />
      {error ? <Notice tone="bad">{error}</Notice> : null}
      {!messages && !error ? <ActivityIndicator color={P.ink} style={{ marginTop: 30 }} /> : null}
      {messages?.map(x => {
        // Only the buyer and this supplier can write here, so every other author is this supplier.
        const mine = String(x.author_user_id) !== String(chat.buyer_user_id);
        return <View key={String(x.id)} style={[m.bubble, mine ? m.mine : m.theirs]}>
          <Text style={[m.text, mine && { color: P.onInk }]} selectable>{x.text}</Text>
          <Text style={[m.time, mine && { color: P.onInkSoft }]}>{shortDate(x.created_at)}</Text></View>;
      })}
    </ScrollView>
  </Sheet>;
}
const m = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 12, padding: 14, minHeight: 72 },
  avatar: { width: 42, height: 42, borderRadius: 21, backgroundColor: P.yellowSoft, alignItems: "center", justifyContent: "center" },
  bubble: { maxWidth: "84%", borderRadius: 14, paddingHorizontal: 13, paddingVertical: 9 },
  mine: { alignSelf: "flex-end", backgroundColor: P.ink, borderBottomRightRadius: 4 },
  theirs: { alignSelf: "flex-start", backgroundColor: P.card, borderWidth: 1, borderColor: P.line, borderBottomLeftRadius: 4 },
  text: { color: P.text, fontSize: 16, lineHeight: 22 }, time: { color: P.soft, fontSize: 12, marginTop: 4 },
  compose: { flexDirection: "row", alignItems: "flex-end", gap: 9 },
  input: { flex: 1, minHeight: 48, maxHeight: 130, borderWidth: 1, borderColor: "#B9C3D0", borderRadius: 12, paddingHorizontal: 13, paddingTop: 13, paddingBottom: 13, fontSize: 16, color: P.text },
  send: { width: 48, height: 48, borderRadius: 12, backgroundColor: P.yellow, alignItems: "center", justifyContent: "center" },
});
