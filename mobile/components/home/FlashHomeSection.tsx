import {useEffect,useRef,useState} from 'react';
import {Pressable,ScrollView,StyleSheet,Text,View} from 'react-native';
import {Image} from 'expo-image';
import {Ionicons} from '@expo/vector-icons';
import {CompactProductCard,stripProductWidth} from '@/components/products/CompactProductCard';
import {homepageMediaUrl,type B2BProduct,type B2BTimedCampaign} from '@/lib/api';
import {activeFlashGroups,flashClock} from '@/lib/flash-products';

export function FlashCountdown({endAt,now}:{endAt:string;now:number}){
  return <View style={styles.timerWrap} accessibilityLabel="Fırsatın bitmesine kalan süre">
    <Text style={styles.timerCaption} numberOfLines={1}>Fırsatın Bitmesine Kalan Süre</Text>
    <View style={styles.timerRow}>
      {flashClock(endAt,now).map((part,index)=><View key={index} style={styles.timerPart}>
        <Text style={styles.timerNumber}>{part}</Text>
        <Text style={styles.timerUnit}>{['sa','dk','sn'][index]}</Text>
      </View>)}
    </View>
  </View>;
}
export function FlashHomeSection({title,imageId,campaigns,products,signedIn,onRefresh,onRoute}:{
  title:string;imageId?:string;campaigns:B2BTimedCampaign[];products:B2BProduct[];signedIn:boolean;onRefresh:()=>void;onRoute:(path:string)=>void;
}){
  const [now,setNow]=useState(Date.now());
  const [viewport,setViewport]=useState(0);
  const [failedImage,setFailedImage]=useState(false);
  const [artworkRatio,setArtworkRatio]=useState(4);
  const notified=useRef(new Set<string>());
  const refreshRef=useRef(onRefresh);
  refreshRef.current=onRefresh;
  const image=homepageMediaUrl(imageId);
  useEffect(()=>{setFailedImage(false);setArtworkRatio(4);},[image]);
  useEffect(()=>{
    if(!campaigns.length)return;
    const tick=()=>setNow(Date.now());
    tick();const timer=setInterval(tick,1000);
    return ()=>clearInterval(timer);
  },[campaigns]);
  useEffect(()=>{
    const expired=campaigns.filter(c=>Date.parse(c.ends_at)<=now&&!notified.current.has(c.id+':'+c.ends_at));
    if(expired.length){expired.forEach(c=>notified.current.add(c.id+':'+c.ends_at));refreshRef.current();}
  },[campaigns,now]);
  const groups=activeFlashGroups(campaigns,products,now);
  if(!groups.length)return null;
  const tileWidth=stripProductWidth(viewport||320);
  return <View style={styles.shell}>
    {groups.map(({campaign,offers})=><View key={campaign.id} style={styles.group}>
      <View style={styles.header}>
        <View style={styles.titleArea}>
          {image&&!failedImage?<Image key={image} source={{uri:image}} style={[styles.artwork,{aspectRatio:artworkRatio}]} contentFit="contain"
            contentPosition="left" cachePolicy="memory-disk" accessibilityLabel={title}
            onLoad={({source})=>{
              if(Number.isFinite(source.width)&&Number.isFinite(source.height)&&source.width>0&&source.height>0){
                setArtworkRatio(source.width/source.height);
              }
            }}
            onError={()=>setFailedImage(true)}/>:
            <><View style={styles.titleRow}><Ionicons name="flash" color="#FFCD00" size={20}/>
              <Text style={styles.title} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.65}>{title}</Text></View>
              <View style={styles.scarcity}><Text style={styles.scarcityText} numberOfLines={1}>Sınırlı Stok, Kaçırma!</Text></View></>}
        </View>
        <FlashCountdown endAt={campaign.ends_at} now={now}/>
        <Pressable accessibilityRole="button" accessibilityLabel="Tüm Flash Ürünler" onPress={()=>onRoute('/flash-products')}
          style={styles.allButton}><Text style={styles.allText} numberOfLines={2}>Tüm Flash Ürünler</Text>
          <Ionicons name="chevron-forward" color="#151515" size={11}/></Pressable>
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} onLayout={event=>setViewport(event.nativeEvent.layout.width)}
        contentContainerStyle={styles.tiles}>
        {offers.slice(0,12).map(product=><CompactProductCard key={String(product.id)} product={product} width={tileWidth}
          signedIn={signedIn} onLogin={()=>onRoute('/login')} onExpire={onRefresh}
          onPress={()=>onRoute('/product/'+encodeURIComponent(String(product.id)))}/>)}
      </ScrollView>
    </View>)}
  </View>;
}

const styles=StyleSheet.create({
  shell:{width:'100%',marginTop:5,borderWidth:1,borderColor:'#C8A02C',borderRadius:12,padding:7,backgroundColor:'#191712',gap:8},
  group:{gap:6},
  header:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:5,minHeight:46},
  titleArea:{flex:1,minWidth:0,alignItems:'flex-start',justifyContent:'center',gap:2},
  artwork:{width:'100%',alignSelf:'stretch'},
  titleRow:{flexDirection:'row',alignItems:'center',gap:2,width:'100%'},
  title:{color:'#FFFFFF',fontSize:13,lineHeight:17,fontWeight:'400',flex:1,minWidth:0},
  scarcity:{backgroundColor:'#FFCD00',borderRadius:4,paddingHorizontal:3,paddingVertical:1,maxWidth:'100%'},
  scarcityText:{fontSize:7,lineHeight:10,color:'#171717',fontWeight:'400'},
  timerWrap:{flexShrink:0,alignItems:'center',gap:2},
  timerCaption:{color:'#EEEEEE',fontSize:7,lineHeight:10,fontWeight:'400'},
  timerRow:{flexDirection:'row',gap:3,alignItems:'center'},
  timerPart:{minWidth:22,paddingHorizontal:3,paddingVertical:2,borderRadius:4,backgroundColor:'#FFCD00',alignItems:'center'},
  timerNumber:{fontSize:12,lineHeight:14,color:'#151515',fontWeight:'400',fontVariant:['tabular-nums']},
  timerUnit:{fontSize:6,lineHeight:7,color:'#151515',fontWeight:'400'},
  allButton:{maxWidth:'28%',flexDirection:'row',alignItems:'center',gap:2,backgroundColor:'#FFCD00',borderRadius:10,paddingHorizontal:5,paddingVertical:4},
  allText:{fontSize:8,lineHeight:11,color:'#151515',fontWeight:'400',flexShrink:1},
  tiles:{flexDirection:'row',alignItems:'stretch',gap:8},
});
