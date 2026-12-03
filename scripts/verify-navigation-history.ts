import assert from "node:assert/strict";
import {installNavigationHistory,tryGoBack,readNavigationSnapshot,registerNavigationSnapshot,backOr} from "../client/src/lib/navigation-history";
const browser=new EventTarget();
const stack:Array<{state:any;url:string}>=[{state:null,url:"/dukkan?tab=overview"}];
let index=0;
const scroll={scrollTop:0};
const history={
 get state(){return stack[index].state;},
 pushState(state:any,_unused:string,url?:string){stack.splice(index+1);stack.push({state,url:url??stack[index].url});index++;},
 replaceState(state:any,_unused:string,url?:string){stack[index]={state,url:url??stack[index].url};},
 back(){if(index>0){index--;browser.dispatchEvent(new Event("popstate"));}}
};
Object.assign(globalThis,{window:Object.assign(browser,{history,setTimeout:()=>0}),document:{querySelector:()=>scroll,scrollingElement:scroll},requestAnimationFrame:(fn:()=>void)=>{fn();return 1;}});
installNavigationHistory();
let fallback=0;backOr(()=>fallback++);assert.equal(fallback,1,"Direct visits use a local fallback");
history.pushState(null,"","/dukkan?tab=products&category=elektrik");
const stop=registerNavigationSnapshot(()=>({page:3,search:"ampul"}));
scroll.scrollTop=640;
history.pushState(null,"","/dukkan/urunler/42");
stop();scroll.scrollTop=0;
history.replaceState(null,"","/dukkan/urunler/42?mode=edit");
assert.equal(tryGoBack(),true);
assert.equal(stack[index].url,"/dukkan?tab=products&category=elektrik");
assert.deepEqual(readNavigationSnapshot(),{scroll:640,value:{page:3,search:"ampul"}});
assert.equal(scroll.scrollTop,640);
assert.equal(tryGoBack(),true);
assert.equal(stack[index].url,"/dukkan?tab=overview");
assert.equal(tryGoBack(),false);
console.log("PASS: real history, replace mode, exact category, previous scroll/filter and deep-link fallback");
