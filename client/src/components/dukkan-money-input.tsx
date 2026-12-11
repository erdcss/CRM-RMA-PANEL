import {useLayoutEffect,useRef,useState,type InputHTMLAttributes} from "react";
import {formatMoneyInput,parseMoneyInput,parsePastedMoney} from "@shared/dukkan-money-input";
type Props=Omit<InputHTMLAttributes<HTMLInputElement>,"type"|"value"|"onChange"|"step"> & {value:string|number;onValueChange:(value:string)=>void};
export function DukkanMoneyInput({value,onValueChange,min=0,max,onBlur,...props}:Props){
 const input=useRef<HTMLInputElement>(null),caret=useRef<number|null>(null);
 const [editing,setEditing]=useState<string|null>(null);
 const raw=editing!==null&&(editing===String(value)||(editing!==""&&value!==""&&Number(editing)===Number(value)))?editing:String(value??"");
 const display=formatMoneyInput(raw);
 const validate=(node:HTMLInputElement,v:string)=>{
  const n=Number(v);
  node.setCustomValidity(v!==""&&(!Number.isFinite(n)||n<Number(min)||(max!==undefined&&n>Number(max))||Math.abs(n*100-Math.round(n*100))>.001)?"Geçerli bir tutar girin.":"");
 };
 useLayoutEffect(()=>{const el=input.current;if(!el)return;validate(el,raw);if(caret.current!==null){el.setSelectionRange(caret.current,caret.current);caret.current=null;}});
 return <input {...props} ref={input} type="text" inputMode="decimal" value={display}
  onPaste={event=>{
   event.preventDefault();
   const el=event.currentTarget,rawPaste=parsePastedMoney(event.clipboardData.getData("text"));
   if(rawPaste===null)return;
   const start=el.selectionStart??0,end=el.selectionEnd??display.length;
   const next=start===0&&end===display.length?rawPaste:parseMoneyInput(display.slice(0,start)+formatMoneyInput(rawPaste)+display.slice(end));
   if(next===null)return;
   const formatted=formatMoneyInput(next);
   caret.current=formatted.length;validate(el,next);setEditing(next);onValueChange(next);
  }}
  onChange={event=>{
   const el=event.currentTarget,typed=el.value,pos=el.selectionStart??typed.length;
   const next=parseMoneyInput(typed);
   if(next===null){el.value=display;el.setSelectionRange(Math.min(pos,display.length),Math.min(pos,display.length));return;}
   const formatted=formatMoneyInput(next);
   const count=typed.slice(0,pos).replace(/\./g,"").length;
   let p=0,seen=0;while(p<formatted.length&&seen<count){if(formatted[p]!==".")seen++;p++;}
   caret.current=p;
   el.value=formatted;el.setSelectionRange(p,p);validate(el,next);setEditing(next);onValueChange(next);
  }}
  onBlur={event=>{setEditing(null);if(raw.endsWith("."))onValueChange(raw.slice(0,-1));onBlur?.(event);}}/>;
}
