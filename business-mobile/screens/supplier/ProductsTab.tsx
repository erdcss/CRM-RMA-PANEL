import { useEffect, useMemo, useState } from "react";
import { Alert, ScrollView, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { apiFetch } from "../../lib/api";
import { pickAndUploadSellerImage } from "../../lib/marketplace-media";
import { parseDecimal, productContent, productPrice, productState, stockState, type SupplierProduct } from "../../lib/supplier-data";
import { Btn, Card, Chips, Empty, Field, Notice, P, SearchBox, SectionTitle, Sheet, Tag, Thumb, count, errorText, tl, u } from "./ui";

export type ProductFilter = "all" | "live" | "pending" | "rejected" | "out" | "low";
export function ProductsTab({ products, filter, onFilter, onOpen, onAdd }: {
  products: SupplierProduct[] | null; filter: ProductFilter; onFilter: (f: ProductFilter) => void;
  onOpen: (p: SupplierProduct) => void; onAdd: () => void;
}) {
  const [query, setQuery] = useState("");
  const all = products || [];
  const matches = (p: SupplierProduct, f: ProductFilter) =>
    f === "all" ? true : f === "out" || f === "low" ? !!p.live && stockState(p) === f : productState(p) === f;
  const visible = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase("tr-TR");
    return all.filter(p => matches(p, filter) && (!needle || [p.sku, productContent(p).name, productContent(p).barcode]
      .some(v => String(v ?? "").toLocaleLowerCase("tr-TR").includes(needle))));
  }, [products, filter, query]);
  const n = (f: ProductFilter) => all.filter(p => matches(p, f)).length;
  const chips: Array<{ key: ProductFilter; label: string }> = [
    { key: "all", label: "Tümü" }, { key: "live", label: "Satışta" }, { key: "pending", label: "Onayda" },
    { key: "rejected", label: "Düzeltilecek" }, { key: "out", label: "Stok bitti" }, { key: "low", label: "Koliden az" }];
  if (products && !all.length) return <Empty icon="cube-outline" title="Henüz ürününüz yok"
    text="İlk ürününüzü ekleyin. Fotoğraf, fiyat ve koli bilgisi yeterli." action="Ürün ekle" onAction={onAdd} />;
  return <View style={u.content}>
    <SearchBox value={query} onChange={setQuery} placeholder="Ürün adı, stok kodu veya barkod ara" />
    <Chips value={filter} onChange={onFilter} items={chips.filter(c => c.key === "all" || c.key === filter || n(c.key) > 0).map(c => ({ ...c, n: n(c.key) }))} />
    {visible.length ? <Card style={u.list}>{visible.map((p, i) => {
      const c = productContent(p), state = productState(p), stock = stockState(p);
      return <TouchableOpacity key={String(p.id)} accessibilityRole="button" accessibilityLabel={(c.name || p.sku) + ", düzenle"}
        onPress={() => onOpen(p)} style={[s.row, i > 0 && u.divider]}>
        <Thumb uri={c.imageUrl} size={64} />
        <View style={u.flex}>
          <Text style={u.title} numberOfLines={2}>{c.name || p.sku}</Text>
          <Text style={u.meta} numberOfLines={1}>{p.sku}</Text>
          <View style={s.tags}>
            {state === "rejected" ? <Tag tone="bad">Düzeltilecek</Tag> : state === "pending" ? <Tag tone="warn">Onayda</Tag> : null}
            {stock === "out" ? <Tag tone="bad">Stok bitti</Tag> : stock === "low" ? <Tag tone="warn">{count(p.stock) + " adet, koliden az"}</Tag>
              : <Text style={u.meta}>Stok {count(p.stock)}</Text>}
          </View>
        </View>
        <Text style={u.amount}>{tl(productPrice(p))}</Text>
      </TouchableOpacity>;
    })}</Card> : <Empty icon="search-outline" title={products ? "Eşleşen ürün yok" : "Ürünler yükleniyor"}
      text={products ? "Aramayı veya filtreyi değiştirin." : "Birkaç saniye sürebilir."} />}
  </View>;
}

/** First step of adding: choose how to fill the card. */
export function AddProductSheet({ onClose, onAi, onManual }: { onClose: () => void; onAi: () => void; onManual: () => void }) {
  return <Sheet title="Ürün ekle" onClose={onClose}>
    <ScrollView contentContainerStyle={u.content}>
      <Card style={s.option}>
        <Ionicons name="camera-outline" size={30} color={P.ink} />
        <Text style={s.optionTitle}>Fotoğraftan doldur</Text>
        <Text style={u.body}>Ürünün fotoğrafını çekin. Yapay zekâ adı, markayı ve açıklamayı yazar, siz fiyatı ve stoğu girersiniz.</Text>
        <Btn title="Fotoğrafla başla" onPress={onAi} />
      </Card>
      <Card style={s.option}>
        <Ionicons name="create-outline" size={30} color={P.ink} />
        <Text style={s.optionTitle}>Kendim doldurayım</Text>
        <Text style={u.body}>Bilgileriniz hazırsa kısa formu doldurun.</Text>
        <Btn title="Formu aç" kind="plain" onPress={onManual} />
      </Card>
    </ScrollView>
  </Sheet>;
}

type Draft = { sku: string; name: string; category: string; brand: string; barcode: string; description: string; imageUrl: string;
  price: string; stock: string; unitsPerBox: string; minBoxes: string; leadDays: string };
type Errors = Partial<Record<keyof Draft, string>>;
const whole = (v: string) => /^\d+$/.test(v.trim()) ? Number(v.trim()) : NaN;

export function ProductSheet({ product, verified, onClose, onSaved }: {
  product: SupplierProduct | null; verified: boolean; onClose: () => void; onSaved: (message: string) => void;
}) {
  // After a rejection the supplier fixes what was sent, not the older version on sale.
  const c = product ? (productState(product) === "rejected" ? product.latest?.content : null) || productContent(product) : {};
  const [first] = useState<Draft>(() => ({
    sku: product?.sku || "", name: c.name || "", category: c.category || "", brand: c.brand || "", barcode: c.barcode || "",
    description: c.description || "", imageUrl: c.imageUrl || "",
    price: product ? String(productPrice(product)).replace(".", ",") : "", stock: product ? String(product.stock) : "",
    unitsPerBox: String(c.unitsPerBox || (product ? 1 : "")), minBoxes: String(c.minBoxes || 1), leadDays: String(c.leadDays || 1),
  }));
  const [d, setD] = useState(first);
  const [errors, setErrors] = useState<Errors>({});
  const [failure, setFailure] = useState("");
  const [busy, setBusy] = useState<"" | "photo" | "quick" | "info">("");
  const set = (key: keyof Draft) => (value: string) => { setD(x => ({ ...x, [key]: value })); setErrors(x => ({ ...x, [key]: undefined })); };
  const quickDirty = d.price !== first.price || d.stock !== first.stock;
  const infoDirty = (Object.keys(d) as Array<keyof Draft>).some(k => k !== "price" && k !== "stock" && d[k] !== first[k]);
  const pending = !!product && productState(product) === "pending";

  function check(keys: Array<keyof Draft>): boolean {
    const e: Errors = {};
    for (const k of keys) {
      const v = d[k].trim(), n = whole(v);
      if (k === "price" && !(parseDecimal(v) > 0)) e.price = "0'dan büyük bir fiyat girin.";
      else if (k === "stock" && !(n >= 0)) e.stock = "Stok adedini tam sayı olarak girin.";
      else if ((k === "unitsPerBox" || k === "minBoxes") && !(n >= 1)) e[k] = "En az 1 girin.";
      else if (k === "leadDays" && !(n >= 1 && n <= 14)) e.leadDays = "1 ile 14 gün arasında girin.";
      else if (k === "imageUrl" && !v) e.imageUrl = "Ürün fotoğrafı ekleyin.";
      else if ((k === "name" || k === "sku" || k === "category") && !v) e[k] = "Bu alanı doldurun.";
    }
    setErrors(e);
    if (Object.keys(e).length) setFailure("İşaretli alanları düzeltin."); else setFailure("");
    return !Object.keys(e).length;
  }
  const info = () => ({ name: d.name.trim(), description: d.description.trim(), category: d.category.trim(), brand: d.brand.trim(), barcode: d.barcode.trim(),
    imageUrl: d.imageUrl, price: parseDecimal(d.price), unitsPerBox: whole(d.unitsPerBox), minBoxes: whole(d.minBoxes), leadDays: whole(d.leadDays) });
  const infoKeys: Array<keyof Draft> = ["imageUrl", "name", "sku", "category", "unitsPerBox", "minBoxes", "leadDays"];
  async function run(kind: "quick" | "info", work: () => Promise<unknown>, message: string) {
    setBusy(kind); setFailure("");
    try { await work(); onSaved(message); }
    catch (e) { setFailure(errorText(e, "Kaydedilemedi. Yeniden deneyin.")); }
    finally { setBusy(""); }
  }
  const saveQuick = () => { if (product && check(["price", "stock"])) void run("quick", () => apiFetch("/api/marketplace/seller/products/" + product.id + "/quick",
    { method: "PATCH", body: JSON.stringify({ price: parseDecimal(d.price), stock: whole(d.stock) }) }), "Fiyat ve stok güncellendi."); };
  const saveInfo = () => {
    if (!product) {
      if (check([...infoKeys, "price", "stock"])) void run("info", () => apiFetch("/api/marketplace/seller/products",
        { method: "POST", body: JSON.stringify({ sku: d.sku.trim(), stock: whole(d.stock), product: info() }) }), verified ? "Ürün satışa açıldı." : "Ürün onaya gönderildi.");
    } else if (check([...infoKeys, "price"])) void run("info", () => apiFetch("/api/marketplace/seller/products/" + product.id + "/revisions",
      { method: "POST", body: JSON.stringify({ sku: d.sku.trim(), product: info() }) }), verified ? "Ürün bilgileri güncellendi." : "Değişiklikler onaya gönderildi.");
  };
  async function photo() {
    setBusy("photo"); setFailure("");
    try { const url = await pickAndUploadSellerImage(); if (url) set("imageUrl")(url); }
    catch (e) { setFailure(errorText(e, "Fotoğraf yüklenemedi.")); }
    finally { setBusy(""); }
  }
  const close = () => quickDirty || infoDirty ? Alert.alert("Değişiklikler silinsin mi?", "Kaydetmediğiniz bilgiler kaybolur.", [
    { text: "Düzenlemeye dön", style: "cancel" }, { text: "Sil ve çık", style: "destructive", onPress: onClose }]) : onClose();

  const sale = <Card style={s.form}>
    <View style={s.pair}>
      <View style={u.flex}><Field label="Birim fiyat" suffix="₺" value={d.price} onChangeText={set("price")} keyboardType="decimal-pad" error={errors.price} /></View>
      <View style={u.flex}><Field label="Stok" suffix="adet" value={d.stock} onChangeText={set("stock")} keyboardType="number-pad" error={errors.stock} /></View>
    </View>
    {product ? <>
      <Btn title="Fiyat ve stoğu kaydet" busy={busy === "quick"} disabled={!quickDirty || !!busy} onPress={saveQuick} />
      <Text style={u.meta}>Hemen geçerli olur, onay beklemez.</Text>
    </> : null}
  </Card>;
  return <Sheet title={product ? "Ürünü düzenle" : "Yeni ürün"} onClose={close} footer={<>
    {failure ? <Notice tone="bad">{failure}</Notice> : null}
    <Btn title={product ? (verified ? "Ürün bilgilerini kaydet" : "Bilgileri onaya gönder") : (verified ? "Satışa aç" : "Onaya gönder")} kind={product ? "dark" : "main"}
      busy={busy === "info"} disabled={!!busy || pending || (!!product && !infoDirty)} onPress={saveInfo} />
  </>}>
    <ScrollView contentContainerStyle={u.content} keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive">
      {product && productState(product) === "rejected" ? <Notice tone="bad">{"İnceleme notu: " + (product.latest?.review_note || "Not eklenmemiş. Bilgileri kontrol edip yeniden gönderin.")}</Notice> : null}
      {pending ? <Notice tone="warn">Bu ürünün bilgileri onay bekliyor. Karar gelene kadar yalnızca fiyatı ve stoğu değiştirebilirsiniz.</Notice> : null}
      {product ? <><SectionTitle>Fiyat ve stok</SectionTitle>{sale}</> : null}
      <SectionTitle>Ürün bilgileri</SectionTitle>
      <Card style={s.form}>
        <View style={s.photo}><Thumb uri={d.imageUrl} size={92} />
          <View style={[u.flex, { gap: 6 }]}>
            <Btn title={d.imageUrl ? "Fotoğrafı değiştir" : "Fotoğraf ekle"} kind="plain" icon="image-outline" busy={busy === "photo"} disabled={!!busy || pending} onPress={() => void photo()} />
            <Text style={errors.imageUrl ? u.fieldError : u.hint}>{errors.imageUrl || "Beyaz fon ve tek ürün en iyi sonucu verir."}</Text></View></View>
        <Field label="Ürün adı" value={d.name} onChangeText={set("name")} editable={!pending} error={errors.name} />
        <Field label="Stok kodu" value={d.sku} onChangeText={set("sku")} editable={!pending} autoCapitalize="characters" autoCorrect={false} error={errors.sku} />
        <Field label="Kategori" value={d.category} onChangeText={set("category")} editable={!pending} error={errors.category} />
        <Field label="Marka (isteğe bağlı)" value={d.brand} onChangeText={set("brand")} editable={!pending} />
        <Field label="Barkod (isteğe bağlı)" value={d.barcode} onChangeText={set("barcode")} editable={!pending} keyboardType="number-pad" />
        <Field label="Açıklama (isteğe bağlı)" value={d.description} onChangeText={set("description")} editable={!pending} multiline />
      </Card>
      {!product ? <><SectionTitle>Fiyat ve stok</SectionTitle>{sale}</> : null}
      <SectionTitle>Koli ve hazırlık</SectionTitle>
      <Card style={s.form}>
        <Field label="Bir kolideki ürün" suffix="adet" value={d.unitsPerBox} onChangeText={set("unitsPerBox")} editable={!pending} keyboardType="number-pad" error={errors.unitsPerBox} />
        <View style={s.pair}>
          <View style={u.flex}><Field label="En az sipariş" suffix="koli" value={d.minBoxes} onChangeText={set("minBoxes")} editable={!pending} keyboardType="number-pad" error={errors.minBoxes} /></View>
          <View style={u.flex}><Field label="Hazırlık süresi" suffix="gün" value={d.leadDays} onChangeText={set("leadDays")} editable={!pending} keyboardType="number-pad" error={errors.leadDays} /></View>
        </View>
      </Card>
    </ScrollView>
  </Sheet>;
}
const s = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 12, padding: 12, minHeight: 88 },
  tags: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6, marginTop: 5 },
  option: { gap: 9, padding: 18 }, optionTitle: { color: P.text, fontSize: 18, fontWeight: "800" },
  form: { gap: 14 }, pair: { flexDirection: "row", gap: 12, alignItems: "flex-start" }, photo: { flexDirection: "row", gap: 14, alignItems: "center" },
});
