import {test} from "node:test";
import assert from "node:assert/strict";
import {normalizeDesktopHero} from "./desktop-hero";
import {DEFAULT_HERO_GRADIENT,DESKTOP_HERO_MAX_BANNERS} from "../shared/desktop-hero";

const id="a".repeat(32),imageId="b".repeat(32);
test("a site without saved settings shows the hero with automatic transitions",()=>{
 assert.deepEqual(normalizeDesktopHero(undefined),{enabled:true,autoPlay:true,intervalMs:5000,banners:[]});
});
test("banners keep their colours, link and buttons; unsafe values are dropped",()=>{
 const hero=normalizeDesktopHero({enabled:false,autoPlay:false,intervalMs:60000,banners:[
  {id,imageId,title:" Kış ",imageWidth:2880,imageHeight:1200,gradient:{from:"#aabbcc",to:"#112233",floor:"#445566"},showButtons:true,linkType:"category",category:"Elektronik"},
  {id:"c".repeat(32),imageId,gradient:{from:"url(x)"},linkType:"url",externalUrl:"javascript:alert(1)"},
  {id,imageId:"../x"},
 ]});
 assert.equal(hero.enabled,false);assert.equal(hero.autoPlay,false);assert.equal(hero.intervalMs,15000);
 assert.equal(hero.banners.length,2);
 assert.equal(hero.banners[0].title,"Kış");assert.equal(hero.banners[0].category,"Elektronik");assert.equal(hero.banners[0].showButtons,true);
 assert.deepEqual(hero.banners[1].gradient,DEFAULT_HERO_GRADIENT);assert.equal(hero.banners[1].linkType,"none");assert.equal(hero.banners[1].showButtons,false);
});
test("the number of banners is limited",()=>{
 assert.equal(normalizeDesktopHero({banners:Array.from({length:20},()=>({imageId}))}).banners.length,DESKTOP_HERO_MAX_BANNERS);
});
