import test from "node:test";
import assert from "node:assert/strict";
import {staticMarketingTemplate} from "./b2b-automation-rules";
test("allows only static approved marketing templates",()=>{
  const base={status:"APPROVED",category:"MARKETING",components:[{type:"BODY",text:"Yeni ürünlerimiz stokta."}]};
  assert.equal(staticMarketingTemplate(base),true);
  assert.equal(staticMarketingTemplate({...base,status:"PENDING"}),false);
  assert.equal(staticMarketingTemplate({...base,category:"UTILITY"}),false);
  assert.equal(staticMarketingTemplate({...base,components:[{type:"BODY",text:"Merhaba {{1}}"}]}),false);
  assert.equal(staticMarketingTemplate({...base,components:[{type:"HEADER",format:"IMAGE"},...base.components]}),false);
  assert.equal(staticMarketingTemplate({...base,components:[...base.components,{type:"BUTTONS",buttons:[{type:"URL",url:"https://example.com/{{1}}"}]}]}),false);
});
