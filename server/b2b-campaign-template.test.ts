import test from "node:test";
import assert from "node:assert/strict";
import {describeCampaignTemplate as describe,buildCampaignComponents as build,validCampaignValues as valid} from "./b2b-campaign-template";
const make=(components:any[],extra={})=>({status:"APPROVED",category:"MARKETING",components,...extra});
const body={type:"BODY",text:"Firma: {{1}} Telefon: {{2}}"};

test("approved utility and marketing templates are both selectable",()=>{
  assert.equal(describe(make([body])).shape?.count,2);
  assert.equal(describe(make([body],{category:"UTILITY"})).shape?.count,2);
  assert.equal(describe(make([{type:"HEADER",format:"TEXT",text:"Hello World"},{type:"BODY",text:"Welcome"},{type:"FOOTER",text:"Sample"}],{category:"UTILITY"})).shape?.count,0);
});
test("unapproved, authentication and unsupported templates give a reason",()=>{
  for(const t of [make([body],{status:"PENDING"}),make([body],{category:"AUTHENTICATION"}),make([{type:"HEADER",format:"VIDEO"},body]),make([body,{type:"CAROUSEL"}]),make([body,{type:"BUTTONS",buttons:[{type:"FLOW"}]}]),make([{type:"BODY",text:"{{2}}"}]),make([]),null]){
    const r=describe(t);assert.equal(r.shape,null);assert.ok(r.reason);
  }
});
test("header, body and button values go to their own components",()=>{
  const {shape}=describe(make([{type:"HEADER",format:"TEXT",text:"Merhaba {{1}}"},body,{type:"BUTTONS",buttons:[{type:"QUICK_REPLY",text:"DUR"},{type:"URL",url:"https://example.com/{{1}}"},{type:"COPY_CODE"}]}]));
  assert.deepEqual(build(shape!,["a","b","h","u","KOD"]),[
    {type:"header",parameters:[{type:"text",text:"h"}]},
    {type:"body",parameters:[{type:"text",text:"a"},{type:"text",text:"b"}]},
    {type:"button",sub_type:"url",index:"1",parameters:[{type:"text",text:"u"}]},
    {type:"button",sub_type:"copy_code",index:"2",parameters:[{type:"coupon_code",coupon_code:"KOD"}]}]);
});
test("named parameters keep their names and repeated names share one slot",()=>{
  const {shape}=describe(make([{type:"BODY",text:"{{firma}} {{urun}} {{firma}}"}],{parameter_format:"NAMED"}));
  assert.equal(shape!.body,"{{1}} {{2}} {{1}}");
  assert.deepEqual(build(shape!,["A","B"]),[{type:"body",parameters:[{type:"text",parameter_name:"firma",text:"A"},{type:"text",parameter_name:"urun",text:"B"}]}]);
});
test("image header and static templates keep the previous payload",()=>{
  const {shape}=describe(make([{type:"HEADER",format:"IMAGE"},{type:"BODY",text:"Yeni"}]));
  assert.deepEqual(build(shape!,[],{type:"image"}),[{type:"header",parameters:[{type:"image"}]}]);
  assert.deepEqual(build(describe(make([{type:"BODY",text:"Yeni"}])).shape!,[]),[]);
});
test("values must fill every slot on one line within its limit",()=>{
  const shape=describe(make([body])).shape!;
  assert.equal(valid(shape,["a","b"]),true);
  for(const v of [["a"],["a"," "],["a","b\nc"],["a","x".repeat(701)],"ab"])assert.equal(valid(shape,v),false);
});
