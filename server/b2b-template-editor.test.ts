import test from "node:test";
import assert from "node:assert/strict";
import {buildTemplateComponents as build,readTemplateForm as read,templateVariables as vars} from "./b2b-template-editor";
import {describeCampaignTemplate} from "./b2b-campaign-template";
import {TEMPLATE_PRESETS} from "../shared/whatsapp-template-presets";
const form={header:"Yeni",body:"Merhaba {{1}},\n\nÜrün: {{2}} geldi.",footer:"Çalışkan",buttonText:"İncele",buttonUrl:"https://b2b.ecalisgan.com",examples:["Firma","Çaydanlık"]};
test("form survives a round trip through Meta components",()=>{
  const {components}=build(form);
  assert.deepEqual(read({status:"APPROVED",category:"MARKETING",components}).form,form);
});
test("invalid content is rejected with a reason",()=>{
  for(const bad of [{body:""},{body:"x".repeat(1025)},{body:"{{1}} selam {{2}} x"},{body:"selam {{1}} ve {{2}}"},{body:"a {{1}} {{2}} b"},{body:"a {{2}} b {{3}} c"},{body:"a {{ad}} b"},{body:"a {{1} b"},{body:"a {{1}} b {{2}} c\n\n\nd"},{examples:["Firma"]},{examples:["Firma"," "]},{header:"x".repeat(61)},{header:"{{1}}"},{footer:"a\nb"},{buttonUrl:""},{buttonUrl:"http://a.com"},{buttonUrl:"javascript:alert(1)"},{buttonUrl:"https://a.com/{{1}}"},{buttonText:"x".repeat(26)}])
    assert.ok(build({...form,...bad}).error,JSON.stringify(bad));
  assert.ok(build(null).error);
});
test("variables must be sequential; repeats count once",()=>{
  assert.deepEqual(vars("a {{1}} b {{1}} c {{2}} d"),[1,2]);assert.deepEqual(vars("düz"),[]);assert.equal(vars("{{2}}"),null);
});
test("templates the form cannot represent stay read only",()=>{
  const body={type:"BODY",text:"Metin"};
  const make=(components:any[],extra={})=>({status:"APPROVED",category:"MARKETING",components,...extra});
  for(const t of [make([body],{status:"PENDING"}),make([body],{category:"AUTHENTICATION"}),make([{type:"HEADER",format:"IMAGE"},body]),make([body,{type:"BUTTONS",buttons:[{type:"QUICK_REPLY",text:"DUR"}]}]),make([{type:"BODY",text:"a {{ad}} b"}]),make([]),null]){
    const r=read(t);assert.equal(r.form,null);assert.ok(r.reason);
  }
});
test("ready-made texts are valid and usable in campaigns",()=>{
  for(const p of TEMPLATE_PRESETS){
    const r=build(p.form);assert.equal(r.error,undefined);
    assert.equal(describeCampaignTemplate({status:"APPROVED",category:p.category,components:r.components}).shape?.count,p.form.examples.length);
  }
});
