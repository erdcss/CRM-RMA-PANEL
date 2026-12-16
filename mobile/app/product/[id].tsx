import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  Easing,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';

import { Screen } from '@/components/ui/Screen';
import { Text } from '@/components/ui/AppTypography';
import { useAppearance, type AppPalette } from '@/contexts/AppearanceContext';
import { useAuth } from '@/contexts/AuthContext';
import { colors, minTouchTarget, radius, spacing, typography } from '@/constants/theme';
import { absoluteMediaUrl, rmaApi, type B2BProduct } from '@/lib/api';
import { asCatalogProduct, isMarketplaceProduct } from '@/lib/marketplace-products';
import { addToOrderList } from '@/lib/b2b-order-list';
import {trackTikTokAddToCart,trackTikTokProductView} from '@/lib/tiktok-commerce-events';
import { appAlert } from '@/lib/appAlert';
import { ProductShareSheet } from '@/components/products/ProductShareSheet';
import { TimedCampaignNotice } from '@/components/products/TimedCampaignNotice';
import { FlashProductBadge } from '@/components/products/FlashProductBadge';
import { monitorMobileProduct } from '@/lib/customer-insights';
import { registerB2BPush } from '@/lib/push';

function money(value: string | number | null | undefined) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return '—';
  return `${numeric.toLocaleString('tr-TR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} ₺`;
}

function productImages(product?: B2BProduct | null): string[] {
  if (!product) return [];
  const urls = [ ...(Array.isArray(product.images) ? product.images : []), product.image_data, product.image_url ]
    .map(value => absoluteMediaUrl(value))
    .filter((value):value is string => Boolean(value));
  return [...new Set(urls)];
}

export default function ProductDetailScreen() {
  const { palette } = useAppearance();
  const styles = useMemo(() => buildStyles(palette), [palette]);
  const router = useRouter();
  const params = useLocalSearchParams<{ id?: string; slug?: string }>();
  const { session } = useAuth();

  const [product, setProduct] = useState<B2BProduct | null>(null);
  const [galleryWidth,setGalleryWidth]=useState(0);
  const [galleryIndex,setGalleryIndex]=useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [companyLogo,setCompanyLogo]=useState<string|null>(null);
  const [quantity, setQuantity] = useState(1);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [adding, setAdding] = useState(false);
  const [added, setAdded] = useState(false);
  const [shareOpen,setShareOpen]=useState(false);
  const [stockAlertSubscribed,setStockAlertSubscribed]=useState(false);
  const [stockAlertBusy,setStockAlertBusy]=useState(false);
  const successTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if(successTimer.current) clearTimeout(successTimer.current); }, []);
  const progress = useRef(new Animated.Value(0)).current;
  const [detailsHeight, setDetailsHeight] = useState(0);

  useEffect(() => {
    const animation = Animated.timing(progress, {
      toValue: drawerOpen ? 1 : 0,
      duration: 380,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false, // Height and opacity move together for a true sliding drawer.
    });
    animation.start();
    return () => animation.stop();
  }, [drawerOpen, progress]);

  const id = String(params.id || '');
  const marketplaceId = id.startsWith('mp-') ? Number(id.slice(3)) : null;
  const sellerSlug = String(params.slug || '');
  const alertKind = marketplaceId ? 'marketplace' as const : 'b2b' as const;
  const alertProductId = marketplaceId ? String(marketplaceId) : id;

  useEffect(() => {
    let active=true;
    setStockAlertSubscribed(false);
    if (!id || session?.user?.role !== 'b2b_customer' || session.user.isActive !== true) return;
    void rmaApi.getStockAlert(alertKind,alertProductId).then(result => {
      if(active)setStockAlertSubscribed(result.subscribed);
    }).catch(error=>console.warn('[stock-alert] Lookup unavailable',error));
    return () => {active=false;};
  }, [id,alertKind,alertProductId,session?.user?.id,session?.access_token]);

  useEffect(() => {
    if (!id) return;
    setLoading(true);
    setError('');

    const request = marketplaceId && sellerSlug
      ? rmaApi.getMarketplaceProduct(sellerSlug, marketplaceId).then(asCatalogProduct)
      : rmaApi.getB2BProduct(id);
    request
      .then((value) => {
        setProduct(value);
        setGalleryIndex(0);
        setQuantity(Math.max(1, Number(value.min_order_qty || 1)));
      })
      .catch((loadError) => {
        setError(
          loadError instanceof Error ? loadError.message : 'Ürün yüklenemedi.',
        );
      })
      .finally(() => setLoading(false));
  }, [id, sellerSlug, session?.access_token]);

  useEffect(() => {
    const until = product?.timed_campaign_end_at ? Date.parse(product.timed_campaign_end_at) : NaN;
    if (!Number.isFinite(until) || until <= Date.now() || marketplaceId) return;
    const timer = setTimeout(() => {
      void rmaApi.getB2BProduct(id).then(setProduct).catch(error =>
        console.warn('Timed campaign price refresh failed:', error));
    }, Math.max(1, until - Date.now() + 1000));
    return () => clearTimeout(timer);
  }, [id, marketplaceId, product?.timed_campaign_end_at]);

  useEffect(() => {
    if (!product) return;
    let active=true;
    void rmaApi.getPublicBranding()
      .then(branding=>{
        if (active) setCompanyLogo(absoluteMediaUrl(branding.b2b_mobile_logo));
      })
      .catch(()=>{ /* Use the store icon if the branding service is unavailable. */ });
    return () => { active=false; };
  }, [product?.id, product?.seller_slug]);

  useEffect(() => {
    if (!product?.id || session?.user?.role !== 'b2b_customer' || session.user.isActive !== true) return;
    return monitorMobileProduct(String(product.id), String(product.name || 'Ürün'));
  }, [product?.id, product?.name, session?.access_token]);

  useEffect(()=>{
    if(!product||String(product.id)!==id)return;
    // Consent and SDK availability are checked inside the tracking bridge.
    void trackTikTokProductView(product);
  },[product,id]);

  const pack = Math.max(1, Number(product?.units_per_box || 1));
  const min = Math.max(1, Number(product?.min_order_qty || 1));
  const stock = Math.max(0, Number(product?.stock || 0));
  const maxBoxes = product?.allow_backorder ? Math.max(min,10000) : Math.max(0, Math.floor(stock / pack));
  const soldOut = stock === 0;
  const cannotOrder = maxBoxes < min;
  const effectiveQuantity = Math.min(
    maxBoxes || min,
    Math.max(min, quantity < min ? min : quantity),
  );

  const total = useMemo(() => {
    if (!product?.price) return 0;
    return Number(product.price) * pack * effectiveQuantity;
  }, [product?.price, pack, effectiveQuantity]);

  if (loading) {
    return (
      <Screen style={{ backgroundColor: palette.background }}>
        <View style={styles.centerState}>
          <Ionicons name="cube-outline" size={38} color={palette.muted} />
          <Text style={styles.stateTitle}>Ürün yükleniyor…</Text>
        </View>
      </Screen>
    );
  }

  if (!product || error) {
    return (
      <Screen style={{ backgroundColor: palette.background }}>
        <View style={styles.centerState}>
          <Ionicons name="cube-outline" size={38} color={palette.muted} />
          <Text style={styles.stateTitle}>Ürün bulunamadı</Text>
          <Text style={styles.stateText}>{error || 'Ürün bilgisine ulaşılamadı.'}</Text>
          <Pressable style={styles.primaryButton} onPress={() => router.back()}>
            <Text style={styles.primaryButtonText}>Ürünlere Dön</Text>
          </Pressable>
        </View>
      </Screen>
    );
  }

  const images = productImages(product);
  const image = images[0] || null;
  const isSellerProduct = isMarketplaceProduct(product);
  const showFlashBadge = !product.marketplace && Boolean(product.timed_campaign_id) && Boolean(product.timed_campaign_end_at) && !cannotOrder;
  const flashBadgeSize = Math.min(76,Math.max(48,Math.round((galleryWidth||320)*0.19)));
  const loggedIn =
    session?.user?.role === 'b2b_customer' && session?.user?.isActive === true;

  return (
    <Screen style={{ backgroundColor: palette.background }} edges={['top','bottom']}>
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.page}
      >
<View style={{flexDirection:'row',alignItems:'center',justifyContent:'space-between'}}>
          <Pressable style={styles.back} onPress={() => router.back()}>
            <Ionicons name="chevron-back" size={20} color={palette.textSecondary} />
            <Text style={styles.backText}>Ürünlere dön</Text>
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel="Ürünü paylaş"
            onPress={()=>setShareOpen(true)} style={{width:46,height:46,borderRadius:14,backgroundColor:palette.surfaceSecondary,borderWidth:1,borderColor:palette.border,alignItems:'center',justifyContent:'center'}}>
            <Ionicons name="share-social-outline" size={23} color={palette.text}/>
          </Pressable>
        </View>

        <View style={styles.imageCard} onLayout={(event) => setGalleryWidth(event.nativeEvent.layout.width)}>
          {images.length ? (
            <ScrollView
              style={{width:galleryWidth || 320,height:galleryWidth || 320}}
              horizontal
              pagingEnabled
              nestedScrollEnabled
              showsHorizontalScrollIndicator={false}
              scrollEventThrottle={16}
              onMomentumScrollEnd={(event) => {
                const width = event.nativeEvent.layoutMeasurement.width || galleryWidth;
                setGalleryIndex(width ? Math.min(images.length - 1, Math.max(0, Math.round(event.nativeEvent.contentOffset.x / width))) : 0);
              }}
            >
              {images.map((url, index) => (
                <Image
                  key={url + index}
                  source={{ uri: url }}
                  style={[styles.productImage, { width: galleryWidth || 320, height: galleryWidth || 320 }, cannotOrder && styles.unavailableGalleryImage]}
                  contentFit="contain"
                  cachePolicy="memory-disk"
                />
              ))}
            </ScrollView>
          ) : (
            <Ionicons name="cube-outline" size={72} color={colors.border} />
          )}
          {cannotOrder ? (
            <View style={styles.soldOutGalleryBanner} pointerEvents="none">
              <Ionicons name="ban-outline" size={20} color="#FFFFFF"/>
              <Text style={styles.soldOutGalleryBannerText}>{soldOut ? 'STOKTA YOK' : 'STOK YETERSİZ'}</Text>
            </View>
          ) : null}
          {showFlashBadge ? <FlashProductBadge size={flashBadgeSize} right={8} endAt={product.timed_campaign_end_at}/> : null}
          {images.length > 0 ? (
            <View style={styles.imageCounter} pointerEvents="none">
              <Text style={styles.imageCounterText}>{Math.min(galleryIndex + 1, images.length)}/{images.length}</Text>
            </View>
          ) : null}
        </View>

        <View style={styles.detailCard}>
          <Text style={styles.name}>{product.name || 'Ürün'}</Text>
          <View style={styles.productAttributes} accessibilityLabel="Ürün bilgileri">
            {([
              {key:'barcode',label:'Barkod Numarası',value:product.barcode || 'Belirtilmemiş'},
              {key:'sku',label:'Stok Kodu',value:product.sku || 'Belirtilmemiş'},
              {key:'brand',label:'Marka',value:product.brand || 'Belirtilmemiş'},
              {key:'category',label:'Kategori',value:product.category || 'Belirtilmemiş'},
            ] as const).map(field => (
              <View key={field.key} style={[styles.attributeCell,{borderColor:palette.border,backgroundColor:palette.surfaceSecondary}]}>
                <Text style={[styles.attributeLabel,{color:palette.textSecondary}]}>{field.label}</Text>
                <Text selectable numberOfLines={2} style={[styles.attributeValue,{color:palette.text}]}>{field.value}</Text>
              </View>
            ))}
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={isSellerProduct ? `${product.seller_name || 'Satıcı'} mağazasını görüntüle` : 'Çalışkan B2B ürünlerini görüntüle'}
            onPress={() => {
              if (isSellerProduct && product.seller_slug) {
                router.push({pathname:'/marketplace/store/[slug]',params:{slug:product.seller_slug}} as never);
              } else {
                router.push('/(tabs)' as never);
              }
            }}
            style={[styles.sellerCard,{backgroundColor:palette.surfaceSecondary,borderColor:palette.border}]}
          >
            <View style={{height:44,width:44,borderRadius:11,backgroundColor:palette.surface,alignItems:'center',justifyContent:'center',overflow:'hidden'}}>
              {(isSellerProduct ? product.seller_logo_url : companyLogo) ? (
                <Image
                  source={{uri:absoluteMediaUrl(isSellerProduct ? product.seller_logo_url : companyLogo)||undefined}}
                  style={{height:'100%',width:'100%'}} contentFit="contain"
                />
              ) : (
                <Ionicons name="storefront-outline" size={24} color={palette.textSecondary}/>
              )}
            </View>
            <View style={{flex:1}}>
              <Text numberOfLines={1} style={{fontWeight:'800',fontSize:14,color:palette.text}}>
                {isSellerProduct ? (product.seller_name || 'Onaylı tedarikçi') : 'Çalışkan B2B'}
              </Text>
              <Text style={{fontSize:12,color:palette.accent,marginTop:3,fontWeight:'700'}}>
                {isSellerProduct ? 'Mağazayı görüntüle →' : 'Çalışkan mağazasını gör →'}
              </Text>
            </View>
            <Ionicons name="chevron-forward" color={palette.textSecondary} size={20}/>
          </Pressable>
          {cannotOrder ? (
            <View style={styles.outOfStockNotice} accessibilityRole="alert">
              <Ionicons name="cube-outline" size={29} color="#C81E1E" />
              <View style={{flex:1}}>
                <Text style={styles.outOfStockNoticeTitle}>
                  {soldOut ? 'Stoklar Tükenmiştir' : 'Sipariş İçin Yeterli Stok Yok'}
                </Text>
                <Text style={styles.outOfStockNoticeText}>
                  {soldOut ? 'Bu ürünümüzün stokları şu anda tükenmiştir.' : 'Mevcut stok minimum koli siparişini karşılamıyor.'}
                </Text>
              </View>
            </View>
          ) : null}
          {product.timed_campaign_end_at ? <TimedCampaignNotice
            endAt={product.timed_campaign_end_at} title={product.timed_campaign_title}
            stock={product.stock} unitsPerBox={product.units_per_box}
            onExpire={()=>void rmaApi.getB2BProduct(id).then(setProduct).catch(()=>undefined)}
          /> : null}
          {loggedIn&&product.timed_campaign_end_at&&product.original_price!=null ? (
            <View style={{flexDirection:'row',alignItems:'center',gap:8,marginTop:10}}>
              <Text style={{color:palette.textSecondary,fontSize:12}}>Normal birim fiyat</Text>
              <Text style={{color:palette.textSecondary,textDecorationLine:'line-through',fontWeight:'700'}}>
                {money(product.original_price)}
              </Text>
              <Text style={{fontWeight:'900',color:'#DC2626'}}>{money(product.price)}</Text>
            </View>
          ) : null}
          {product.description ? (
            <View style={styles.descriptionBox}>
              <Text style={styles.description}>{product.description}</Text>
            </View>
          ) : null}

          {product.collection_name ? (
            <Text style={styles.collection}>{product.collection_name}</Text>
          ) : null}

          {loggedIn && product.price != null ? (
            <View style={styles.priceSection}>
              <Text style={styles.priceLabel}>B2B fiyatı</Text>
              <View style={styles.vatPriceRow}>
                <Text style={styles.price}>{money(product.price)}</Text>
                <Text style={styles.vatPriceNote}>Fiyatlarımıza KDV dahildir</Text>
              </View>
              <Text style={styles.priceNote}>Birim fiyat · Koli içi {pack} adet</Text>
            </View>
          ) : null}
          <View style={styles.infoGrid}>
            <InfoCard
              icon="albums-outline"
              label="Koli içi"
              value={`${pack} adet`}
            />
            <InfoCard
              icon="storefront-outline"
              label="Sipariş durumu"
              value={cannotOrder ? 'Siparişe kapalı' : 'Siparişe açık'}
              valueColor={cannotOrder ? '#B91C1C' : undefined}
            />
            <InfoCard
              icon="shield-checkmark-outline"
              label="Minimum"
              value={`${min} koli`}
            />
          </View>

          {product.allow_backorder&&<Text style={{marginTop:10,color:palette.textSecondary,fontSize:12}}>Tedarik durumuna göre teslimat süresi değişebilir.</Text>}
          {Array.isArray(product.features) && product.features.length > 0 ? (
            <View style={styles.features}>
              <Text style={styles.featuresTitle}>Ürün Özellikleri</Text>
              {product.features.map((feature, index) => (
                <View key={`${feature}-${index}`} style={styles.featureRow}>
                  <Ionicons
                    name="checkmark-circle-outline"
                    size={18}
                    color={palette.textSecondary}
                  />
                  <Text style={styles.featureText}>{feature}</Text>
                </View>
              ))}
            </View>
          ) : null}

          <View style={styles.shippingBox}>
            <Ionicons name="car-outline" size={21} color={palette.textSecondary} />
            <Text style={styles.shippingText}>
              {cannotOrder
                ? 'Bu ürün şu anda siparişe kapalıdır.'
                : isSellerProduct
                ? 'Tedarikçi siparişiniz, satıcı onayı bekleyecek şekilde kaydedilir; ödeme henüz alınmaz.'
                : loggedIn
                  ? 'Siparişinizi desteklenen ödeme seçenekleriyle tamamlayabilirsiniz.'
                  : 'Sipariş ve sevkiyat seçenekleri giriş yaptıktan sonra aktif olur.'}
            </Text>
          </View>
        </View>
      </ScrollView>
      <View style={[styles.dockContainer, { backgroundColor: palette.background }]}>
        {cannotOrder ? (
          <View style={styles.unavailableDock}>
            <View style={styles.unavailableDockTitleRow}>
              <Ionicons name="cube-outline" size={20} color="#B91C1C"/>
              <Text style={styles.unavailableDockTitle}>
                {soldOut ? 'Stoklar Tükenmiştir' : 'Sipariş İçin Yeterli Stok Yok'}
              </Text>
            </View>
            <View style={styles.unavailableDockButton} accessibilityRole="text">
              <Ionicons name="ban-outline" size={19} color="#6B7280"/>
              <Text style={styles.unavailableDockButtonText}>Satın Alınamaz</Text>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={stockAlertSubscribed ? 'Stok bildirimini iptal et' : 'Stok gelince haber ver'}
              accessibilityState={{disabled:stockAlertBusy}}
              disabled={stockAlertBusy}
              style={[styles.stockNotifyButton,stockAlertSubscribed && styles.stockNotifyButtonActive,stockAlertBusy && {opacity:0.5}]}
              onPress={async()=>{
                if(!loggedIn){router.push('/login');return;}
                setStockAlertBusy(true);
                try{
                  if(stockAlertSubscribed){
                    await rmaApi.cancelStockAlert(alertKind,alertProductId);
                    setStockAlertSubscribed(false);
                    appAlert('Stok bildirimi iptal edildi','Bu ürün için yeniden stok bildirimi gönderilmeyecek.');
                  }else{
                    await rmaApi.subscribeStockAlert(alertKind,alertProductId);
                    setStockAlertSubscribed(true);
                    const pushEnabled=await registerB2BPush();
                    appAlert('Stok uyarısı oluşturuldu',
                      pushEnabled
                        ? 'Ürün yeniden siparişe açıldığında cihazınıza ve uygulama içi bildirimlerinize haber vereceğiz.'
                        : 'Ürün yeniden stokta olduğunda Bildirimlerim ekranından haberdar olabilirsiniz. Telefon bildirimi için bildirim iznini açın.',
                      undefined,'success');
                  }
                }catch(error){
                  appAlert('Stok bildirimi kaydedilemedi',error instanceof Error?error.message:'Tekrar deneyin');
                }finally{setStockAlertBusy(false);}
              }}
            >
              <Ionicons name={stockAlertSubscribed?'checkmark-circle-outline':'notifications-outline'} size={20} color="#B91C1C"/>
              <Text style={styles.stockNotifyButtonText} numberOfLines={2}>
                {stockAlertBusy ? 'İşleniyor...' : stockAlertSubscribed ? 'Bildirim Aktif · İptal Et' : 'Stok Gelince Haber Ver'}
              </Text>
            </Pressable>
          </View>
        ) : (
          <>
        <Animated.View
          pointerEvents={drawerOpen ? 'none' : 'auto'}
          importantForAccessibility={drawerOpen ? 'no-hide-descendants' : 'auto'}
          style={[
            styles.collapsedSummary,
            {
              backgroundColor: palette.surfaceSecondary,
              borderColor: palette.border,
              height: progress.interpolate({ inputRange: [0, 1], outputRange: [43, 0] }),
              opacity: progress.interpolate({ inputRange: [0, 0.7, 1], outputRange: [1, 0, 0] }),
            },
          ]}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Sipariş ayrıntılarını aç"
            onPress={() => setDrawerOpen(true)}
            style={styles.summaryPress}
          >
            <View style={styles.summaryField}>
              <Text style={[styles.summaryLabel, { color: palette.textSecondary }]}>GENEL TUTAR</Text>
              <Text style={[styles.summaryValue, { color: palette.text }]} numberOfLines={1}>
                {loggedIn && product.price != null ? money(total) : 'Giriş gerekli'}
              </Text>
            </View>
            <View style={styles.summaryField}>
              <Text style={[styles.summaryLabel, { color: palette.textSecondary }]}>SİPARİŞ EDİLEN ADET</Text>
              <Text style={[styles.summaryValue, { color: palette.text }]}>{effectiveQuantity * pack} adet</Text>
            </View>
            <Ionicons name="chevron-up" size={21} color={palette.text} />
          </Pressable>
        </Animated.View>
        <Animated.View
          pointerEvents={drawerOpen ? 'auto' : 'none'}
          importantForAccessibility={drawerOpen ? 'auto' : 'no-hide-descendants'}
          style={{
            height: progress.interpolate({
              inputRange: [0, 1],
              outputRange: [0, detailsHeight],
            }),
            opacity: progress.interpolate({ inputRange: [0, 0.22, 1], outputRange: [0, 0.15, 1] }),
            overflow: 'hidden',
          }}
        >
          <View
            onLayout={event => {
              const height = Math.ceil(event.nativeEvent.layout.height);
              if (height > 0 && height !== detailsHeight) setDetailsHeight(height);
            }}
            style={[styles.expandedPanel, { backgroundColor: palette.surface, borderColor: palette.border }]}
          >
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Sipariş ayrıntılarını kapat"
              onPress={() => setDrawerOpen(false)}
              style={styles.expandedHeader}
            >
              <Text style={[styles.expandedTitle, { color: palette.text }]}>Sipariş Detayları</Text>
              <Ionicons name="chevron-down" size={22} color={palette.text} />
            </Pressable>
            <View style={styles.dockFacts}>
              <View style={[styles.dockFact, { backgroundColor: palette.surfaceSecondary }]}>
                <Text style={[styles.dockLabel, { color: palette.textSecondary }]}>Sipariş koli</Text>
                <Text style={[styles.dockValue, { color: palette.text }]}>{effectiveQuantity} koli</Text>
              </View>
              <View style={[styles.dockFact, { backgroundColor: palette.surfaceSecondary }]}>
                <Text style={[styles.dockLabel, { color: palette.textSecondary }]}>Koli içi</Text>
                <Text style={[styles.dockValue, { color: palette.text }]}>{pack} adet</Text>
              </View>
              <View style={[styles.dockFact, { backgroundColor: palette.surfaceSecondary }]}>
                <Text style={[styles.dockLabel, { color: palette.textSecondary }]}>Toplam adet</Text>
                <Text style={[styles.dockValue, { color: palette.text }]}>{effectiveQuantity * pack}</Text>
              </View>
            </View>
            <View style={styles.detailLines}>
              <View style={styles.detailLine}>
                <Text style={[styles.dockLabel, { color: palette.textSecondary }]}>Birim ürün fiyatı</Text>
                <Text style={[styles.detailAmount, { color: palette.text }]}>
                  {loggedIn && product.price != null ? money(product.price) : 'Giriş gerekli'}
                </Text>
              </View>
              <View style={styles.detailLine}>
                <Text style={[styles.dockLabel, { color: palette.textSecondary }]}>Koli fiyatı</Text>
                <Text style={[styles.detailAmount, { color: palette.text }]}>
                  {loggedIn && product.price != null ? money(Number(product.price) * pack) : '—'}
                </Text>
              </View>
              <View style={styles.detailLine}>
                <Text style={[styles.dockLabel, { color: palette.textSecondary }]}>Minimum sipariş</Text>
                <Text style={[styles.detailAmount, { color: palette.text }]}>{min} koli</Text>
              </View>
              <View style={styles.detailLine}>
                <Text style={[styles.dockLabel, { color: palette.textSecondary }]}>Sipariş durumu</Text>
                <Text style={[styles.detailAmount, { color: palette.text }]}>{cannotOrder?'Siparişe kapalı':'Siparişe açık'}</Text>
              </View>
            </View>
            <View style={styles.dockTotalRow}>
              <Text style={[styles.detailAmount, { color: palette.textSecondary }]}>Genel toplam</Text>
              <Text style={styles.expandedTotal}>
                {loggedIn && product.price != null ? money(total) : 'Giriş gerekli'}
              </Text>
            </View>
            {maxBoxes < min ? <Text style={styles.stockWarning}>Minimum sipariş için yeterli stok yok.</Text> : null}
          </View>
        </Animated.View>
        <View style={[styles.fixedOrderRow, { backgroundColor: palette.surface, borderColor: palette.border }]}>
          <View style={[styles.compactStepper, { borderColor: palette.border }]}>
            <Pressable
              style={styles.compactStepButton}
              accessibilityLabel="Koli azalt"
              disabled={!loggedIn || adding || effectiveQuantity <= min}
              onPress={() => setQuantity(Math.max(min, effectiveQuantity - 1))}
            >
              <Ionicons name="remove" size={19} color={!loggedIn || effectiveQuantity <= min ? palette.muted : palette.text} />
            </Pressable>
            <Text style={[styles.compactStepValue, { color: palette.text }]}>{effectiveQuantity}</Text>
            <Pressable
              style={styles.compactStepButton}
              accessibilityLabel="Koli artır"
              disabled={!loggedIn || adding || effectiveQuantity >= maxBoxes}
              onPress={() => setQuantity(Math.min(maxBoxes, effectiveQuantity + 1))}
            >
              <Ionicons name="add" size={19} color={!loggedIn || effectiveQuantity >= maxBoxes ? palette.muted : palette.text} />
            </Pressable>
          </View>
          <View style={styles.unitPriceColumn}>
            <Text style={[styles.unitPriceLabel, { color: palette.textSecondary }]}>ÜRÜN FİYATI / ADET</Text>
            <Text style={[styles.unitPriceValue, { color: palette.text }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>
              {loggedIn && product.price != null ? money(product.price) : 'Giriş gerekli'}
            </Text>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={loggedIn ? (added ? 'Siparişlere eklendi' : 'Siparişlere ekle') : 'İşletme hesabıyla giriş yap'}
            style={[styles.fixedCartButton, added && styles.fixedCartSuccess, (adding || (loggedIn && maxBoxes < min)) && styles.disabledButton]}
            disabled={adding || (loggedIn && maxBoxes < min)}
            onPress={async () => {
              if (!loggedIn) {
                router.push('/login');
                return;
              }
              if (adding) return;
              setAdding(true);
              try {
                await addToOrderList({
                  productId: String(product.id), sku: String(product.sku || ''),
                  name: product.name || 'Ürün', image, unitPrice: Number(product.price || 0),
                  unitsPerBox: pack, boxQuantity: effectiveQuantity, minOrderQty: min, stock, allowBackorder: product.allow_backorder===true,
                  ...(isSellerProduct ? {
                    marketplaceProductId: Number(product.marketplace_product_id),
                    sellerSlug: product.seller_slug,
                    sellerName: product.seller_name,
                  } : {}),
                });
                // Emit only after the native order-list write has actually succeeded.
                // Keep advertising analytics independent from the purchase flow.
                void trackTikTokAddToCart(product,effectiveQuantity);
                setAdded(true);
                if(successTimer.current)clearTimeout(successTimer.current);
                successTimer.current=setTimeout(()=>setAdded(false),2400);
                appAlert('Siparişlere eklendi', product.name + ' · ' + effectiveQuantity + ' koli sipariş listenize eklendi.', undefined, 'success');
              } catch (e) {
                appAlert('Ürün eklenemedi', e instanceof Error ? e.message : 'Tekrar deneyin.');
              } finally {
                setAdding(false);
              }
            }}
          >
            <Ionicons name={loggedIn ? 'cart-outline' : 'log-in-outline'} size={17} color="#111827" />
            <Text style={styles.fixedCartText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>
              {adding ? 'Ekleniyor…' : !loggedIn ? 'Giriş Yap' : added ? 'Siparişlere Eklendi' : 'Siparişlere Ekle'}
            </Text>
          </Pressable>
        </View>
          </>
        )}
      </View>
      <ProductShareSheet product={product} imageUri={image}
        visible={shareOpen} onClose={()=>setShareOpen(false)}/>
    </Screen>
  );
}

function InfoCard({
  icon,
  label,
  value,
  valueColor,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  value: string;
  valueColor?: string;
}) {
  const { palette } = useAppearance();
  const styles = useMemo(() => buildStyles(palette), [palette]);
  return (
    <View style={styles.infoCard}>
      <Ionicons name={icon} size={18} color={palette.textSecondary} />
      <Text style={styles.infoLabel}>{label}</Text>
      <Text style={[styles.infoValue, valueColor ? {color:valueColor} : undefined]}>{value}</Text>
    </View>
  );
}

const buildStyles = (palette: AppPalette) => StyleSheet.create({
  sellerCard:{marginTop:14,padding:12,borderRadius:12,borderWidth:1,flexDirection:'row',alignItems:'center',gap:10},
  outOfStockNotice: {
    marginTop: 14, borderRadius: 13, padding: 15,
    backgroundColor: '#FFF1F2', borderWidth: 1, borderColor: '#FFE4E6',
    flexDirection: 'row', alignItems: 'flex-start', gap: 12,
  },
  outOfStockNoticeTitle: { fontSize: 16, fontWeight: '900', color: '#B91C1C' },
  outOfStockNoticeText: { marginTop: 5, fontSize: 12, lineHeight: 19, color: '#475569' },
  unavailableDock: {
    marginHorizontal: 14, marginBottom: 7, padding: 13, borderRadius: 16,
    borderWidth: 1, borderColor: '#E2E8F0', backgroundColor: '#FFFFFF',
  },
  unavailableDockTitleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 9, marginBottom: 10 },
  unavailableDockTitle: { color: '#B91C1C', fontWeight: '800', fontSize: 14, flexShrink: 1 },
  unavailableDockButton: {
    minHeight: 47, flexDirection: 'row', justifyContent: 'center', alignItems: 'center',
    gap: 8, borderRadius: 11, backgroundColor: '#E5E7EB',
  },
  unavailableDockButtonText: { fontSize: 14, fontWeight: '800', color: '#6B7280' },
  stockNotifyButton: {
    minHeight: 50, marginTop: 9, borderRadius: 11, borderWidth: 1, borderColor: '#E11D48',
    backgroundColor: '#FFF1F2', paddingHorizontal: 12, paddingVertical: 10,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
  },
  stockNotifyButtonActive: { backgroundColor: '#FFFFFF', borderColor: '#FDA4AF' },
  stockNotifyButtonText: {fontSize: 13, fontWeight: '800', color: '#B91C1C', flexShrink: 1, textAlign: 'center'},
  unavailableGalleryImage: {opacity:0.48},
  soldOutGalleryBanner: {
    position:'absolute',top:'42%',left:20,right:20,borderRadius:26,minHeight:50,
    backgroundColor:'#C91F2C',borderWidth:2,borderColor:'#FFFFFF',
    flexDirection:'row',alignItems:'center',justifyContent:'center',gap:10,padding:10,
  },
  soldOutGalleryBannerText:{color:'#FFFFFF',fontSize:17,fontWeight:'900',flexShrink:1},
  dockContainer: { paddingTop: 0 },
  collapsedSummary: {
    marginHorizontal: 14,
    borderWidth: 1,
    borderBottomWidth: 0,
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    overflow: 'hidden',
  },
  summaryPress: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 13,
    gap: 10,
  },
  summaryField: { flex: 1, minWidth: 0 },
  summaryLabel: { fontSize: 9, fontWeight: '700' },
  summaryValue: { fontSize: 13, fontWeight: '900', marginTop: 2 },
  expandedPanel: {
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 17,
    borderTopLeftRadius: 18,
    borderTopRightRadius: 18,
    borderWidth: 1,
    borderBottomWidth: 0,
  },
  expandedHeader: {
    minHeight: 39,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  expandedTitle: { fontSize: 16, fontWeight: '900' },
  dockLabel: { fontSize: 11, fontWeight: '600' },
  dockFacts: { flexDirection: 'row', gap: 7 },
  dockFact: { flex: 1, minWidth: 0, padding: 9, borderRadius: 10 },
  dockValue: { fontSize: 14, fontWeight: '800', marginTop: 5 },
  detailLines: { marginTop: 9 },
  detailLine: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 30,
    gap: 10,
  },
  detailAmount: { fontSize: 12, fontWeight: '800', textAlign: 'right' },
  dockTotalRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderTopWidth: 1,
    borderColor: palette.border,
    marginTop: 10,
    paddingTop: 11,
  },
  expandedTotal: { fontSize: 20, fontWeight: '900', color: '#FACC15' },
  fixedOrderRow: {
    borderTopWidth: 1,
    minHeight: 68,
    paddingHorizontal: 12,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  compactStepper: {
    height: 46,
    borderRadius: 11,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    overflow: 'hidden',
  },
  compactStepButton: { width: 34, height: 44, alignItems: 'center', justifyContent: 'center' },
  compactStepValue: { minWidth: 29, textAlign: 'center', fontWeight: '900', color: palette.text, fontSize: 14 },
  unitPriceColumn: { flex: 1, minWidth: 0 },
  unitPriceLabel: { fontSize: 9, fontWeight: '600' },
  unitPriceValue: { fontSize: 13, fontWeight: '900', marginTop: 3 },
  fixedCartButton: {
    minHeight: 46,
    minWidth: 96,
    maxWidth: 128,
    borderRadius: 11,
    backgroundColor: '#FFCD00',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingHorizontal: 9,
  },
  fixedCartSuccess: { backgroundColor: '#22C55E' },
  fixedCartText: { fontSize: 11, fontWeight: '900', color: '#111827', flexShrink: 1 },

  page: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.lg,
    paddingBottom: spacing.xxxl,
  },
  back: {
    minHeight: minTouchTarget,
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    marginBottom: spacing.md,
    paddingHorizontal: spacing.md,
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor: palette.surface,
  },
  backText: {
    ...typography.bodyMedium,
    color: palette.textSecondary,
  },
  imageCard: {
    aspectRatio: 1,
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor: palette.surface,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  productImage: {
    height: '100%',
  },
  imageCounter:{position:'absolute',right:12,bottom:12,backgroundColor:'rgba(12,20,31,0.8)',borderRadius:13,paddingHorizontal:12,paddingVertical:7},
  imageCounterText:{color:'#FFFFFF',fontWeight:'800',fontSize:12},
  detailCard: {
    marginTop: spacing.md,
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor: palette.surface,
    padding: spacing.lg,
  },
  productAttributes:{
    marginTop:spacing.md,
    flexDirection:'row',
    flexWrap:'wrap',
    gap:8,
  },
  attributeCell:{
    flexGrow:1,
    flexBasis:'47%',
    minWidth:130,
    borderWidth:1,
    borderRadius:radius.md,
    paddingHorizontal:12,
    paddingVertical:10,
    minHeight:59,
    justifyContent:'center',
  },
  attributeLabel:{
    fontSize:11,
    fontWeight:'400',
    marginBottom:4,
  },
  attributeValue:{
    fontSize:13,
    fontWeight:'600',
  },
  sku: {
    ...typography.caption,
    color: palette.muted,
  },
  skuStrong: {
    color: palette.textSecondary,
    fontWeight: '700',
  },
  name: {
    ...typography.title,
    color: palette.text,
    fontWeight: '900',
    marginTop: spacing.xs,
  },
  descriptionBox: {
    marginTop: spacing.md,
    borderRadius: radius.md,
    backgroundColor: palette.surfaceSecondary,
    padding: spacing.md,
  },
  description: {
    ...typography.body,
    color: palette.textSecondary,
  },
  collection: {
    ...typography.body,
    color: palette.muted,
    marginTop: spacing.sm,
  },
  priceSection: {
    marginTop: spacing.lg,
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: palette.border,
    paddingVertical: spacing.lg,
  },
  priceLabel: {
    ...typography.body,
    color: palette.muted,
  },
  price: {
    ...typography.largeTitle,
    color: palette.text,
    fontWeight: '900',
    marginTop: 2,
  },
  vatPriceRow: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", columnGap: 10, rowGap: 4 },
  vatPriceNote: { fontSize: 12, lineHeight: 18, color: palette.textSecondary, flexShrink: 1 },
  priceNote: {
    ...typography.caption,
    color: palette.muted,
    marginTop: spacing.xs,
  },
  lockedPrice: {
    ...typography.subtitle,
    color: palette.text,
    fontWeight: '800',
    marginTop: spacing.xs,
  },
  primaryButton: {
    minHeight: 50,
    marginTop: spacing.md,
    borderRadius: radius.md,
    backgroundColor: '#111827',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
  },
  primaryButtonText: {
    ...typography.bodyMedium,
    color: '#FFFFFF',
    fontWeight: '800',
  },
  infoGrid: {
    marginTop: spacing.lg,
    gap: 7,
  },
  infoCard: {
    minHeight: 44,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor:palette.surfaceSecondary,
    paddingHorizontal:spacing.md,
    flexDirection:'row',
    alignItems:'center',
    gap:10,
  },
  infoLabel:{...typography.caption,color:palette.textSecondary,flex:1},
  infoValue:{...typography.bodyMedium,color:palette.text,fontWeight:'800'},
  orderCard: {
    marginTop: spacing.lg,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: palette.border,
    padding: spacing.lg,
  },
  orderTitle: {
    ...typography.bodyMedium,
    color: palette.text,
    fontWeight: '800',
  },
  orderSubtitle: {
    ...typography.caption,
    color: palette.muted,
    marginTop: 2,
  },
  quantityControl: {
    marginTop: spacing.md,
    alignSelf: 'flex-start',
    minHeight: 44,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: palette.border,
    flexDirection: 'row',
    alignItems: 'center',
    overflow: 'hidden',
  },
  quantityButton: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: palette.surface,
  },
  quantityValue: {
    minWidth: 58,
    height: 44,
    textAlign: 'center',
    textAlignVertical: 'center',
    ...typography.bodyMedium,
    color: palette.text,
    fontWeight: '900',
    borderLeftWidth: 1,
    borderRightWidth: 1,
    borderColor: palette.border,
    lineHeight: 44,
  },
  totalBox: {
    marginTop: spacing.md,
    borderRadius: radius.md,
    backgroundColor: palette.surfaceSecondary,
    padding: spacing.md,
  },
  totalLabel: {
    ...typography.caption,
    color: palette.textSecondary,
  },
  totalValue: {
    ...typography.subtitle,
    color: palette.text,
    fontWeight: '900',
    marginTop: spacing.xs,
  },
  stockWarning: {
    ...typography.caption,
    color: colors.danger,
    marginTop: spacing.md,
    fontWeight: '700',
  },
  checkoutButton: {
    minHeight: 52,
    marginTop: spacing.md,
    borderRadius: radius.md,
    backgroundColor: '#FACC15',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
  },
  checkoutButtonText: {
    ...typography.bodyMedium,
    color: '#111827',
    fontWeight: '900',
  },
  disabledButton: {
    opacity: 0.5,
  },
  features: {
    marginTop: spacing.lg,
  },
  featuresTitle: {
    ...typography.subtitle,
    color: palette.text,
    fontWeight: '800',
    marginBottom: spacing.sm,
  },
  featureRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
    paddingVertical: spacing.xs,
  },
  featureText: {
    ...typography.body,
    color: palette.textSecondary,
    flex: 1,
  },
  shippingBox: {
    marginTop: spacing.lg,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor: palette.surfaceSecondary,
    padding: spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  shippingText: {
    ...typography.body,
    color: palette.textSecondary,
    flex: 1,
  },
  centerState: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.xxl,
  },
  stateTitle: {
    ...typography.title,
    color: palette.text,
    fontWeight: '800',
    marginTop: spacing.md,
  },
  stateText: {
    ...typography.body,
    color: palette.textSecondary,
    textAlign: 'center',
    marginTop: spacing.xs,
  },
});
