import React,{useRef} from "react";
import {Linking,Pressable,SafeAreaView,StyleSheet,View} from "react-native";
import {CameraView,useCameraPermissions} from "expo-camera";
import {X} from "lucide-react-native";
import {Text} from "./ui-text";
import {Button} from "./document-ui";

export function BarcodeScanner({onCode,onClose}:{onCode:(code:string)=>void;onClose:()=>void}){
 const [permission,request]=useCameraPermissions();
 const done=useRef(false);
 return <View style={[StyleSheet.absoluteFill,{backgroundColor:"#17191c"}]}>
  {permission?.granted&&<CameraView style={StyleSheet.absoluteFill} facing="back"
   barcodeScannerSettings={{barcodeTypes:["ean13","ean8","upc_a","upc_e","code128","code39","itf14","qr"]}}
   onBarcodeScanned={({data})=>{if(done.current||!data)return;done.current=true;onCode(data);}}/>}
  <SafeAreaView style={{flex:1,justifyContent:"space-between"}}>
   <View style={{alignItems:"flex-end",padding:18}}><Pressable accessibilityRole="button" accessibilityLabel="Kamerayı kapat" onPress={onClose} style={{padding:11,borderRadius:22,backgroundColor:"#00000088"}}><X size={20} color="#fff"/></Pressable></View>
   {permission?.granted?<><View pointerEvents="none" style={{alignSelf:"center",width:"78%",height:130,borderWidth:1,borderColor:"#fff",borderRadius:12}}/>
    <Text style={{color:"#fff",textAlign:"center",padding:32}}>Barkodu çerçevenin içine getirin</Text></>:
   permission?<View style={{padding:26,gap:14,flex:1,justifyContent:"center"}}><Text style={{color:"#fff",textAlign:"center"}}>Barkod okutmak için kamera izni gerekiyor.</Text>
    <Button label={permission.canAskAgain?"Kameraya izin ver":"Ayarları aç"} onPress={()=>{if(permission.canAskAgain)void request();else void Linking.openSettings();}}/></View>:<View/>}
  </SafeAreaView>
 </View>;
}
