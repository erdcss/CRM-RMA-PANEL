import {test} from "node:test";
import assert from "node:assert/strict";
import {renderDailyOperationsPdf,summarizeDailyOperations,type DailyEntry,type DailyReport} from "../shared/dukkan-daily-operations-pdf";
import {registerServerFonts} from "./dukkan-mail";
const at="2026-12-25T09:00:00Z";
const report=(entries:DailyEntry[]):DailyReport=>({storeName:"ÇALIŞKAN GROUP",generatedAt:at,company:{name:"Çalışkan",address:"",phone:"",email:""},entries});
test("daily totals net off returns and split cash",()=>{
 const e=(kind:string,amount:string,method?:string):DailyEntry=>({id:kind,kind,at,title:"A",detail:"",amount,payment:method?{method}:undefined});
 assert.deepEqual(summarizeDailyOperations([e("sale","1000.10"),e("sale_return","100.05"),e("purchase","50"),e("collection","30","cash"),e("collection","70","bank"),e("payment","5","cash")]),{sales:90005,purchases:5000,collections:10000,payments:500,cashIn:3000,cashOut:500});
});
test("empty day is one page, a long invoice continues on further pages",async()=>{
 assert.equal((await renderDailyOperationsPdf(report([]),registerServerFonts)).getNumberOfPages(),1);
 const lines=Array.from({length:120},(_,i)=>({name:"Uzun ürün adı ".repeat(6)+i,sku:"STK"+i,unit:"adet",quantity:"2",unit_price:"100",tax_rate:"20",line_total:"240"}));
 const pdf=await renderDailyOperationsPdf(report([{id:"invoice:1",kind:"sale",at,title:"Örnek",detail:"S-1",amount:"28800",invoice:{subtotal:"24000",tax_total:"4800",lines}}]),registerServerFonts);
 assert.ok(pdf.getNumberOfPages()>2);
});
