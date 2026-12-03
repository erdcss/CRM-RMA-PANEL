import type {ComponentPropsWithoutRef} from "react";
import {useLocation} from "wouter";
import {backOr} from "@/lib/navigation-history";
/** A back link with normal link semantics for direct visits and modified clicks. */
export function PreviousPageLink({href,onClick,...props}:ComponentPropsWithoutRef<"a">&{href:string}){
 const [,navigate]=useLocation();
 return <a {...props} href={href} onClick={event=>{
  onClick?.(event);
  if(event.defaultPrevented||event.button!==0||event.ctrlKey||event.metaKey||event.shiftKey||event.altKey||props.target==="_blank")return;
  event.preventDefault();
  backOr(()=>{if(href.startsWith("/")&&!href.startsWith("//"))navigate(href,{replace:true});else window.location.assign(href);});
 }}/>;
}
