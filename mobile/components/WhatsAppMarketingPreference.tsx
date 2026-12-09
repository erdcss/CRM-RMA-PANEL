import { useCallback,useRef,useState } from 'react';
import { Switch,Text,View,Pressable,AppState } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { useAuth } from '@/contexts/AuthContext';
import { useAppearance } from '@/contexts/AppearanceContext';
import { rmaApi } from '@/lib/api';

export function WhatsAppMarketingPreference(){
  const {session}=useAuth();
  const userId=session?.user?.id;
  const {palette}=useAppearance();
  const [value,setValue]=useState<boolean|null>(null);
  const [saving,setSaving]=useState(false);
  const [error,setError]=useState('');
  const [message,setMessage]=useState('');
  const generation=useRef(0),busy=useRef(false);
  const load=useCallback(async()=>{
    if(!userId||busy.current)return;
    const token=++generation.current;
    setError('');setValue(null);
    try{
      const result=await rmaApi.getWhatsAppMarketingPreference();
      if(token===generation.current)setValue(result.optedIn);
    }catch(e){if(token===generation.current)setError(e instanceof Error?e.message:'Tercih alınamadı.');}
  },[userId]);
  useFocusEffect(useCallback(()=>{
    setValue(null);setMessage('');setError('');setSaving(false);busy.current=false;
    void load();
    const sub=AppState.addEventListener('change',state=>{if(state==='active')void load();});
    return()=>{generation.current++;busy.current=false;sub.remove();};
  },[load]));
  const update=async(next:boolean)=>{
    if(value===null||busy.current||!userId)return;
    busy.current=true;const token=++generation.current;setSaving(true);setError('');setMessage('');
    try{
      const result=await rmaApi.setWhatsAppMarketingPreference(next);
      if(token===generation.current){setValue(result.optedIn);setMessage(result.optedIn?'İzin açıldı.':'İzin kapatıldı.');}
    }catch(e){if(token===generation.current)setError(e instanceof Error?e.message:'Tercih kaydedilemedi.');}
    finally{if(token===generation.current){busy.current=false;setSaving(false);}}
  };
  return <View style={{paddingVertical:12,gap:9}}>
    <View style={{flexDirection:'row',alignItems:'center',gap:12}}>
      <Text style={{flex:1,fontSize:14,fontWeight:'700',color:palette.text}}>WhatsApp kampanya bildirimlerine izin ver</Text>
      <Switch accessibilityLabel="WhatsApp kampanya bildirimlerine izin ver" value={value===true} disabled={!userId||value===null||saving} onValueChange={v=>void update(v)} trackColor={{false:palette.border,true:'#15803d'}}/>
    </View>
    <Text style={{fontSize:12,lineHeight:19,color:palette.textSecondary}}>Çalışkan B2B tarafından WhatsApp üzerinden yeni ürün, tanıtım, indirim ve kampanya mesajları almayı kabul ediyorum. İzin isteğe bağlıdır. Buradan kapatabilir veya WhatsApp'tan DUR yazabilirsiniz. Sipariş ve hizmet bildirimlerinden ayrıdır.</Text>
    <Text accessibilityLiveRegion="polite" style={{fontSize:12,color:palette.textSecondary}}>{!userId?'Tercihinizi değiştirmek için giriş yapın.':saving?'Kaydediliyor…':error?error:value===null?'Yükleniyor…':message||(value?'İzin açık':'İzin kapalı')}</Text>
    {error&&userId?<Pressable accessibilityRole="button" onPress={()=>void load()}><Text style={{fontSize:12,fontWeight:'700',color:palette.text}}>Tekrar dene</Text></Pressable>:null}
  </View>;
}
