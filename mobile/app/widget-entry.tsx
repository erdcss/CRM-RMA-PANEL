import { useEffect, useRef } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { ActivityIndicator, View } from 'react-native';
import { useAuth } from '@/contexts/AuthContext';

export default function WidgetEntry() {
  const router = useRouter();
  const { target, id } = useLocalSearchParams<{ target?: string; id?: string }>();
  const { session, loading } = useAuth();
  const routed = useRef(false);
  useEffect(() => {
    if (loading || routed.current || !session || session.user.mustChangePassword) return;
    routed.current = true;
    if (target === 'orders') router.replace('/my-orders' as never);
    else if (target === 'flash') router.replace('/flash-products' as never);
    else if (target === 'offers') router.replace('/campaigns' as never);
    else if (target === 'product' && typeof id === 'string' && /^[A-Za-z0-9._-]{1,100}$/.test(id)) router.replace({pathname:'/product/[id]',params:{id}} as never);
    else router.replace('/(tabs)/products' as never);
  }, [loading,session,target,id,router]);
  return <View style={{flex:1,alignItems:'center',justifyContent:'center',backgroundColor:'#101010'}}><ActivityIndicator color="#ffcc00"/></View>;
}
