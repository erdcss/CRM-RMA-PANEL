import "dotenv/config";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import express from "express";
import { pool } from "../server/db";
import { registerDukkanRoutes } from "../server/dukkan";

if (!pool || !String(process.env.DATABASE_URL||"").includes("localhost")) {
  throw new Error("Integration test only runs against a local, disposable PostgreSQL instance");
}

// Disposable integration DB must expose the same B2B catalog dependency
// that production already has. Never create this fixture outside localhost.
await pool.query(`CREATE TABLE IF NOT EXISTS b2b_products (
  id TEXT PRIMARY KEY DEFAULT md5(random()::text || clock_timestamp()::text),
  sku TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  barcode TEXT,
  brand TEXT,category TEXT,description TEXT,
  price NUMERIC(18,2) NOT NULL DEFAULT 0,
  stock INTEGER NOT NULL DEFAULT 0,
  min_order_qty INTEGER NOT NULL DEFAULT 1,
  units_per_box INTEGER NOT NULL DEFAULT 1,
  is_active BOOLEAN NOT NULL DEFAULT FALSE,
  image_data TEXT,
  images JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
)`);

// The stock evidence query reads B2B orders, even when no orders exist.
await pool.query(`CREATE TABLE IF NOT EXISTS b2b_orders (
  id TEXT PRIMARY KEY, order_number TEXT, created_at TIMESTAMPTZ DEFAULT NOW(),
  status TEXT, payment_method TEXT, payment_status TEXT,
  billing_details JSONB, shipping_details JSONB, shipping_method TEXT, items JSONB DEFAULT '[]'::jsonb,
  total_amount NUMERIC(14,2), customer_email TEXT
)`);

const users=await pool.query(
  "INSERT INTO users(username,password,role,app_access,is_active) VALUES($1,$2,'admin','business',1),($3,$2,'admin','business',1) RETURNING id",
  ["dukkan-integration-admin","integration-not-for-login","dukkan-integration-outsider"]
);
let activeUser=Number(users.rows[0].id);
const outsider=Number(users.rows[1].id);
const app=express();
app.use(express.json());
registerDukkanRoutes(app,()=>activeUser);
const server=app.listen(0,"127.0.0.1");
await new Promise<void>(resolve=>server.once("listening",resolve));
const address=server.address();
if(!address||typeof address==="string")throw new Error("Listening failed");
const url="http://127.0.0.1:"+address.port;
async function call(method:string,path:string,body?:unknown,expected=200){
  const response=await fetch(url+path,{method,headers:{"content-type":"application/json"},body:body?JSON.stringify(body):undefined});
  const data=await response.json();
  assert.equal(response.status,expected,method+" "+path+" "+JSON.stringify(data));
  return data;
}
try {
  const store=await call("POST","/api/dukkan/stores",{name:"Entegrasyon Mağazası"},201);
  const base="/api/dukkan/stores/"+store.id;
  const buyer=await call("POST",base+"/parties",{name:"Test Müşteri",type:"customer"},201);
  const supplier=await call("POST",base+"/parties",{name:"Test Tedarikçi",type:"supplier"},201);
  const product=await call("POST",base+"/products",{name:"Test Ürünü",sku:"TEST-001",purchasePrice:50,salePrice:100},201);
  const purchase={partyId:supplier.id,kind:"purchase",number:"A-001",requestKey:randomUUID(),lines:[{productId:product.id,quantity:2,unitPrice:50,taxRate:20}]};
  const purchased=await call("POST",base+"/invoices",purchase,201);
  assert.match(purchased.invoice_no,/^[0-9]{14}$/,"Invoice number must be generated from 14 digits");
  assert.notEqual(purchased.invoice_no,"A-001","Caller-supplied number must never override generated number");
  const edited=await call("PATCH",base+"/products/"+product.id,{name:"Test Ürünü Düzenlendi",sku:"TEST-001",unit:"adet",purchasePrice:55,salePrice:105});
  assert.equal(edited.name,"Test Ürünü Düzenlendi");
  const productsAfterPurchase=await call("GET",base+"/data/products");
  assert.equal(Number(productsAfterPurchase[0].stock),2);

  const invalidSale={partyId:buyer.id,kind:"sale",number:"S-INVALID",requestKey:randomUUID(),lines:[{productId:product.id,quantity:3,unitPrice:100,taxRate:20}]};
  await call("POST",base+"/invoices",{...invalidSale,partyId:supplier.id,kind:"purchase_return",requestKey:randomUUID()},409);
  const invoiceListAfterFailure=await call("GET",base+"/data/invoices");
  assert.equal(invoiceListAfterFailure.length,1,"Failed stock check must rollback the whole invoice");
  assert.equal(Number((await call("GET",base+"/data/products"))[0].stock),2);

  const sale={...invalidSale,number:"S-001",requestKey:randomUUID(),lines:[{productId:product.id,quantity:1,unitPrice:100,taxRate:20}]};
  const first=await call("POST",base+"/invoices",sale,201);
  assert.match(first.invoice_no,/^[0-9]{14}$/);
  assert.notEqual(first.invoice_no,purchased.invoice_no,"Invoice numbers must be globally unique");
  const exportable=await call("GET",base+"/invoices/"+first.id+"/pdf-data");
  assert.equal(exportable.invoice.invoice_no,first.invoice_no,"Sales PDF must contain the posted invoice number");
  assert.equal(exportable.invoice.party_name,"Test Müşteri");
  assert.equal(exportable.lines.length,1,"Sales PDF must contain all posted product lines");
  assert.equal(exportable.officialInvoice,false,"Dahili PDF must never masquerade as an official GİB invoice");
  assert.match(exportable.disclaimer,/GİB/,"Sales PDF must carry a fiscal disclaimer");
  const purchasePdf=await call("GET",base+"/invoices/"+purchased.id+"/pdf-data");
  assert.equal(purchasePdf.invoice.kind,"purchase");
  assert.equal(purchasePdf.officialInvoice,false);
  assert.match(purchasePdf.disclaimer,/GİB/);

  const repeat=await call("POST",base+"/invoices",sale,201);
  assert.equal(first.id,repeat.id,"Request UUID must be idempotent");
  assert.equal(Number((await call("GET",base+"/data/products"))[0].stock),1);

  const customerBefore=(await call("GET",base+"/data/parties")).find((x:any)=>x.id===buyer.id);
  assert.equal(Number(customerBefore.balance),120,"Customer must owe tax-inclusive sale amount");
  const saleReturn={partyId:buyer.id,kind:"sale_return",number:"SI-001",requestKey:randomUUID(),lines:[{productId:product.id,quantity:1,unitPrice:100,taxRate:20}]};
  await call("POST",base+"/invoices",saleReturn,201);
  assert.equal(Number((await call("GET",base+"/data/products"))[0].stock),2);
  const customerAfter=(await call("GET",base+"/data/parties")).find((x:any)=>x.id===buyer.id);
  assert.equal(Number(customerAfter.balance),0);

  const bank=await call("POST",base+"/banks",{name:"Test Bankası"},201);
  await call("POST",base+"/payments",{partyId:buyer.id,direction:"collection",method:"bank",bankId:bank.id,amount:30},201);
  const bankAfter=(await call("GET",base+"/data/banks"))[0];
  assert.equal(Number(bankAfter.balance),30);
  const partyAfterPayment=(await call("GET",base+"/data/parties")).find((x:any)=>x.id===buyer.id);
  assert.equal(Number(partyAfterPayment.balance),-30);

  const instrument=await call("POST",base+"/instruments",{partyId:buyer.id,kind:"cheque",direction:"received",number:"CEK-001",amount:80,dueDate:"2026-12-15"},201);
  await call("PATCH",base+"/instruments/"+instrument.id,{status:"settled"});
  assert.equal((await call("GET",base+"/data/payments")).length,1,"Cheque settlement must not create a second payment");

  const history=await call("GET",base+"/parties/"+buyer.id+
    "/statement?mode=detailed&sort=latest");
  assert.equal(history.sort,"latest");
  assert.equal(history.party.name,"Test Müşteri");
  assert.equal(history.entries.length,3,"Sale, return and payment must be visible on the cari card");
  assert.equal(Number(history.entries[0].running_balance),-30);
  assert.ok(history.entries.some((entry:any)=>entry.invoice_lines?.length===1),
    "Invoice product lines must be available on the native cari detail");
  const chronological=await call("GET",base+"/parties/"+buyer.id+"/statement");
  assert.equal(chronological.sort,"chronological","Existing web statement order must not change");
  assert.equal(Number(chronological.entries[chronological.entries.length-1].running_balance),-30);

  // Existing posted sales documents can be edited/voided without leaving
  // phantom stock or double-posting cari entries; copies get their own number.
  assert.equal(exportable.invoice.revision,0);
  assert.equal(Number(exportable.lines[0].product_id),Number(product.id));
  assert.equal(exportable.lines[0].sku,"TEST-001");
  const editedSale=await call("PATCH",base+"/invoices/"+first.id,{
    partyId:buyer.id,kind:"sale",expectedRevision:0,
    lines:[{productId:product.id,quantity:2,unitPrice:100,taxRate:20}]
  });
  assert.equal(editedSale.invoice_no,first.invoice_no,"Editing must preserve invoice number");
  assert.equal(editedSale.revision,1);
  assert.equal(Number((await call("GET",base+"/data/products"))[0].stock),1);
  assert.equal(Number((await call("GET",base+"/data/parties")).find((p:any)=>p.id===buyer.id).balance),90);
  await call("PATCH",base+"/invoices/"+first.id,{
    partyId:buyer.id,kind:"sale",expectedRevision:0,
    lines:[{productId:product.id,quantity:1,unitPrice:100,taxRate:20}]
  },409);
  await call("PATCH",base+"/invoices/"+first.id,{
    partyId:buyer.id,kind:"sale",expectedRevision:1,
    lines:[{productId:99999999,quantity:100,unitPrice:100,taxRate:20}]
  },409);
  assert.equal(Number((await call("GET",base+"/data/products"))[0].stock),1,
    "Rejected edits must not change stock");
  const voided=await call("DELETE",base+"/invoices/"+first.id,{expectedRevision:1});
  assert.equal(voided.status,"voided");
  assert.equal(Number((await call("GET",base+"/data/products"))[0].stock),3,
    "Voiding returns sold inventory");
  assert.equal(Number((await call("GET",base+"/data/parties")).find((p:any)=>p.id===buyer.id).balance),-150,
    "Voiding reverses only the invoice, not a separate collection");
  await call("GET",base+"/invoices/"+first.id+"/pdf-data",undefined,404);
  const visibleInvoices=await call("GET",base+"/data/invoices");
  assert.ok(!visibleInvoices.some((v:any)=>v.id===first.id),"Voided documents must not appear as active");
  await call("DELETE",base+"/invoices/"+first.id,{expectedRevision:2},409);
  const copied=await call("POST",base+"/invoices",{
    partyId:buyer.id,kind:"sale",requestKey:randomUUID(),
    lines:[{productId:product.id,quantity:1,unitPrice:80,taxRate:20}]
  },201);
  assert.notEqual(copied.invoice_no,first.invoice_no);
  assert.equal(Number((await call("GET",base+"/data/products"))[0].stock),2);
  assert.equal(Number((await call("GET",base+"/report")).sales),-24,
    "Sales reports exclude voided documents and include copied ones");
  const audit=await pool.query(
    "SELECT action FROM dukkan_invoice_audit WHERE store_id=$1 AND invoice_id=$2 ORDER BY id",
    [store.id,first.id]
  );
  assert.deepEqual(audit.rows.map((x:any)=>x.action),["edit","delete"]);
  // A legacy source-statement invoice is not a posted stock invoice.
  // Editing or soft-voiding must rebalance the linked cari entry without
  // moving stock, and must record immutable before/after evidence.
  const archivedBatch=await pool.query(
    "INSERT INTO dukkan_cari_import_batches(store_id,party_id,source_sha256,source_filename,entry_count,imported_by) "+
    "VALUES($1,$2,$3,$4,1,$5) RETURNING id",
    [store.id,buyer.id,"verify-dukkan-archive-"+randomUUID(),"sample-archive.pdf",activeUser]
  );
  const archiveLedger=await pool.query(
    "INSERT INTO dukkan_cari_entries(store_id,party_id,debit,credit,description) "+
    "VALUES($1,$2,125,0,'Arşiv satış · 000793') RETURNING id",[store.id,buyer.id]
  );
  const archive=await pool.query(
    "INSERT INTO dukkan_cari_import_entries(store_id,party_id,batch_id,entry_id,document_date,kind,document_no,source_page,source_position) "+
    "VALUES($1,$2,$3,$4,'2026-10-22','sale','000793',1,0) RETURNING id",
    [store.id,buyer.id,archivedBatch.rows[0].id,archiveLedger.rows[0].id]
  );
  const archiveId=archive.rows[0].id;
  await pool.query(
    "INSERT INTO dukkan_cari_import_lines(import_entry_id,line_position,product_name,quantity,unit,unit_price,line_total) "+
    "VALUES($1,0,'Test Ürünü Düzenlendi',1,'adet',125,125)",[archiveId]
  );
  const archPdf=await call("GET",base+"/invoices/archived/"+archiveId+"/pdf-data");
  assert.equal(archPdf.invoice.revision,0);
  assert.equal(archPdf.invoice.invoice_no,"000793");
  assert.equal(archPdf.lines.length,1);
  assert.equal(archPdf.lines[0].sku,"TEST-001","Archived PDF should resolve the matching catalog product stock code");
  assert.equal(String(archPdf.lines[0].product_id),String(product.id));
  const stockBeforeArchive=Number((await call("GET",base+"/data/products"))[0].stock);
  const patchedArchive=await call("PATCH",base+"/invoices/archived/"+archiveId,{
    expectedRevision:0,date:"2026-10-23",amount:150,description:"Düzeltilmiş kaynak belge",
    lines:[{productName:"Test Ürünü Düzenlendi",quantity:1,unit:"adet",unitPrice:150,lineTotal:150}]
  });
  assert.equal(patchedArchive.revision,1);
  assert.equal(Number((await call("GET",base+"/data/products"))[0].stock),stockBeforeArchive);
  const changedArchive=await call("GET",base+"/invoices/archived/"+archiveId+"/pdf-data");
  assert.equal(Number(changedArchive.invoice.grand_total),150);
  assert.equal(String(changedArchive.invoice.issued_at).slice(0,10),"2026-10-23");
  assert.equal(Number(changedArchive.lines[0].line_total),150);
  assert.equal(changedArchive.lines[0].sku,"TEST-001","Archive edits must keep known stock codes");
  const alternate=await call("POST",base+"/products",{
    name:"Alternatif Stok Ürünü",sku:"ALT-002",purchasePrice:10,salePrice:50
  },201);
  const originalStock=Number((await call("GET",base+"/data/products")).find((p:any)=>p.id===product.id).stock);
  await call("PATCH",base+"/invoices/archived/"+archiveId+"/stock-codes",{
    expectedRevision:1,mappings:[{
      lineId:changedArchive.lines[0].id,productId:alternate.id
    }]
  });
  const matchedArchive=await call("GET",base+"/invoices/archived/"+archiveId+"/pdf-data");
  assert.equal(matchedArchive.invoice.revision,2);
  assert.equal(matchedArchive.lines[0].sku,"ALT-002","Explicit stock code mapping must print the chosen actual SKU");
  assert.equal(matchedArchive.lines[0].stock_code_match,"linked");
  assert.equal(Number((await call("GET",base+"/data/products")).find((p:any)=>p.id===product.id).stock),
    originalStock,"Mapping must not change inventory");
  await call("PATCH",base+"/invoices/archived/"+archiveId+"/stock-codes",{
    expectedRevision:2,mappings:[{lineId:matchedArchive.lines[0].id,productId:99999999}]
  },400);
  assert.equal((await call("GET",base+"/invoices/archived/"+archiveId+"/pdf-data")).lines[0].sku,"ALT-002");
  await call("PATCH",base+"/invoices/archived/"+archiveId,{
    expectedRevision:0,date:"2026-10-23",amount:200,description:"Geçersiz",lines:[]
  },409);
  const archivedDeleted=await call("DELETE",base+"/invoices/archived/"+archiveId,{expectedRevision:2});
  assert.equal(archivedDeleted.status,"voided");
  await call("GET",base+"/invoices/archived/"+archiveId+"/pdf-data",undefined,404);
  assert.ok(!(await call("GET",base+"/data/invoices")).some((x:any)=>String(x.id)==="archive-"+archiveId));
  const voidedEntry=await pool.query("SELECT debit,credit FROM dukkan_cari_entries WHERE id=$1",[archiveLedger.rows[0].id]);
  assert.equal(Number(voidedEntry.rows[0].debit)-Number(voidedEntry.rows[0].credit),0);
  assert.equal(Number((await call("GET",base+"/data/products")).find((p:any)=>p.id===product.id).stock),stockBeforeArchive);
  const auditRows=await pool.query("SELECT action FROM dukkan_archive_invoice_audit WHERE import_entry_id=$1 ORDER BY id",[archiveId]);
  assert.deepEqual(auditRows.rows.map((x:any)=>x.action),["edit","edit","delete"]);
  // Posted purchase edits reverse only their original stock/cari effect.
  const stockBeforePurchaseEdit=Number((await call("GET",base+"/data/products")).find((p:any)=>p.id===product.id).stock);
  const supplierBefore=Number((await call("GET",base+"/data/parties")).find((p:any)=>p.id===supplier.id).balance);
  const purchaseEdit={partyId:supplier.id,kind:"purchase",expectedRevision:0,lines:[{productId:product.id,quantity:3,unitPrice:60,taxRate:20}]};
  const purchaseRevised=await call("PATCH",base+"/invoices/"+purchased.id,purchaseEdit);
  assert.equal(purchaseRevised.invoice_no,purchased.invoice_no);
  assert.equal(purchaseRevised.revision,1);
  assert.equal(Number(purchaseRevised.grand_total),216);
  assert.equal(Number((await call("GET",base+"/data/products")).find((p:any)=>p.id===product.id).stock),stockBeforePurchaseEdit+1);
  assert.equal(Number((await call("GET",base+"/data/parties")).find((p:any)=>p.id===supplier.id).balance),supplierBefore-96);
  await call("PATCH",base+"/invoices/"+purchased.id,purchaseEdit,409);
  await call("PATCH",base+"/invoices/"+purchased.id,{...purchaseEdit,expectedRevision:1,kind:"sale"},400);
  const purchaseAudit=await pool.query("SELECT action FROM dukkan_invoice_audit WHERE store_id=$1 AND invoice_id=$2",[store.id,purchased.id]);
  assert.deepEqual(purchaseAudit.rows.map((x:any)=>x.action),["edit"]);
  const returnDoc=await call("POST",base+"/invoices",{partyId:supplier.id,kind:"purchase_return",requestKey:randomUUID(),lines:[{productId:product.id,quantity:1,unitPrice:60,taxRate:20}]},201);
  const beforeReturnEdit=Number((await call("GET",base+"/data/products")).find((p:any)=>p.id===product.id).stock);
  const beforeReturnBalance=Number((await call("GET",base+"/data/parties")).find((p:any)=>p.id===supplier.id).balance);
  await call("PATCH",base+"/invoices/"+returnDoc.id,{partyId:supplier.id,kind:"purchase_return",expectedRevision:0,lines:[{productId:product.id,quantity:2,unitPrice:60,taxRate:20}]});
  assert.equal(Number((await call("GET",base+"/data/products")).find((p:any)=>p.id===product.id).stock),beforeReturnEdit-1);
  assert.equal(Number((await call("GET",base+"/data/parties")).find((p:any)=>p.id===supplier.id).balance),beforeReturnBalance+72);
  await call("PATCH",base+"/invoices/"+returnDoc.id,{partyId:supplier.id,kind:"purchase_return",expectedRevision:1,lines:[{productId:product.id,quantity:1000,unitPrice:60,taxRate:20}]},409);
  assert.equal(Number((await call("GET",base+"/data/products")).find((p:any)=>p.id===product.id).stock),beforeReturnEdit-1);
  const archivePurchaseBatch=await pool.query("INSERT INTO dukkan_cari_import_batches(store_id,party_id,source_sha256,source_filename,entry_count,imported_by) VALUES($1,$2,$3,$4,1,$5) RETURNING id",[store.id,supplier.id,"verify-purchase-archive-"+randomUUID(),"purchase.pdf",activeUser]);
  const archivePurchaseLedger=await pool.query("INSERT INTO dukkan_cari_entries(store_id,party_id,debit,credit,description) VALUES($1,$2,0,80,'Arşiv alış') RETURNING id",[store.id,supplier.id]);
  const archivePurchase=await pool.query("INSERT INTO dukkan_cari_import_entries(store_id,party_id,batch_id,entry_id,document_date,kind,document_no,source_page,source_position) VALUES($1,$2,$3,$4,'2026-10-22','purchase','P-ARCHIVE',1,0) RETURNING id",[store.id,supplier.id,archivePurchaseBatch.rows[0].id,archivePurchaseLedger.rows[0].id]);
  const archivePurchaseId=archivePurchase.rows[0].id;
  const beforeArchivedPurchase=Number((await call("GET",base+"/data/products")).find((p:any)=>p.id===product.id).stock);
  await call("PATCH",base+"/invoices/archived/"+archivePurchaseId,{expectedRevision:0,date:"2026-10-23",amount:110,description:"Alış düzeltme",lines:[{productName:"Test Ürünü",quantity:1,unit:"adet",unitPrice:110,lineTotal:110,productId:Number(product.id)}]});
  const purchaseArchiveUpdated=await call("GET",base+"/invoices/archived/"+archivePurchaseId+"/pdf-data");
  assert.equal(purchaseArchiveUpdated.invoice.invoice_no,"P-ARCHIVE");
  assert.equal(Number(purchaseArchiveUpdated.invoice.grand_total),110);
  const updatedPurchaseLedger=await pool.query("SELECT debit,credit FROM dukkan_cari_entries WHERE id=$1",[archivePurchaseLedger.rows[0].id]);
  assert.equal(Number(updatedPurchaseLedger.rows[0].debit),0);
  assert.equal(Number(updatedPurchaseLedger.rows[0].credit),110);
  assert.equal(Number((await call("GET",base+"/data/products")).find((p:any)=>p.id===product.id).stock),beforeArchivedPurchase);
  // Linked B2B stock is an absolute snapshot, not a second invoice delta.
  const linkedStock=async()=>{
    const result=await pool.query("SELECT d.stock AS local_stock,b.stock AS b2b_stock FROM dukkan_products d JOIN b2b_products b ON b.id::text=d.b2b_product_id WHERE d.store_id=$1 AND d.id=$2",[store.id,product.id]);
    assert.equal(result.rowCount,1,"Invoice product must be linked");
    assert.equal(Number(result.rows[0].b2b_stock),Math.floor(Number(result.rows[0].local_stock)));
    return Number(result.rows[0].local_stock);
  };
  const beforeSync=await linkedStock();
  const syncPurchase=await call("POST",base+"/invoices",{partyId:supplier.id,kind:"purchase",requestKey:randomUUID(),lines:[{productId:product.id,quantity:2,unitPrice:60,taxRate:20}]},201);
  assert.equal(await linkedStock(),beforeSync+2);
  await call("POST",base+"/invoices",{partyId:buyer.id,kind:"sale",requestKey:randomUUID(),lines:[{productId:product.id,quantity:1,unitPrice:100,taxRate:20}]},201);
  assert.equal(await linkedStock(),beforeSync+1);
  await call("PATCH",base+"/invoices/"+syncPurchase.id,{partyId:supplier.id,kind:"purchase",expectedRevision:0,lines:[{productId:product.id,quantity:3,unitPrice:60,taxRate:20}]});
  assert.equal(await linkedStock(),beforeSync+2);
  const statement=await call("GET",base+"/stock-products/"+product.id+"/history?statement=1");
  assert.equal(statement.entries.length,statement.historyTotal);
  assert.ok(statement.entries.some((m:any)=>m.invoice_no===syncPurchase.invoice_no&&m.reason==="purchase"&&Number(m.delta)===3));
  assert.ok(statement.entries.some((m:any)=>m.invoice_no===syncPurchase.invoice_no&&m.party_name==="Test Tedarikçi"));
  assert.ok(statement.entries.some((m:any)=>m.reason==="sale"&&m.party_name==="Test Müşteri"));
  await pool.query("INSERT INTO b2b_orders(id,order_number,status,payment_method,payment_status,total_amount,billing_details,items) SELECT 'today-b2b','CLK-TODAY','paid','bank_transfer','bank_confirmed',321,'{\"companyName\":\"B2B Firma\"}'::jsonb,jsonb_build_array(jsonb_build_object('productId',b2b_product_id)) FROM dukkan_products WHERE id=$1",[product.id]);
  const today=await call("GET",base+"/report/today");
  assert.ok(today.entries.some((e:any)=>e.id==="b2b:today-b2b"&&e.kind==="b2b_sale"&&Number(e.amount)===321&&e.title==="B2B Firma"));
  await pool.query("DELETE FROM b2b_orders WHERE id='today-b2b'");
  assert.ok(today.entries.some((e:any)=>e.id==="invoice:"+syncPurchase.id&&e.kind==="purchase"));
  assert.ok(!today.entries.some((e:any)=>e.kind==="invoice_revision"),"Invoice revisions belong in audit history, not separate daily dashboard events");
  assert.ok(today.entries.every((e:any)=>new Date(e.at).toLocaleDateString("en-CA",{timeZone:"Europe/Istanbul"})===new Date().toLocaleDateString("en-CA",{timeZone:"Europe/Istanbul"})));
  // Cancelling purchases must reverse stock, supplier balance and B2B stock atomically.
  const deletionProduct=await call("POST",base+"/products",{name:"Silme Test Ürünü",sku:"DEL-003",purchasePrice:50,salePrice:100},201);
  const deletionStock=async()=>{
    const r=await pool.query("SELECT d.stock AS local_stock,b.stock AS b2b_stock FROM dukkan_products d JOIN b2b_products b ON b.id::text=d.b2b_product_id WHERE d.store_id=$1 AND d.id=$2",[store.id,deletionProduct.id]);
    assert.equal(r.rowCount,1);assert.equal(Number(r.rows[0].local_stock),Number(r.rows[0].b2b_stock));return Number(r.rows[0].local_stock);
  };
  const supplierBalance=async()=>Number((await call("GET",base+"/data/parties")).find((p:any)=>p.id===supplier.id).balance);
  const netPurchases=async()=>Number((await call("GET",base+"/report")).purchases);
  const initialBalance=await supplierBalance(),initialPurchases=await netPurchases();
  const deletionPurchase=await call("POST",base+"/invoices",{partyId:supplier.id,kind:"purchase",requestKey:randomUUID(),lines:[{productId:deletionProduct.id,quantity:5,unitPrice:50,taxRate:20}]},201);
  assert.equal(await deletionStock(),5);assert.equal(await supplierBalance(),initialBalance-300);assert.equal(await netPurchases(),initialPurchases+300);
  const blockingSale=await call("POST",base+"/invoices",{partyId:buyer.id,kind:"sale",requestKey:randomUUID(),lines:[{productId:deletionProduct.id,quantity:1,unitPrice:100,taxRate:20}]},201);
  await call("DELETE",base+"/invoices/"+deletionPurchase.id,{expectedRevision:0},409);
  assert.equal(await deletionStock(),4);assert.equal(await supplierBalance(),initialBalance-300);
  await call("DELETE",base+"/invoices/"+blockingSale.id,{expectedRevision:0});
  const deletionReturn=await call("POST",base+"/invoices",{partyId:supplier.id,kind:"purchase_return",requestKey:randomUUID(),lines:[{productId:deletionProduct.id,quantity:2,unitPrice:50,taxRate:20}]},201);
  assert.equal(await deletionStock(),3);assert.equal(await supplierBalance(),initialBalance-180);
  await call("DELETE",base+"/invoices/"+deletionReturn.id,{expectedRevision:0});
  assert.equal(await deletionStock(),5);assert.equal(await supplierBalance(),initialBalance-300);
  const deletedPurchase=await call("DELETE",base+"/invoices/"+deletionPurchase.id,{expectedRevision:0});
  assert.equal(deletedPurchase.status,"voided");assert.equal(await deletionStock(),0);
  assert.equal(await supplierBalance(),initialBalance);assert.equal(await netPurchases(),initialPurchases);
  await call("DELETE",base+"/invoices/"+deletionPurchase.id,{expectedRevision:1},409);
  await call("GET",base+"/invoices/"+deletionPurchase.id+"/pdf-data",undefined,404);
  const cancelledAudit=await pool.query("SELECT action FROM dukkan_invoice_audit WHERE store_id=$1 AND invoice_id=$2",[store.id,deletionPurchase.id]);
  assert.deepEqual(cancelledAudit.rows.map((row:any)=>row.action),["delete"]);
  // Archive evidence must be visible but cannot invent inventory.
  const archiveGaps=await call("GET",base+"/stock-products/"+product.id+"/document-gaps");
  assert.ok(archiveGaps.documents.some((d:any)=>d.document_no==="P-ARCHIVE"&&d.source==="archive"));
  const fixBase=base+"/stock-products/"+deletionProduct.id;
  const repairInvoice=await call("POST",base+"/invoices",{partyId:supplier.id,kind:"purchase",requestKey:randomUUID(),lines:[{productId:deletionProduct.id,quantity:3,unitPrice:50,taxRate:20}]},201);
  const balanceAfterRepairInvoice=await supplierBalance();
  // Simulate a legacy missing ledger record where inventory was already applied.
  await pool.query("DELETE FROM dukkan_stock_movements WHERE store_id=$1 AND invoice_id=$2",[store.id,repairInvoice.id]);
  let gaps=await call("GET",fixBase+"/document-gaps");
  assert.ok(gaps.documents.some((d:any)=>d.document_id===String(repairInvoice.id)&&d.source==="missing_movement"));
  await call("POST",fixBase+"/reconcile-invoice",{invoiceId:Number(repairInvoice.id),expectedRevision:0,applyStock:false});
  assert.equal(await deletionStock(),3);assert.equal(await supplierBalance(),balanceAfterRepairInvoice);
  await call("POST",fixBase+"/reconcile-invoice",{invoiceId:Number(repairInvoice.id),expectedRevision:0,applyStock:true},409);
  assert.equal(await deletionStock(),3);
  const missingInvoice=await call("POST",base+"/invoices",{partyId:supplier.id,kind:"purchase",requestKey:randomUUID(),lines:[{productId:deletionProduct.id,quantity:2,unitPrice:50,taxRate:20}]},201);
  const beforeRepairBalance=await supplierBalance();
  // Simulate an old document with neither movement nor stock effect.
  await pool.query("DELETE FROM dukkan_stock_movements WHERE store_id=$1 AND invoice_id=$2",[store.id,missingInvoice.id]);
  await pool.query("UPDATE dukkan_products SET stock=stock-2 WHERE store_id=$1 AND id=$2",[store.id,deletionProduct.id]);
  assert.equal(await deletionStock(),3);
  await call("POST",fixBase+"/reconcile-invoice",{invoiceId:Number(missingInvoice.id),expectedRevision:0,applyStock:true});
  assert.equal(await deletionStock(),5);assert.equal(await supplierBalance(),beforeRepairBalance);
  gaps=await call("GET",fixBase+"/document-gaps");
  assert.ok(!gaps.documents.some((d:any)=>d.document_id===String(missingInvoice.id)&&d.source==="missing_movement"));
  const repairedHistory=await call("GET",fixBase+"/history?statement=1");
  assert.ok(repairedHistory.entries.some((d:any)=>d.invoice_no===missingInvoice.invoice_no&&Number(d.delta)===2));
  const beforeArchiveDelete=await linkedStock(),balanceBeforeArchiveDelete=await supplierBalance();
  await call("DELETE",base+"/invoices/archived/"+archivePurchaseId,{expectedRevision:1});
  assert.equal(await linkedStock(),beforeArchiveDelete);assert.equal(await supplierBalance(),balanceBeforeArchiveDelete+110);
  await call("GET",base+"/invoices/archived/"+archivePurchaseId+"/pdf-data",undefined,404);
  // A zero balance does not authorize removal of a historical account.
  const blank1=await call("POST",base+"/parties",{name:"Boş Cari A",type:"both"},201);
  const blank2=await call("POST",base+"/parties",{name:"Boş Cari B",type:"customer"},201);
  const blank3=await call("POST",base+"/parties",{name:"Boş Cari C",type:"supplier"},201);
  await call("POST",base+"/parties/bulk-delete",{partyIds:[blank1.id,buyer.id],confirmation:"SİL"},409);
  await call("GET",base+"/parties/"+blank1.id);
  await call("POST",base+"/parties/bulk-delete",{partyIds:[blank1.id,blank2.id],confirmation:"wrong"},400);
  const deletedCards=await call("POST",base+"/parties/bulk-delete",{partyIds:[blank1.id,blank2.id],confirmation:"SİL"});
  assert.equal(deletedCards.partyCount,2);
  assert.deepEqual(new Set(deletedCards.deletedIds),new Set([String(blank1.id),String(blank2.id)]));
  await call("GET",base+"/parties/"+blank1.id,undefined,404);
  await call("GET",base+"/parties/"+blank2.id,undefined,404);
  await call("DELETE",base+"/parties/"+buyer.id,{confirmName:"Test Müşteri"},409);
  await call("DELETE",base+"/parties/"+blank3.id,{confirmName:"Yanlış"},400);
  await call("GET",base+"/parties/"+blank3.id);
  // Explicit selection must never create a new card or silently redirect the import.
  const target=await call("POST",base+"/parties",{name:"Seçili Aktarım Cari",type:"customer",sourceCariNo:"SELECT-100"},201);
  const other=await call("POST",base+"/parties",{name:"Diğer Aktarım Cari",type:"customer",sourceCariNo:"SELECT-200"},201);
  const statementImportPath=base+"/ai-documents/import-cari-statement";
  const selectedStatement={party:{name:"Eski Firma Adı",sourceCariNo:"SELECT-100",currency:"TL",sourceCompany:"Test",reportDate:"2026-12-01",periodStart:"2026-11-01",periodEnd:"2026-12-01"},entries:[{date:"2026-11-01",dueDate:null,kind:"opening",documentNo:"SELECT-OPEN",description:"Açılış",debit:125,credit:0,sourceBalance:125,sourcePage:1,lines:[]}],declaredClosingBalance:125,warnings:[],pageCount:1};
  const selectedPayload={filename:"selected.pdf",sha256:"c".repeat(64),statement:selectedStatement,confirmed:true,selectedParty:true};
  const beforeCards=(await call("GET",base+"/data/parties")).length;
  await call("POST",statementImportPath,selectedPayload,400);
  await call("POST",statementImportPath,{...selectedPayload,partyId:999999999},404);
  await call("POST",statementImportPath,{...selectedPayload,partyId:Number(other.id),confirmIdentityMismatch:true},409);
  await call("POST",statementImportPath,{...selectedPayload,partyId:Number(target.id)},409);
  const importedSelected=await call("POST",statementImportPath,{...selectedPayload,partyId:Number(target.id),confirmIdentityMismatch:true},201);
  assert.equal(importedSelected.created,false);
  assert.equal(String(importedSelected.partyId),String(target.id));
  const selectedCards=await call("GET",base+"/data/parties");
  assert.equal(selectedCards.length,beforeCards);
  assert.equal(Number(selectedCards.find((x:any)=>String(x.id)===String(target.id)).balance),125);
  assert.equal(Number(selectedCards.find((x:any)=>String(x.id)===String(other.id)).balance),0);
  assert.equal(selectedCards.find((x:any)=>String(x.id)===String(target.id)).name,"Seçili Aktarım Cari");
  await call("POST",statementImportPath,{...selectedPayload,partyId:Number(target.id),confirmIdentityMismatch:true,confirmExisting:true},409);
  const duplicateOnOther={...selectedPayload,statement:{...selectedStatement,party:{...selectedStatement.party,sourceCariNo:"SELECT-200",name:"Diğer Aktarım Cari"}},partyId:Number(other.id)};
  await call("POST",statementImportPath,duplicateOnOther,409);
  // A directly imported sales receipt must post the selected customer and stock exactly once.
  const aiProduct=await call("POST",base+"/products",{name:"AI Fiş Ürünü",sku:"AI-RECEIPT-001",purchasePrice:40,salePrice:100},201);
  await call("POST",base+"/invoices",{partyId:supplier.id,kind:"purchase",requestKey:randomUUID(),lines:[{productId:aiProduct.id,quantity:10,unitPrice:40,taxRate:0}]},201);
  const aiStock=async()=>Number((await call("GET",base+"/data/products")).find((p:any)=>String(p.id)===String(aiProduct.id)).stock);
  const aiBalance=async()=>Number((await call("GET",base+"/data/parties")).find((p:any)=>String(p.id)===String(other.id)).balance);
  const directReceipt={kind:"sale",partyId:Number(other.id),date:"2026-12-04",requestKey:randomUUID(),sourceDocumentSha256:"d".repeat(64),sourceDocumentNumber:"AI-RECEIPT-0001",expectedTotal:240,lines:[{productId:aiProduct.id,quantity:2,unitPrice:100,taxRate:20}]};
  await call("POST",base+"/invoices",{...directReceipt,expectedTotal:241},422);
  assert.equal(await aiStock(),10);assert.equal(await aiBalance(),0);
  const savedReceipt=await call("POST",base+"/invoices",directReceipt,201);
  assert.equal(String(savedReceipt.party_id),String(other.id));
  assert.equal(savedReceipt.source_document_no,"AI-RECEIPT-0001");
  assert.equal(await aiStock(),8);assert.equal(await aiBalance(),240);
  const again=await call("POST",base+"/invoices",{...directReceipt,requestKey:randomUUID()},201);
  assert.equal(String(again.id),String(savedReceipt.id));assert.equal(again.alreadyImported,true);
  await call("POST",base+"/invoices",{...directReceipt,partyId:Number(target.id),requestKey:randomUUID()},409);
  await call("POST",base+"/invoices",{...directReceipt,sourceDocumentSha256:"e".repeat(64),requestKey:randomUUID()},409);
  assert.equal(await aiStock(),8);assert.equal(await aiBalance(),240);
  const aiHistory=await call("GET",base+"/stock-products/"+aiProduct.id+"/history?statement=1");
  assert.ok(aiHistory.entries.some((m:any)=>m.reason==="sale"&&Number(m.delta)===-2&&m.party_name==="Diğer Aktarım Cari"));
  // Negative stock is deliberately supported for sales, not purchase returns.
  const negativeSale=await call("POST",base+"/invoices",{partyId:Number(other.id),kind:"sale",requestKey:randomUUID(),lines:[{productId:aiProduct.id,quantity:9,unitPrice:100,taxRate:20}]},201);
  assert.equal(await aiStock(),-1);assert.equal(await aiBalance(),1320);
  await call("PATCH",base+"/invoices/"+negativeSale.id,{partyId:Number(other.id),kind:"sale",expectedRevision:0,lines:[{productId:aiProduct.id,quantity:10,unitPrice:100,taxRate:20}]});
  assert.equal(await aiStock(),-2);assert.equal(await aiBalance(),1440);
  await call("DELETE",base+"/invoices/"+negativeSale.id,{expectedRevision:1});
  assert.equal(await aiStock(),8);assert.equal(await aiBalance(),240);
  // Freight payer, evidence, margins and customer-ledger isolation: disposable DB only.
  const freightSale={partyId:Number(other.id),kind:"sale",shippingType:"Kargo",shippingCarrierName:"Test Kargo",packageCount:3,lines:[{productId:aiProduct.id,quantity:1,unitPrice:100,taxRate:20}],requestKey:randomUUID()};
  await call("POST",base+"/invoices",freightSale,422);
  await call("POST",base+"/invoices",{...freightSale,shippingCostPayer:"company",shippingCostAmount:-1},422);
  await call("POST",base+"/invoices",{...freightSale,shippingCostPayer:"buyer",shippingCostAmount:1},422);
  assert.equal(await aiBalance(),240);assert.equal(await aiStock(),8);
  const companyPaid={...freightSale,shippingCostPayer:"company",shippingCostAmount:"35,50"};
  const freightInvoice=await call("POST",base+"/invoices",companyPaid,201);
  assert.equal(Number(freightInvoice.grand_total),120);assert.equal(await aiBalance(),360);assert.equal(await aiStock(),7);
  assert.equal(String((await call("POST",base+"/invoices",companyPaid,201)).id),String(freightInvoice.id));
  const freightPdf=await call("GET",base+"/invoices/"+freightInvoice.id+"/pdf-data");
  assert.equal(freightPdf.invoice.shipping_cost_payer,"company");assert.equal(Number(freightPdf.invoice.shipping_cost_amount),35.5);
  assert.equal(freightPdf.invoice.shipping_carrier_name,"Test Kargo");assert.equal(freightPdf.invoice.package_count,3);
  const expensePath=base+"/report/shipping-expenses";
  let expenses=await call("GET",expensePath);
  assert.equal(expenses.length,1);assert.equal(Number(expenses[0].gross_margin),60);assert.equal(Number(expenses[0].margin_after_shipping),24.5);
  const evidencePath=base+"/invoices/"+freightInvoice.id+"/shipping-expense-document";
  const evidence={documentNo:"TEST-BELGE-1",documentDate:"2026-12-21",supplierName:"Test Kargo",pdf:Buffer.from("%PDF-1.4\n%%EOF\n").toString("base64")};
  await call("POST",evidencePath,{...evidence,pdf:Buffer.from("not pdf").toString("base64")},422);
  const document=await call("POST",evidencePath,evidence,201);
  assert.equal(String((await call("POST",evidencePath,evidence,201)).id),String(document.id));
  expenses=await call("GET",expensePath);assert.equal(String(expenses[0].document_id),String(document.id));
  await call("PATCH",base+"/invoices/"+freightInvoice.id,{...companyPaid,expectedRevision:0,shippingCostAmount:20});
  assert.equal(await aiBalance(),360);assert.equal(await aiStock(),7);
  expenses=await call("GET",expensePath);assert.equal(expenses.length,1);assert.equal(Number(expenses[0].margin_after_shipping),40);assert.match(expenses[0].document_status,/Tutar değişti/);
  await call("PATCH",base+"/invoices/"+freightInvoice.id,{...companyPaid,expectedRevision:1,shippingCostPayer:"buyer",shippingCostAmount:null});
  assert.equal((await call("GET",expensePath)).length,0);assert.equal(await aiBalance(),360);assert.equal(await aiStock(),7);
  const buyerPdf=await call("GET",base+"/invoices/"+freightInvoice.id+"/pdf-data");assert.equal(buyerPdf.invoice.shipping_cost_payer,"buyer");assert.equal(buyerPdf.invoice.shipping_cost_amount,null);
  await pool.query("UPDATE dukkan_invoices SET shipping_type='Kargo' WHERE id=$1",[savedReceipt.id]);
  const legacyPdf=await call("GET",base+"/invoices/"+savedReceipt.id+"/pdf-data");assert.equal(legacyPdf.invoice.shipping_cost_payer,null);assert.equal(legacyPdf.invoice.shipping_cost_amount,null);
  console.log("PASS: freight payer, amount validation, no cari change, idempotent expense, margin, PDF data, evidence and legacy unknown");
  // Freight card tax fields, migration compatibility and tenant isolation.
  const freightCards=base+"/freight-companies";
  const oldCard=await call("POST",freightCards,{name:"Eski Ambar",address:"Mevcut adres"},201);
  assert.equal(oldCard.tax_number,"");assert.equal(oldCard.tax_office,"");
  await call("POST",freightCards,{name:"Geçersiz Ambar",taxNumber:"123"},400);
  const freightCard=await call("POST",freightCards,{name:"Test Vergili Ambar",taxNumber:"0012345678",taxOffice:"Örnek Vergi Dairesi",legalName:"Örnek Lojistik A.Ş.",address:"Örnek Mahalle, İstanbul"},201);
  assert.equal(freightCard.tax_number,"0012345678");assert.equal(freightCard.tax_office,"Örnek Vergi Dairesi");
  const savedCard=await call("PATCH",freightCards+"/"+freightCard.id,{name:"Test Vergili Ambar",address:"Örnek Mahalle, İstanbul",phone:"123"});
  assert.equal(savedCard.tax_number,"0012345678");assert.equal(savedCard.tax_office,"Örnek Vergi Dairesi");assert.equal(savedCard.legal_name,"Örnek Lojistik A.Ş.");
  const listCards=await call("GET",freightCards);assert.ok(listCards.some((r:any)=>r.id===freightCard.id&&r.tax_number==="0012345678"));
  const changedTax=await call("PATCH",freightCards+"/"+freightCard.id,{name:"Test Vergili Ambar",taxNumber:"1234567890"});
  assert.equal(changedTax.tax_number,"1234567890");assert.equal(changedTax.tax_office,"");assert.equal(changedTax.legal_name,"");
  console.log("PASS: freight VKN, tax office, legal title, legacy client preservation");
  activeUser=outsider;
  await call("GET",freightCards,undefined,403);
  await call("PATCH",freightCards+"/"+freightCard.id,{name:"Yetkisiz"},403);
  await call("GET",expensePath,undefined,403);
  await call("POST",evidencePath,evidence,403);
  await call("GET",evidencePath+"/"+document.id,undefined,403);
  await call("POST",base+"/invoices",{...directReceipt,requestKey:randomUUID()},403);
  await call("POST",statementImportPath,{...selectedPayload,partyId:Number(target.id),confirmIdentityMismatch:true},403);
  await call("POST",base+"/parties/bulk-delete",{partyIds:[blank3.id],confirmation:"SİL"},403);
  await call("DELETE",base+"/parties/"+blank3.id,{confirmName:"Boş Cari C"},403);
  await call("GET",fixBase+"/document-gaps",undefined,403);
  await call("POST",fixBase+"/reconcile-invoice",{invoiceId:Number(missingInvoice.id),expectedRevision:0,applyStock:true},403);
  await call("DELETE",base+"/invoices/"+syncPurchase.id,{expectedRevision:1},403);
  await call("GET",base+"/report/today",undefined,403);
  await call("GET",base+"/stock-products/"+product.id+"/history?statement=1",undefined,403);
  await call("PATCH",base+"/invoices/"+purchased.id,{...purchaseEdit,expectedRevision:1},403);
  await call("GET",base+"/parties/"+buyer.id+"/statement?sort=latest",undefined,403);
  await call("GET",base+"/data/products",undefined,403);
  await call("GET",base+"/invoices/"+first.id+"/pdf-data",undefined,403);
  await call("POST",base+"/parties",{name:"Cross tenant attempt",type:"customer"},403);
  await call("PATCH",base+"/products/"+product.id,{name:"Unauthorized",sku:"TEST-001",unit:"adet",purchasePrice:0,salePrice:0},403);
  console.log("PASS: stock rollback, idempotency, invoice PDF data and disclaimer, return, cari, bank, instruments, tenant isolation");
} finally {
  await new Promise<void>((resolve,reject)=>server.close(e=>e?reject(e):resolve()));
  await pool.end();
}
