import { useCallback, useMemo, useState } from 'react';
import { FlatList, Pressable, RefreshControl, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import { CompactProductCard, gridProductWidth } from '@/components/products/CompactProductCard';
import { EmptyState } from '@/components/ui/EmptyState';
import { LoadingState } from '@/components/ui/LoadingState';
import { Screen } from '@/components/ui/Screen';
import { spacing } from '@/constants/theme';
import { useAppearance } from '@/contexts/AppearanceContext';
import { useAuth } from '@/contexts/AuthContext';
import { rmaApi, type B2BProduct } from '@/lib/api';
import { asCatalogProduct, productParams } from '@/lib/marketplace-products';
import { favoriteKey, useFavoriteKeys } from '@/lib/product-marks';

export default function FavoritesScreen() {
  const router = useRouter();
  const { palette } = useAppearance();
  const { session } = useAuth();
  const { width } = useWindowDimensions();
  const keys = useFavoriteKeys();
  const [products, setProducts] = useState<B2BProduct[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);

  const load = useCallback(async (refresh = false) => {
    setLoading(true);
    const [own, suppliers] = await Promise.allSettled([rmaApi.listB2BProducts(refresh), rmaApi.listMarketplaceProducts()]);
    setFailed(own.status === 'rejected' && suppliers.status === 'rejected');
    setProducts([
      ...(own.status === 'fulfilled' && Array.isArray(own.value) ? own.value : []),
      ...(suppliers.status === 'fulfilled' && Array.isArray(suppliers.value) ? suppliers.value.map(asCatalogProduct) : []),
    ]);
    setLoading(false);
  }, []);
  useFocusEffect(useCallback(() => { void load(); }, [load]));

  const favorites = useMemo(() => {
    const byKey = new Map(products.map((product) => [favoriteKey(product), product]));
    return [...keys].map((key) => byKey.get(key)).filter((product): product is B2BProduct => Boolean(product));
  }, [products, keys]);

  return <Screen style={{ backgroundColor: palette.background }}>
    <View style={styles.header}>
      <Pressable onPress={() => (router.canGoBack() ? router.back() : router.replace('/(tabs)' as never))} style={styles.back}
        accessibilityRole="button" accessibilityLabel="Geri dön">
        <Ionicons name="chevron-back" color={palette.text} size={25} />
      </Pressable>
      <Text style={[styles.title, { color: palette.text }]}>Favorilerim</Text>
    </View>
    <FlatList data={favorites} keyExtractor={(item) => favoriteKey(item)} numColumns={2}
      columnWrapperStyle={{ gap: spacing.sm, marginBottom: spacing.sm }} contentContainerStyle={styles.list}
      refreshControl={<RefreshControl refreshing={loading && products.length > 0} onRefresh={() => void load(true)} tintColor={palette.accent} />}
      renderItem={({ item }) => <CompactProductCard product={item} width={gridProductWidth(Math.max(1, width - 2 * spacing.lg))}
        signedIn={Boolean(session)} onLogin={() => router.push('/login')} onExpire={() => void load(true)}
        onPress={() => router.push({ pathname: '/product/[id]', params: productParams(item) } as never)} />}
      ListEmptyComponent={loading ? <LoadingState /> : <EmptyState icon="heart-outline"
        title={failed ? 'Favoriler yüklenemedi' : 'Henüz favori ürününüz yok'}
        description={failed ? 'Yenilemek için ekranı aşağı çekin.' : 'Ürün kartındaki kalbe dokunarak ürünü buraya ekleyebilirsiniz.'} />} />
  </Screen>;
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 8, minHeight: 60 },
  back: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 20 },
  list: { paddingHorizontal: spacing.lg, paddingBottom: 60, flexGrow: 1 },
});
