import {test} from "node:test";
import assert from "node:assert/strict";
import {renderDailyOperationsPdf,dailyReportRows,dailyReportTotals,type DailyEntry,type DailyReport} from "../shared/dukkan-daily-operations-pdf";
import {registerServerFonts} from "./dukkan-mail";
const at="2026-12-25T09:00:00Z";
const report=(entries:DailyEntry[]):DailyReport=>({storeName:"ÇALIŞKAN GROUP",generatedAt:at,company:{name:"Çalışkan",address:"",phone:"",email:""},entries});
const e=(kind:string,amount:string):DailyEntry=>({id:kind,kind,at,title:"Örnek Cari",detail:"",amount});
test("column totals net off returns and leave out every other kind",()=>{
 const rows=[e("cari","-65190"),e("payment","5"),e("cheque","900"),e("collection","30"),e("bank","70"),e("purchase","50"),e("order","1"),e("sale_return","100.05"),e("sale","1000.10")];
 assert.deepEqual(dailyReportRows(rows).map(r=>r.kind),["sale","sale_return","purchase","collection","payment"]);
 assert.deepEqual(dailyReportTotals(rows),[90005,5000,3000,500]);
});
test("a normal day stays on one page; an oversized invoice continues",async()=>{
 assert.equal((await renderDailyOperationsPdf(report([]),registerServerFonts)).getNumberOfPages(),1);
 assert.equal((await renderDailyOperationsPdf(report(Array.from({length:40},(_,i)=>e(i%2?"collection":"payment","100"))),registerServerFonts)).getNumberOfPages(),1);
 const lines=Array.from({length:160},(_,i)=>({name:"Uzun ürün adı ".repeat(6)+i,unit:"adet",quantity:"2",unit_price:"100",tax_rate:"20",line_total:"240"}));
 const pages=(await renderDailyOperationsPdf(report([{...e("sale","28800"),invoice:{lines}},e("payment","1")]),registerServerFonts)).getNumberOfPages();
 assert.ok(pages>1&&pages<12);
});
