import test from "node:test";
import assert from "node:assert/strict";
import {isDailyReportDate,dukkanDailyCariSql} from "./dukkan-daily-reports";
test("daily report accepts real dates only",()=>{
 for(const d of ["2026-12-09","2024-02-29"])assert.equal(isDailyReportDate(d),true);
 for(const d of ["2026-02-29","2026-13-01","2026-12-32","09.12.2026","0000-01-01","2026-12-00"])assert.equal(isDailyReportDate(d),false);
});
test("daily report uses store scope, Istanbul day bounds and uncapped totals",()=>{
 assert.match(dukkanDailyCariSql,/e\.store_id=\$1 AND e\.created_at>=b\.start_at AND e\.created_at<b\.end_at/);
 assert.match(dukkanDailyCariSql,/SUM\(debit-credit\)/);
 assert.match(dukkanDailyCariSql,/FROM movements\s*\), paged AS/);
 assert.match(dukkanDailyCariSql,/LIMIT \$3 OFFSET \$4/);
 assert.ok(dukkanDailyCariSql.includes("Europe/Istanbul"));
});
