import { useEffect, useState } from 'react';
import { Linking, Pressable, ScrollView, StyleSheet, Switch, Text, View, Platform } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import Constants from 'expo-constants';
import { Screen } from '@/components/ui/Screen';
import { useAppearance } from '@/contexts/AppearanceContext';
import { useAuth } from '@/contexts/AuthContext';
import { homeWidgetsAvailable, orderWidgetEnabled, setOrderWidgetEnabled } from '@/lib/ios-home-widgets';

export default function SettingsScreen() {
  const router = useRouter();
  const { palette } = useAppearance();
  const appVersion = Constants.expoConfig?.version || '1.0.1';
  const { session } = useAuth();
  const widgetUser = session?.user?.role === 'b2b_customer' && session.user.isActive && !session.user.mustChangePassword ? String(session.user.id) : null;
  const [widgetEnabled,setWidgetEnabled]=useState(false);
  const [widgetBusy,setWidgetBusy]=useState(false);
  const [widgetError,setWidgetError]=useState('');
  useEffect(()=>{
    let mounted=true;
    setWidgetEnabled(false);setWidgetError('');
    if(widgetUser&&homeWidgetsAvailable)void orderWidgetEnabled(widgetUser).then(value=>{if(mounted)setWidgetEnabled(value);}).catch(()=>{if(mounted)setWidgetError('Araç takımı ayarı okunamadı.');});
    return ()=>{mounted=false;};
  },[widgetUser]);
  const changeWidget=async(enabled:boolean)=>{
    if(!widgetUser||widgetBusy)return;
    setWidgetBusy(true);setWidgetError('');
    try{await setOrderWidgetEnabled(widgetUser,enabled);setWidgetEnabled(enabled);}
    catch{setWidgetError('Sipariş özeti güncellenemedi. Tekrar deneyin.');}
    finally{setWidgetBusy(false);}
  };
  return <Screen edges={['top', 'bottom']} style={{ backgroundColor: palette.background }}>
    <ScrollView contentContainerStyle={styles.page}>
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} style={styles.back} accessibilityLabel="Geri dön">
          <Ionicons name="chevron-back" size={25} color={palette.text} />
        </Pressable>
        <Text style={[styles.title, { color: palette.text }]}>Ayarlar</Text>
        <View style={styles.back} />
      </View>
      <View style={[styles.card, { backgroundColor: palette.surface, borderColor: palette.border }]}>
        <Pressable style={styles.action} onPress={() => void Linking.openURL('https://b2b.ecalisgan.com/destek')}>
          <Ionicons name="headset-outline" size={20} color={palette.text} />
          <Text style={[styles.actionText, { color: palette.text }]}>Yardım Merkezi</Text>
          <Ionicons name="chevron-forward" size={18} color={palette.muted} />
        </Pressable>
        <Pressable style={styles.action} onPress={() => void Linking.openURL('https://b2b.ecalisgan.com')}>
          <Ionicons name="information-circle-outline" size={20} color={palette.text} />
          <Text style={[styles.actionText, { color: palette.text }]}>Çalışkan B2B Hakkında</Text>
          <Ionicons name="chevron-forward" size={18} color={palette.muted} />
        </Pressable>
      </View>
      {Platform.OS==='ios'&&homeWidgetsAvailable&&<View style={[styles.card,{backgroundColor:palette.surface,borderColor:palette.border,marginTop:16}]}>
        <Text style={{fontWeight:'800',fontSize:16,color:palette.text,marginBottom:8}}>Ana Ekran Araç Takımları</Text>
        <Text style={{fontSize:12,color:palette.textSecondary,lineHeight:19}}>iPhone ana ekranına uzun basın, Düzenle → Araç Takımı Ekle → Çalışkan B2B seçin. Yeni ürünler, Flash Ürünler, Günün Fırsatları ve Sipariş Takibi seçeneklerinden birini ekleyin.</Text>
        {widgetUser&&<View style={{flexDirection:'row',alignItems:'center',gap:12,marginTop:14}}>
          <View style={{flex:1}}><Text style={{fontWeight:'700',color:palette.text}}>Sipariş özetini göster</Text><Text style={{fontSize:11,color:palette.textSecondary,marginTop:4}}>İzin verirseniz yalnızca sipariş durumlarının toplam adetleri paylaşılır. Ana ekranda başkaları da görebilir.</Text></View>
          <Switch accessibilityLabel="Sipariş özetini araç takımında göster" value={widgetEnabled} disabled={widgetBusy} onValueChange={value=>void changeWidget(value)} trackColor={{true:'#e6b800'}}/>
        </View>}
        {!!widgetError&&<Text accessibilityRole="alert" style={{fontSize:12,color:'#b91c1c',marginTop:10}}>{widgetError}</Text>}
      </View>}
      <Text style={[styles.version, { color: palette.textSecondary }]}>Çalışkan B2B sürümü {appVersion}</Text>
    </ScrollView>
  </Screen>;
}
const styles=StyleSheet.create({
  page:{ flexGrow:1,paddingHorizontal:17,paddingTop:10,paddingBottom:24 },
  header:{ flexDirection:'row',alignItems:'center',justifyContent:'space-between',minHeight:53,marginBottom:20 },
  back:{ width:42,height:42,alignItems:'center',justifyContent:'center' },
  title:{ fontSize:19,fontWeight:'900' },
  card:{ borderWidth:1,borderRadius:20,padding:15 },
  action:{ minHeight:60,flexDirection:'row',alignItems:'center',gap:13,paddingHorizontal:7 },
  actionText:{ flex:1,fontSize:14,fontWeight:'600' },
  version:{ marginTop:'auto',paddingTop:24,textAlign:'center',fontSize:12,fontWeight:'300',fontStyle:'italic' },
});
