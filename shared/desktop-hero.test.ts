import {test} from "node:test";
import assert from "node:assert/strict";
import {DEFAULT_HERO_GRADIENT,desktopHeroSizeError,heroGradientFromPixels,isDesktopHeroSize,normalizeHeroGradient,relativeLuminance,removePlainBackground,transparentShare} from "./desktop-hero";

const canvas=(width:number,height:number,paint:(x:number,y:number)=>number[])=>{
 const data=new Uint8ClampedArray(width*height*4);
 for(let y=0;y<height;y++)for(let x=0;x<width;x++)data.set(paint(x,y),(y*width+x)*4);
 return {data,width,height};
};
const alpha=(p:{data:Uint8ClampedArray;width:number},x:number,y:number)=>p.data[(y*p.width+x)*4+3];
const rgb=(hex:string)=>[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)) as [number,number,number];

test("hero artwork must be 12:5 and wide enough to stay sharp",()=>{
 for(const [width,height] of [[2880,1200],[1920,800],[3840,1600]])assert.equal(isDesktopHeroSize({width,height}),true);
 for(const [width,height] of [[1600,400],[1440,600],[2880,1210],[1200,900],[0,0]])assert.equal(isDesktopHeroSize({width,height}),false);
 assert.equal(isDesktopHeroSize(null),false);
 assert.match(desktopHeroSizeError({width:1600,height:400}),/2880 × 1200.*1600 × 400/);
});
test("a plain background is cleared but the same colour inside the product stays",()=>{
 // White page, blue square, white label in the middle of the square.
 const image=canvas(60,40,(x,y)=>x>25&&x<35&&y>15&&y<25?[255,255,255,255]:x>15&&x<45&&y>8&&y<32?[20,60,200,255]:[254,254,254,255]);
 assert.equal(removePlainBackground(image),true);
 assert.equal(alpha(image,2,2),0);
 assert.equal(alpha(image,20,12),255);
 assert.equal(alpha(image,30,20),255);
 assert.ok(transparentShare(image)>0.6);
});
test("a photo background is left untouched",()=>{
 const image=canvas(60,40,(x,y)=>[x*4,y*6,(x*y)%255,255]);
 assert.equal(removePlainBackground(image),false);
 assert.equal(transparentShare(image),0);
});
test("the gradient follows the artwork colour and keeps black text readable",()=>{
 for(const [color,dominant] of [[[220,30,40],0],[[20,60,200],2],[[20,160,60],1]] as const){
  const g=heroGradientFromPixels(canvas(50,50,(x)=>x<25?[...color,255]:[0,0,0,0]));
  for(const hex of [g.from,g.to,g.floor]){
   const value=rgb(hex);
   assert.equal(value.indexOf(Math.max(...value)),dominant);
   assert.ok((relativeLuminance(value)+0.05)/0.053>7);
  }
  assert.ok(relativeLuminance(rgb(g.from))>relativeLuminance(rgb(g.to)));
 }
});
test("colourless artwork and invalid stored colours fall back to brand yellow",()=>{
 assert.deepEqual(heroGradientFromPixels(canvas(30,30,()=>[40,40,42,255])),DEFAULT_HERO_GRADIENT);
 assert.deepEqual(normalizeHeroGradient({from:"red;background:url(x)",to:"#000000",floor:"#111111"}),DEFAULT_HERO_GRADIENT);
 assert.deepEqual(normalizeHeroGradient({from:"#AABBCC",to:"#112233",floor:"#445566"}),{from:"#aabbcc",to:"#112233",floor:"#445566"});
});
