import { useEffect, useRef, useState } from 'react';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { ActivityIndicator, AppState, Pressable, StyleSheet, Text, View } from 'react-native';
import { ProductCardBoldText } from '@/components/ui/AppTypography';
import { spacing } from '@/constants/theme';
import { useStockAlert } from '@/hooks/useStockAlert';
import { appAlert } from '@/lib/appAlert';
import type { B2BProduct } from '@/lib/api';
import { useFavorite } from '@/lib/product-marks';
import { orderRules, productImage, quickAddProduct } from '@/lib/product-order';
import { trackTikTokAddToCart } from '@/lib/tiktok-commerce-events';
import { FlashProductBadge } from './FlashProductBadge';

// Exactly 2.5 cards plus two gaps fit within the visible horizontal strip.
export function stripProductWidth(viewport: number) {
  return Math.max(1, Math.floor((viewport - 2 * spacing.sm) / 2.5));
}
export function gridProductWidth(viewport: number) {
  return Math.max(1, Math.floor((viewport - spacing.sm) / 2));
}
function money(value: string | number) {
  return Number(value).toLocaleString('tr-TR', {minimumFractionDigits:2,maximumFractionDigits:2}) + ' ₺';
}
type Props = {
  product: B2BProduct;
  width: number;
  signedIn: boolean;
  newArrival?: boolean;
  hidePrice?: boolean;
  onPress: () => void;
  onLogin: () => void;
  onExpire?: () => void;
};
export function CompactProductCard({product,width,signedIn,newArrival,hidePrice,onPress,onLogin,onExpire}:Props) {
  const image = productImage(product);
  const {pack,minBoxes,canOrder} = orderRules(product);
  // The standard card has no visible timer. Keep a one-shot expiry check so
  // the badge disappears and the catalogue refreshes when the offer ends.
  const endAt = product.timed_campaign_end_at || '';
  const deadline = Date.parse(endAt);
  const campaignKey = String(product.id)+':'+String(product.timed_campaign_id||'')+':'+endAt;
  const [expiredKey,setExpiredKey] = useState('');
  const notifiedKey = useRef('');
  const refreshRef = useRef(onExpire);
  refreshRef.current = onExpire;
  const hasTimedOffer = !product.marketplace && Boolean(product.timed_campaign_id) && Number.isFinite(deadline);
  const expired = hasTimedOffer && (expiredKey===campaignKey || deadline<=Date.now());
  const flashActive = hasTimedOffer && !expired && canOrder;
  useEffect(()=>{
    if(!hasTimedOffer)return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const check=()=>{
      if(timer!==undefined)clearTimeout(timer);
      const remaining=deadline-Date.now();
      if(remaining<=0){
        setExpiredKey(campaignKey);
        if(notifiedKey.current!==campaignKey){
          notifiedKey.current=campaignKey;
          refreshRef.current?.();
        }
      }else{
        timer=setTimeout(check,Math.min(remaining+1,2_147_483_647));
      }
    };
    check();
    const subscription=AppState.addEventListener('change',state=>{if(state==='active')check();});
    return ()=>{if(timer!==undefined)clearTimeout(timer);subscription.remove();};
  },[hasTimedOffer,deadline,campaignKey]);
  const badgeSize = Math.min(46,Math.max(30,Math.round(width*0.30)));
  // Do not present an expired promotional price while waiting for fresh catalog data.
  const price = expired ? null : product.price;
  const hasPrice = price != null && String(price).trim()!=='' && Number.isFinite(Number(price)) && Number(price) > 0;
  const small = width < 150;
  const {favorite,toggle:toggleFavorite} = useFavorite(product);
  const alert = useStockAlert(product);
  const [adding,setAdding] = useState(false);
  const [added,setAdded] = useState(false);
  const addedTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(()=>()=>{if(addedTimer.current)clearTimeout(addedTimer.current);},[]);

  async function onFavorite(){
    if(!signedIn){onLogin();return;}
    try{await toggleFavorite();}
    catch(error){appAlert('Favori kaydedilemedi',error instanceof Error?error.message:'Lütfen tekrar deneyin.');}
  }
  async function onAdd(){
    if(!signedIn){onLogin();return;}
    if(adding)return;
    setAdding(true);
    try{
      const boxes=await quickAddProduct(product);
      void trackTikTokAddToCart(product,boxes);
      setAdded(true);
      if(addedTimer.current)clearTimeout(addedTimer.current);
      addedTimer.current=setTimeout(()=>setAdded(false),2400);
      appAlert('Sepete eklendi',product.name+' · Sepetinizde '+boxes+' koli ('+boxes*pack+' adet) var.',undefined,'success');
    }catch(error){appAlert('Ürün eklenemedi',error instanceof Error?error.message:'Lütfen tekrar deneyin.');}
    finally{setAdding(false);}
  }

  return <View style={[styles.card,{width}]}>
    {/* The buttons stay outside this area: nested buttons are unreachable for screen readers. */}
    <Pressable style={styles.main} onPress={onPress} accessibilityRole="button"
      accessibilityLabel={(product.name || 'Ürün')+', '+(canOrder?'stokta':'stokta yok')+', ürün detayını aç'}>
      <View style={styles.imageWrap}>
        {image ? <Image source={{uri:image}} style={styles.image} contentFit="contain"
          cachePolicy="memory-disk" recyclingKey={String(product.id)} /> :
          <Ionicons name="cube-outline" size={34} color="#9CA3AF"/>}
        {!canOrder ? <View pointerEvents="none" style={styles.dimmed}/> : null}
        {newArrival ? <View style={styles.newBadge}><Text style={styles.newText}>YENİ</Text></View> : null}
        {flashActive ? <FlashProductBadge size={badgeSize}/>:null}
      </View>
      <View style={[styles.body,small&&styles.bodySmall]}>
        <View style={styles.skuBadge}><Text style={styles.sku} numberOfLines={1} maxFontSizeMultiplier={1.2}>{product.sku || 'Ürün'}</Text></View>
        <ProductCardBoldText style={[styles.name,small&&styles.nameSmall]} numberOfLines={2} maxFontSizeMultiplier={1.2}>{product.name || 'Ürün'}</ProductCardBoldText>
        {product.seller_name ? <Text style={styles.seller} numberOfLines={1} maxFontSizeMultiplier={1.2}>{product.seller_name}</Text> : null}
        <View style={[styles.stockBadge,!canOrder&&styles.noStockBadge]}>
          <View style={[styles.dot,!canOrder&&styles.noStockDot]}/>
          <Text style={[styles.stockText,!canOrder&&styles.noStockText]} numberOfLines={1} maxFontSizeMultiplier={1.2}>
            {canOrder?'Stokta':'Stokta Yok'}
          </Text>
        </View>
        <Text style={styles.pack} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} maxFontSizeMultiplier={1.2}>Koli {pack} adet · Min. {minBoxes} koli</Text>
        <View style={styles.priceBlock}>
          <Text style={styles.priceLabel} numberOfLines={1} maxFontSizeMultiplier={1.2}>Toptan Fiyat</Text>
          {hidePrice ? <Text style={styles.priceNote}>Fiyat bilgisi gizli</Text>
            : !signedIn ? <Text style={styles.priceNote} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>Fiyat için giriş yapın</Text>
            : hasPrice && price != null ? <>
              {flashActive && product.original_price!=null && Number.isFinite(Number(product.original_price))
                ? <Text style={styles.oldPrice} numberOfLines={1} maxFontSizeMultiplier={1.2}>{money(product.original_price)}</Text>:null}
              <ProductCardBoldText style={[styles.price,small&&styles.priceSmall]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6} maxFontSizeMultiplier={1.2}>{money(price)}</ProductCardBoldText>
            </> : <Text style={styles.priceNote}>{expired?'Fiyat güncelleniyor…':'Fiyat belirtilmedi'}</Text>}
        </View>
      </View>
    </Pressable>
    <View style={[styles.footer,small&&styles.footerSmall]}>
      {canOrder ? <Pressable style={({pressed})=>[styles.button,(pressed||adding)&&styles.pressed]} onPress={()=>void onAdd()}
          disabled={adding||(signedIn&&!hasPrice)} accessibilityRole="button" accessibilityState={{disabled:adding||(signedIn&&!hasPrice)}}
          accessibilityLabel={signedIn?product.name+' ürününü sepete ekle':'Giriş yap'}>
          {adding ? <ActivityIndicator size="small" color="#111111"/> :
            <Ionicons name={!signedIn?'log-in-outline':added?'checkmark':'cart-outline'} size={small?16:20} color="#111111"/>}
          <ProductCardBoldText style={[styles.buttonText,small&&styles.buttonTextSmall]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} maxFontSizeMultiplier={1.1}>
            {!signedIn?'Giriş Yap':added?'Eklendi':'Sepete Ekle'}</ProductCardBoldText>
        </Pressable> :
        <Pressable style={({pressed})=>[styles.button,styles.notify,alert.subscribed&&styles.notifyOn,(pressed||alert.busy)&&styles.pressed]}
          onPress={()=>{if(!signedIn)onLogin();else void alert.toggle();}} disabled={alert.busy} accessibilityRole="button"
          accessibilityState={{disabled:alert.busy,selected:alert.subscribed}}
          accessibilityLabel={product.name+(alert.subscribed?' için stok bildirimini kapat':' stoklara girince haber ver')}>
          {alert.busy ? <ActivityIndicator size="small" color="#111111"/> :
            <Ionicons name={alert.subscribed?'notifications':'notifications-outline'} size={small?15:18} color={alert.subscribed?'#166534':'#111111'}/>}
          <ProductCardBoldText style={[styles.notifyText,small&&styles.notifyTextSmall,alert.subscribed&&styles.notifyTextOn]} numberOfLines={2} maxFontSizeMultiplier={1.1}>
            {alert.subscribed?'Bildirim Açık':'Stok Gelince Haber Ver'}</ProductCardBoldText>
        </Pressable>}
    </View>
    <Pressable style={({pressed})=>[styles.favorite,small&&styles.favoriteSmall,pressed&&styles.pressed]} onPress={()=>void onFavorite()} hitSlop={8}
      accessibilityRole="button" accessibilityState={{selected:favorite}}
      accessibilityLabel={product.name+(favorite?' favorilerden çıkar':' favorilere ekle')}>
      <Ionicons name={favorite?'heart':'heart-outline'} size={small?17:20} color={favorite?'#DC2626':'#111111'}/>
    </Pressable>
  </View>;
}
const styles=StyleSheet.create({
  card:{backgroundColor:'#FFFFFF',borderWidth:1,borderColor:'#E5E7EB',borderRadius:18,overflow:'hidden',flexShrink:0},
  main:{flex:1},
  imageWrap:{width:'100%',aspectRatio:1,padding:8,backgroundColor:'#FFFFFF',alignItems:'center',justifyContent:'center'},
  image:{width:'100%',height:'100%'},
  dimmed:{...StyleSheet.absoluteFillObject,backgroundColor:'rgba(17,24,39,0.22)'},
  newBadge:{position:'absolute',top:8,left:8,paddingHorizontal:6,paddingVertical:3,borderRadius:6,backgroundColor:'#FFCD00'},
  newText:{fontSize:9,color:'#111827'},
  favorite:{position:'absolute',top:8,right:8,width:34,height:34,borderRadius:10,backgroundColor:'#F7F7F8',alignItems:'center',justifyContent:'center',
    shadowColor:'#000000',shadowOpacity:0.12,shadowRadius:4,shadowOffset:{width:0,height:2},elevation:2},
  favoriteSmall:{top:6,right:6,width:29,height:29,borderRadius:9},
  body:{flex:1,paddingHorizontal:12,paddingTop:8,gap:6},
  bodySmall:{paddingHorizontal:9,gap:5},
  skuBadge:{alignSelf:'flex-start',maxWidth:'100%',backgroundColor:'#ECECEE',borderRadius:8,paddingHorizontal:8,paddingVertical:2},
  sku:{fontSize:11,lineHeight:16,color:'#3F3F46'},
  name:{fontSize:14,lineHeight:20,minHeight:40,color:'#111111'},
  nameSmall:{fontSize:12,lineHeight:17,minHeight:34},
  seller:{fontSize:10,lineHeight:14,color:'#6B7280'},
  stockBadge:{alignSelf:'flex-start',maxWidth:'100%',borderRadius:8,paddingHorizontal:8,paddingVertical:3,backgroundColor:'#DCFCE7',flexDirection:'row',alignItems:'center',gap:5},
  dot:{width:8,height:8,borderRadius:4,backgroundColor:'#16A34A'},
  stockText:{fontSize:11,lineHeight:16,color:'#166534',flexShrink:1},
  noStockBadge:{backgroundColor:'#FEE2E2'},noStockDot:{backgroundColor:'#DC2626'},noStockText:{color:'#B91C1C'},
  pack:{fontSize:10,lineHeight:14,color:'#6B7280'},
  priceBlock:{marginTop:'auto',borderTopWidth:1,borderTopColor:'#E5E7EB',paddingTop:7},
  priceLabel:{fontSize:11,lineHeight:16,color:'#6B7280'},
  price:{fontSize:20,lineHeight:28,color:'#111111'},
  priceSmall:{fontSize:16,lineHeight:23},
  priceNote:{fontSize:12,lineHeight:23,color:'#6B7280'},
  oldPrice:{fontSize:11,lineHeight:15,color:'#6B7280',textDecorationLine:'line-through'},
  footer:{paddingHorizontal:10,paddingTop:8,paddingBottom:10},
  footerSmall:{paddingHorizontal:7,paddingTop:6,paddingBottom:8},
  button:{height:44,borderRadius:12,backgroundColor:'#FFCD00',flexDirection:'row',alignItems:'center',justifyContent:'center',gap:7,paddingHorizontal:6},
  buttonText:{fontSize:14,lineHeight:20,color:'#111111',flexShrink:1},
  buttonTextSmall:{fontSize:12,lineHeight:17},
  notify:{backgroundColor:'#FFFFFF',borderWidth:1,borderColor:'#D1D5DB'},
  notifyOn:{backgroundColor:'#DCFCE7',borderColor:'#86EFAC'},
  notifyText:{fontSize:12,lineHeight:16,color:'#111111',flexShrink:1,textAlign:'center'},
  notifyTextSmall:{fontSize:10,lineHeight:14},
  notifyTextOn:{color:'#166534'},
  pressed:{opacity:0.65},
});
