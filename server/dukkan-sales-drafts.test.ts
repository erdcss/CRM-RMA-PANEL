import test from "node:test";
import assert from "node:assert/strict";
import {draftTotals,draftSchema} from "./dukkan-sales-drafts";
test("draft accepts unresolved stock cards and computes totals without posting",()=>{
 const data=draftSchema.parse({partyId:null,partyHint:"Kaynak müşteri",date:null,lines:[{productId:null,sourceLabel:"Kaynak ürün",quantity:8,unitPrice:450,taxRate:0},{productId:1,quantity:2,unitPrice:100,taxRate:20}]});
 assert.deepEqual(draftTotals(data.lines),{subtotal:3800,taxTotal:40,grandTotal:3840});
 assert.equal(data.lines[0].productId,null);
});
