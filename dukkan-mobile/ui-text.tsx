import React,{createContext,useContext} from "react";
import {StyleSheet,Text as NativeText,TextInput as NativeInput,type TextProps,type TextInputProps,type TextStyle} from "react-native";

/** One small, light type scale for the whole app. Every screen imports its
 * Text and TextInput from here, so no screen can bring back large or bold type. */
export function compactSize(size:number){
 if(size>=22)return 17;
 if(size>=18)return 15;
 if(size>=16)return 14;
 if(size>=14)return 13;
 if(size>=12)return 12;
 return Math.max(10,size);
}
export function compactStyle(input:unknown,nested:boolean,base=13):TextStyle{
 const style={...(StyleSheet.flatten(input as TextStyle)||{})};
 if(typeof style.fontSize==="number"){
  const size=compactSize(style.fontSize);
  if(typeof style.lineHeight==="number")style.lineHeight=Math.max(size+4,Math.round(style.lineHeight*size/style.fontSize));
  style.fontSize=size;
 }else if(!nested)style.fontSize=base;
 const weight=style.fontWeight;
 if(weight!==undefined||!nested)style.fontWeight=weight==="bold"||Number(weight)>=600?"400":"300";
 return style;
}
const Nested=createContext(false);
export function Text({style,children,...rest}:TextProps){
 const nested=useContext(Nested);
 return <NativeText {...rest} style={compactStyle(style,nested)}><Nested.Provider value={true}>{children}</Nested.Provider></NativeText>;
}
export function TextInput({style,...rest}:TextInputProps){
 return <NativeInput {...rest} style={compactStyle(style,false)}/>;
}
