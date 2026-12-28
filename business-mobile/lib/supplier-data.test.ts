import { dailySales, parseDecimal, productState, stockState, supplierTasks, withinDays, type SupplierProduct } from "./supplier-data";

const same=(a:unknown,b:unknown)=>{if(JSON.stringify(a)!==JSON.stringify(b))throw new Error("got "+JSON.stringify(a)+" expected "+JSON.stringify(b));};
const assert={equal:same,deepEqual:same,ok:(v:boolean)=>same(v,true)};

const base = (x: Partial<SupplierProduct>): SupplierProduct => ({ id: 1, sku: "A", stock: 100, live: { unitsPerBox: 12 }, latest: { status: "approved" }, ...x });
assert.equal(stockState(base({ stock: 0 })), "out");
assert.equal(stockState(base({ stock: 11 })), "low");
assert.equal(stockState(base({ stock: 12 })), "ok");
assert.equal(productState(base({ latest: { status: "rejected" } })), "rejected");
assert.equal(productState(base({ live: null, latest: { status: "pending" } })), "pending");
assert.equal(productState(base({})), "live");

const now = new Date(2026, 11, 28, 14, 0).getTime();
const days = dailySales([
  { created_at: new Date(2026, 11, 28, 9).toISOString(), subtotal: "100.50" },
  { created_at: new Date(2026, 11, 28, 10).toISOString(), subtotal: 50 },
  { created_at: new Date(2026, 11, 15, 10).toISOString(), subtotal: 7 },
  { created_at: new Date(2026, 11, 1).toISOString(), subtotal: 999 },
  { created_at: "bozuk", subtotal: 5 },
], 14, now);
assert.equal(days.length, 14);
assert.equal(days[13].total, 150.5);
assert.equal(days[0].total, 7);
assert.equal(withinDays(new Date(2026, 11, 22, 1).toISOString(), 7, now), true);
assert.equal(withinDays(new Date(2026, 11, 21, 23).toISOString(), 7, now), false);

const tasks = supplierTasks({
  profile: { id: 1, company_name: "x", is_admin_paused: false, is_holiday: false },
  products: [base({ stock: 0 }), base({ stock: 3 }), base({ latest: { status: "rejected" } })],
  stats: { productCount: 3, followers: 0, conversations: 0, storeVersions: [], reels: [] },
});
assert.deepEqual(tasks.map(t => t.key), ["rejected", "out", "low", "store"]);
assert.deepEqual(supplierTasks({ profile: null, products: null, stats: null }), []);
assert.equal(parseDecimal("1.250,50"), 1250.5);
assert.equal(parseDecimal("1250.50"), 1250.5);
assert.ok(Number.isNaN(parseDecimal(" ")));
console.log("Supplier data tests passed");
