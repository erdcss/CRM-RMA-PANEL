import { isSupplierDemoPath, resetSupplierDemo, supplierDemo } from "./supplier-demo";

function check(ok: unknown, label: string) { if (!ok) throw new Error("Supplier demo test failed: " + label); }
const get = (p: string) => supplierDemo("/api/marketplace/" + p) as any;
const send = (p: string, body: unknown, method = "POST") => supplierDemo("/api/marketplace/" + p, method, JSON.stringify(body)) as any;
const fails = (run: () => unknown) => { try { run(); return false; } catch { return true; } };

check(get("seller/products").length === 5 && get("seller/orders").length === 6, "sample data");
check(get("seller/orders").every((o: any) => o.order_number.startsWith("DEMO-")), "orders are marked as demo");
send("seller/products/2/quick", { price: 70, stock: 120 }, "PATCH");
check(get("seller/products").find((p: any) => p.id === 2).stock === 120, "stock edit is kept in memory");
send("seller/products", { sku: "X", stock: 5, product: { name: "Yeni", price: 10 } });
check(get("seller/products")[0].latest.status === "pending", "new product waits for approval");
send("seller/products/1/revisions", { sku: "DEMO-101", product: { name: "Yeni ad" } });
check(get("seller/products").find((p: any) => p.id === 1).live.name.startsWith("Çelik"), "live version stays until approval");
send("conversations/7/messages", { text: "Yarın çıkar." });
check(get("conversations")[0].latest_message === "Yarın çıkar.", "reply appears");
send("conversations/7/close", {});
check(get("conversations").length === 1, "closed conversation disappears");
send("seller/settings", { holidayMode: true }, "PATCH");
check(get("me").is_holiday, "holiday mode");
get("me").company_name = "bozuk"; check(get("me").company_name === "Demo Tedarikçi", "callers cannot change the state");
check(fails(() => supplierDemo("/api/business/ai-products/analyze", "POST", "{}")), "photos never go to AI");
check(fails(() => get("seller/secret")), "unknown routes are refused");
check(!isSupplierDemoPath("/api/admin/orders"), "administrator sample data is separate");
resetSupplierDemo(); check(get("seller/products").length === 5, "reset");
console.log("Supplier demo tests passed");
