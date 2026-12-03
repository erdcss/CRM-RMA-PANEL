// Shared browser/Electron navigation. Only traverse a previous entry that this
// same application actually created; deep links use an explicit local fallback.
const KEY="__caliskanNavigation";
type Entry={id:string;previous:string|null};
type Snapshot={scroll:number;value?:unknown};
const snapshots=new Map<string,Snapshot>();
let active:Entry|null=null;
let readPage:(()=>unknown)|null=null;
let installed=false;
let backing=false;
const entry=():Entry|null=>{const value=window.history.state?.[KEY];return value&&typeof value.id==="string"&&typeof value.previous!=="undefined"?value:null;};
const makeId=()=>globalThis.crypto?.randomUUID?.()||Date.now().toString(36)+Math.random().toString(36).slice(2);
const scrollElement=()=>document.querySelector<HTMLElement>('[data-dukkan-scroll="main"]')||document.querySelector<HTMLElement>("[data-navigation-scroll]")||document.scrollingElement as HTMLElement|null;
const remember=()=>{
 if(!active)return;
 const snapshot={scroll:scrollElement()?.scrollTop||0,value:readPage?.()};
 snapshots.set(active.id,snapshot);
 if(snapshots.size>100)snapshots.delete(snapshots.keys().next().value!);
};
export function installNavigationHistory(){
 if(installed||typeof window==="undefined")return;installed=true;
 const h=window.history,push=h.pushState.bind(h),replace=h.replaceState.bind(h);
 const withEntry=(data:unknown,value:Entry)=>({...((data&&typeof data==="object")?data:{}),[KEY]:value});
 active=entry()||{id:makeId(),previous:null};
 replace(withEntry(h.state,active),"");
 h.pushState=(data,unused,url)=>{
   remember();const old=active;active={id:makeId(),previous:old?.id||null};backing=false;
   try{push(withEntry(data,active),unused,url);}catch(error){active=old;throw error;}
 };
 h.replaceState=(data,unused,url)=>{
   active=entry()||active||{id:makeId(),previous:null};
   replace(withEntry(data,active),unused,url);
 };
 window.addEventListener("popstate",()=>{
   remember();active=entry();backing=false;
   const snap=active&&snapshots.get(active.id);
   if(snap){const id=active!.id;requestAnimationFrame(()=>requestAnimationFrame(()=>{if(active?.id===id){const el=scrollElement();if(el)el.scrollTop=snap.scroll;}}));}
 });
}
export function tryGoBack(){
 if(typeof window==="undefined"||!entry()?.previous)return false;
 if(!backing){backing=true;window.history.back();window.setTimeout(()=>{backing=false;},1000);}
 return true;
}
export function backOr(fallback:()=>void){if(!tryGoBack())fallback();}
export function readNavigationSnapshot<T>():{scroll:number;value?:T}|null{
 const current=entry();return current?(snapshots.get(current.id) as {scroll:number;value?:T}|undefined)||null:null;
}
export function registerNavigationSnapshot(reader:()=>unknown){readPage=reader;return()=>{if(readPage===reader)readPage=null;};}
