import {test} from "node:test";
import assert from "node:assert/strict";
import {isExactSliderBannerSize,sliderBannerSizeError} from "./b2b-slider-banner";
test("only exact 1600x400 slider dimensions are accepted",()=>{
 assert.equal(isExactSliderBannerSize({width:1600,height:400}),true);
 for(const [width,height] of [[800,200],[3200,800],[1920,480],[1600,401],[1599,400],[400,1600],[1080,1080],[0,0]]) {
   assert.equal(isExactSliderBannerSize({width,height}),false);
   assert.match(sliderBannerSizeError({width,height}),new RegExp(width+" × "+height));
 }
 assert.equal(isExactSliderBannerSize(null),false);
 assert.equal(isExactSliderBannerSize(undefined),false);
});
