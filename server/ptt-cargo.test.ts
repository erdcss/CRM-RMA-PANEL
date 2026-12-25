import test from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import type {AddressInfo} from "node:net";
import express from "express";
import {PGlite} from "@electric-sql/pglite";
import {XMLParser} from "fast-xml-parser";

process.env.PAYMENT_SETTINGS_ENCRYPTION_KEY||="test-only-key";
const {buildDeleteXml,buildUploadXml,normalizeBarcodeBase,parsePttReply,pttBarcode,pttPhone,trackParcel}=await import("./ptt-cargo-client");
const {PTT_CARGO_SCHEMA_SQL,registerDukkanPttCargo,orderPaymentCode}=await import("./dukkan-ptt-cargo");
const creds={environment:"test" as const,customerId:"123456789",password:"a<b&c"};
const parcel={recipient:"Örnek & Alıcı",phone:"0532 111 22 33",email:"",address:"Örnek Mah. No:1",city:"İstanbul",district:"Bağcılar",weightGrams:2500,desi:4.5,barcode:"2750365698456",reference:"R-1",codAmount:0,postalCheque:"",paymentCode:"" as const};
const reply=(code:number,row:number|null,message="ACIKLAMA")=>'<e:Envelope xmlns:e="http://www.w3.org/2003/05/soap-envelope"><e:Body><ns:kabulEkle2Response xmlns:ns="http://kabul.ptt.gov.tr"><ns:return xmlns:a="http://kabul.ptt.gov.tr/xsd"><a:aciklama>'+message+'</a:aciklama>'+(row===null?"":"<a:dongu><a:donguHataKodu>"+row+"</a:donguHataKodu></a:dongu>")+"<a:hataKodu>"+code+"</a:hataKodu></ns:return></ns:kabulEkle2Response></e:Body></e:Envelope>";

test("check digit matches the worked example in PTT's document",()=>{
 assert.equal(pttBarcode("275036569845"),"2750365698456");
 assert.equal(normalizeBarcodeBase("275036569845X"),"275036569845");
 assert.throws(()=>pttBarcode("123"));
});
test("phones lose the leading zero or country code",()=>{
 for(const v of ["0532 111 22 33","+90 532 111 22 33","5321112233"])assert.equal(pttPhone(v),"5321112233");
 assert.equal(pttPhone("0212 111 22 33"),"2121112233");assert.equal(pttPhone("123"),"");
});
test("upload envelope keeps PTT's element order and escapes values",()=>{
 const xml=buildUploadXml(creds,"F1",{...parcel,codAmount:100,postalCheque:"12345678"},{name:"Gönderen",address:"Adres",city:"İstanbul",district:"Bağcılar",phone:"02121112233",email:"",postalCode:""});
 const input=new XMLParser({removeNSPrefix:true,parseTagValue:false}).parse(xml).Envelope.Body.kabulEkle2.input;
 assert.deepEqual(Object.keys(input),["dongu","dosyaAdi","gonderiTip","gonderiTur","kullanici","musteriId","sifre"]);
 const keys=Object.keys(input.dongu);assert.deepEqual(keys,["aAdres","agirlik","aliciAdi","aliciIlAdi","aliciIlceAdi","aliciSms","barkodNo","desi","ekhizmet","gondericibilgi","musteriReferansNo","odeme_sart_ucreti","rezerve1"]);
 assert.equal(input.sifre,"a<b&c");assert.equal(input.dongu.aliciIlAdi,"İSTANBUL");assert.equal(input.dongu.ekhizmet,"OS");assert.equal(input.dongu.gondericibilgi.gonderici_telefonu,"2121112233");
 assert.match(buildDeleteXml(creds,"F1","2750365698456"),/<kab:inpDelete><xsd:barcode>2750365698456<\/xsd:barcode><xsd:dosyaAdi>F1</);
});
test("weight and desi are left out when they are not known",()=>{
 const xml=buildUploadXml(creds,"F1",{...parcel,weightGrams:null,desi:null},null);
 assert.equal(/agirlik|desi/.test(xml),false);
});
test("only code 1 for both file and parcel is a success",()=>{
 assert.equal(parsePttReply(reply(1,1),"kabulEkle2").result,"accepted");
 assert.equal(parsePttReply(reply(0,null),"kabulEkle2").result,"rejected");
 assert.equal(parsePttReply(reply(1,5),"kabulEkle2").result,"rejected");
 assert.equal(parsePttReply("<html>502</html>","kabulEkle2").result,"unknown");
 assert.equal(parsePttReply("not xml","kabulEkle2").result,"unknown");
});
test("tracking reads the input names from the WSDL",async()=>{
 let seen="";
 const server=createServer((req,res)=>{
  const url="http://127.0.0.1:"+(server.address() as AddressInfo).port+"/Sorgu";
  if(req.method==="GET"){res.setHeader("Content-Type","text/xml");res.end(`<wsdl:definitions xmlns:wsdl="http://schemas.xmlsoap.org/wsdl/" xmlns:soap="http://schemas.xmlsoap.org/wsdl/soap/" xmlns:xs="http://www.w3.org/2001/XMLSchema" xmlns:ns="http://t" xmlns:ax="http://t/xsd" targetNamespace="http://t"><wsdl:types><xs:schema elementFormDefault="qualified" targetNamespace="http://t/xsd"><xs:complexType name="Input"><xs:sequence><xs:element minOccurs="0" name="barkod" nillable="true" type="xs:string"/><xs:element minOccurs="0" name="kullanici" type="xs:string"/><xs:element minOccurs="0" name="sifre" type="xs:string"/></xs:sequence></xs:complexType></xs:schema><xs:schema elementFormDefault="qualified" targetNamespace="http://t"><xs:import namespace="http://t/xsd"/><xs:element name="gonderiSorgu2"><xs:complexType><xs:sequence><xs:element minOccurs="0" name="input" type="ax:Input"/></xs:sequence></xs:complexType></xs:element><xs:element name="gonderiSorgu2Response"><xs:complexType><xs:sequence><xs:element name="return" type="xs:anyType"/></xs:sequence></xs:complexType></xs:element></xs:schema></wsdl:types><wsdl:message name="i"><wsdl:part name="parameters" element="ns:gonderiSorgu2"/></wsdl:message><wsdl:message name="o"><wsdl:part name="parameters" element="ns:gonderiSorgu2Response"/></wsdl:message><wsdl:portType name="P"><wsdl:operation name="gonderiSorgu2"><wsdl:input message="ns:i"/><wsdl:output message="ns:o"/></wsdl:operation></wsdl:portType><wsdl:binding name="B" type="ns:P"><soap:binding transport="http://schemas.xmlsoap.org/soap/http" style="document"/><wsdl:operation name="gonderiSorgu2"><soap:operation soapAction="urn:gonderiSorgu2" style="document"/><wsdl:input><soap:body use="literal"/></wsdl:input><wsdl:output><soap:body use="literal"/></wsdl:output></wsdl:operation></wsdl:binding><wsdl:service name="Sorgu"><wsdl:port name="A" binding="ns:B"><soap:address location="${url}"/></wsdl:port></wsdl:service></wsdl:definitions>`);return;}
  let body="";req.on("data",c=>body+=c).on("end",()=>{seen=body;res.setHeader("Content-Type","text/xml");res.end('<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body><n:gonderiSorgu2Response xmlns:n="http://t"><n:return xmlns:a="http://t/xsd"><a:ITARIH>25/12/2026</a:ITARIH><a:TESALAN>Ali Veli</a:TESALAN><a:dongu><a:IMERK>B</a:IMERK><a:ISLEM>Teslim</a:ISLEM><a:siraNo>2</a:siraNo></a:dongu><a:dongu><a:IMERK>A</a:IMERK><a:ISLEM>Kabul</a:ISLEM><a:siraNo>1</a:siraNo></a:dongu><a:sonucKodu>0</a:sonucKodu></n:return></n:gonderiSorgu2Response></s:Body></s:Envelope>');});
 });
 await new Promise<void>(r=>server.listen(0,"127.0.0.1",r));
 try{
  const t=await trackParcel(creds,"2750365698456","http://127.0.0.1:"+(server.address() as AddressInfo).port+"/Sorgu?wsdl");
  const sent=new XMLParser({removeNSPrefix:true,parseTagValue:false}).parse(seen).Envelope.Body.gonderiSorgu2.input;
  assert.deepEqual([sent.barkod,sent.kullanici,sent.sifre],["2750365698456","123456789","a<b&c"]);
  assert.equal(t.deliveredTo,"Ali Veli");assert.deepEqual(t.movements.map(m=>m.action),["Kabul","Teslim"]);assert.equal(t.found,true);
 }finally{server.close();}
});

test("settings, shipments, retries and cancellation",async()=>{
 const lite=new PGlite();
 await lite.exec("CREATE TABLE dukkan_stores(id BIGSERIAL PRIMARY KEY);INSERT INTO dukkan_stores DEFAULT VALUES;INSERT INTO dukkan_stores DEFAULT VALUES;CREATE TABLE b2b_orders(id SERIAL PRIMARY KEY,order_number TEXT,customer_email TEXT,status TEXT,payment_method TEXT,payment_status TEXT,shipping_method TEXT,items JSONB,shipping_address JSONB,billing_details JSONB,fulfillment_status TEXT,created_at TIMESTAMPTZ DEFAULT NOW());INSERT INTO b2b_orders(order_number,status,payment_method,payment_status,shipping_method,shipping_address,billing_details) VALUES('S-1','paid','card','success','cargo','{\"recipient\":\"Örnek Alıcı\",\"addressLine\":\"Adres\"}','{}'),('S-2','paid','card','success','freight','{}','{}'),('S-3','pending','card','failure','cargo','{}','{}');CREATE TABLE dukkan_invoices(id SERIAL,store_id BIGINT,b2b_order_id TEXT,status TEXT,package_count INTEGER,shipping_cost_payer TEXT);");
 await lite.exec(PTT_CARGO_SCHEMA_SQL);await lite.exec(PTT_CARGO_SCHEMA_SQL);
 const q=async(sql:string,params?:any[])=>{const r=await lite.query(sql,params);return {rows:r.rows as any[],rowCount:r.rows.length||r.affectedRows||0};};
 const db:any={query:q};let outcome:any={result:"accepted",code:"1",message:"ok"},removal:any={result:"accepted",code:"1",message:"silindi"},admin=true,role="owner";const uploads:any[]=[];
 const app=express();app.use(express.json());app.use((_q,res,next)=>{res.locals.dukkanAdmin=admin;res.locals.dukkanRole=role;next();});
 registerDukkanPttCargo(app,{ready:async()=>db,user:()=>1,store:r=>Number(r.params.storeId),
  manager:res=>{if(!["owner","manager"].includes(res.locals.dukkanRole))throw Object.assign(Error("yetki"),{status:403});},
  safe:f=>(req,res)=>{void f(req,res).catch((e:any)=>res.status(e.name==="ZodError"?400:e.status||500).json({error:e.message}));},
  transaction:async cb=>{await lite.exec("BEGIN");try{const r=await cb(db);await lite.exec("COMMIT");return r;}catch(e){await lite.exec("ROLLBACK");throw e;}},
  gateway:{upload:async(c,file,p,sender)=>{uploads.push({c,file,p,sender});return outcome;},remove:async()=>removal,track:async()=>({found:true,code:"0",message:"",acceptedAt:"x",acceptedCenter:"",deliveredTo:"",destination:"",movements:[{order:1,action:"Kabul",center:"A",date:"x"}]})}});
 const server=app.listen(0);const origin="http://127.0.0.1:"+(server.address() as AddressInfo).port+"/api/dukkan/stores/";
 const call=async(path:string,method="GET",body?:unknown,sid=1)=>{const r=await fetch(origin+sid+"/ptt"+path,{method,headers:{"Content-Type":"application/json"},body:body===undefined?undefined:JSON.stringify(body)});return {status:r.status,body:await r.json() as any};};
 const input=(extra={})=>({requestKey:crypto.randomUUID(),recipient:"Örnek Alıcı",phone:"05321112233",city:"İstanbul",district:"Bağcılar",address:"Örnek Mah. No:1",weightGrams:1000,desi:2,...extra});
 try{
  assert.equal((await call("/shipments","POST",input())).status,409);
  const settings={environment:"test",customerId:"123456789",password:"gizli-sifre",rangeStart:"275036560000X",rangeEnd:"275036560009X",postalCheque:"",paymentCode:"",sender:null};
  assert.equal((await call("/settings","PUT",settings)).status,200);
  const saved=await call("/settings");assert.equal(saved.body.remaining,10);assert.equal(JSON.stringify(saved.body).includes("gizli"),false);
  assert.equal((await q("SELECT password_enc FROM dukkan_ptt_settings")).rows[0].password_enc.startsWith("enc:v1:"),true);
  role="cashier";assert.equal((await call("/settings")).body.customerId,undefined);assert.equal((await call("/settings","PUT",settings)).status,403);role="owner";

  // Orders: only paid cargo orders, and one shipment unless an extra one is confirmed.
  assert.deepEqual((await call("/orders")).body.map((o:any)=>o.orderNumber),["S-1"]);
  admin=false;assert.equal((await call("/orders")).status,403);assert.equal((await call("/shipments","POST",input({orderId:"1"}))).status,403);admin=true;
  const first=input({orderId:"1",parcels:2}),made=await call("/shipments","POST",first);
  assert.equal(made.status,201);assert.deepEqual(made.body.map((r:any)=>r.barcode),[pttBarcode("275036560000"),pttBarcode("275036560001")]);
  assert.equal(uploads[0].c.password,"gizli-sifre");assert.match(made.body[0].reference,/^S-1-/);
  const again=await call("/shipments","POST",first);assert.equal(again.body.length,2);assert.equal(uploads.length,2);
  assert.equal((await call("/shipments","POST",input({orderId:"1"}))).status,409);assert.equal((await call("/shipments","POST",input({orderId:"2"}))).status,409);
  assert.equal((await call("/shipments","POST",input({codAmount:50}))).status,400);

  // Order screen: the first click registers, later clicks only return the same labels.
  assert.equal((await call("/orders/3/label","POST",{parcels:1})).status,409);
  assert.match((await call("/orders/1/label","POST",{parcels:1})).body[0].barcode,/^2750365600/);
  await lite.exec("INSERT INTO b2b_orders(order_number,status,payment_method,payment_status,shipping_method,items,shipping_address,billing_details) VALUES('S-4','paid','card','success','cargo','[{\"name\":\"Soba\",\"quantity\":1,\"unitsPerBox\":5,\"totalUnits\":5}]','{\"recipient\":\"Can\",\"phone\":\"05321112233\",\"city\":\"Ankara\",\"district\":\"Çankaya\",\"addressLine\":\"Örnek Mah. 1\"}','{\"companyName\":\"Örnek Ticaret\"}'),('S-5','paid','card','success','cargo','[]','{\"recipient\":\"Örnek Alıcı\",\"addressLine\":\"Örnek Mah. 1\"}','{}');INSERT INTO dukkan_invoices(store_id,b2b_order_id,status,package_count,shipping_cost_payer) VALUES(1,'4','posted',1,'buyer')");
  assert.match((await call("/orders/5/label","POST",{parcels:1})).body.error,/telefon, il, ilçe/);
  const before=await call("/orders/4/label");assert.deepEqual([before.body.eligible,before.body.parcels,before.body.buyerPays,before.body.shipments.length],[true,1,true,0]);
  const sentBefore=uploads.length;outcome={result:"rejected",code:"9",message:"Hata"};
  assert.equal((await call("/orders/4/label","POST",{parcels:2})).body[1].status,"failed");
  outcome={result:"accepted",code:"1",message:"ok"};
  const label=(await call("/orders/4/label","POST",{parcels:1})).body;assert.equal(label.length,1);
  assert.deepEqual([label[0].status,label[0].contents,label[0].buyerPays,label[0].weightGrams,label[0].recipient],["created",[{name:"Soba",units:5}],true,null,"Can · Örnek Ticaret"]);
  assert.equal(uploads.at(-1).p.paymentCode,"UA");assert.equal(uploads.length,sentBefore+3);
  assert.equal((await call("/orders/4/label","POST",{parcels:1})).body[0].barcode,label[0].barcode);assert.equal(uploads.length,sentBefore+3);
  assert.equal((await call("/orders/4/label")).body.shipments.length,1);
  admin=false;assert.equal((await call("/orders/4/label","POST",{parcels:1})).status,403);admin=true;
  assert.equal(orderPaymentCode("company","UA"),"");assert.equal(orderPaymentCode(null,"MH"),"MH");
  await q("UPDATE dukkan_ptt_settings SET range_end='275036560012'");

  // A timeout stays unconfirmed even if the retry is refused; the barcode is kept.
  outcome={result:"unknown",code:"timeout",message:"?"};const lost=(await call("/shipments","POST",input())).body[0];assert.equal(lost.status,"unknown");
  outcome={result:"rejected",code:"5",message:"Barkod kullanılmış"};const retried=(await call("/shipments/"+lost.id+"/retry","POST",{})).body;
  assert.equal(retried.status,"unknown");assert.equal(retried.barcode,lost.barcode);assert.notEqual(uploads.at(-1).file,uploads.at(-2).file);
  assert.equal((await call("/shipments/"+lost.id+"/track","POST",{})).body.status,"created");

  const bad=(await call("/shipments","POST",input())).body[0];assert.equal(bad.status,"failed");
  outcome={result:"accepted",code:"1",message:"ok"};const fixed=(await call("/shipments/"+bad.id+"/retry","POST",{newBarcode:true})).body;
  assert.equal(fixed.status,"created");assert.notEqual(fixed.barcode,bad.barcode);
  removal={result:"rejected",code:"2",message:"Kabul yapılmış"};assert.equal((await call("/shipments/"+fixed.id+"/cancel","POST",{})).status,502);
  assert.equal((await call("/shipments")).body[0].status,"created");
  removal={result:"accepted",code:"1",message:"silindi"};assert.equal((await call("/shipments/"+fixed.id+"/cancel","POST",{})).body.status,"cancelled");
  assert.equal((await call("/shipments/"+fixed.id+"/cancel","POST",{})).status,409);

  // Rewinding the counter never reissues a number; stores do not see each other.
  assert.equal((await call("/settings","PUT",{...settings,password:"",rangeEnd:"275036560012",nextBarcode:"275036560000"})).status,200);
  assert.equal((await call("/shipments","POST",input())).body[0].barcode,pttBarcode("275036560008"));
  assert.equal((await call("/shipments","GET",undefined,2)).body.length,0);assert.equal((await call("/shipments/"+lost.id+"/cancel","POST",{},2)).status,409);
  assert.equal((await call("/shipments","POST",input({parcels:5}))).status,409);
  assert.equal((await call("/shipments","POST",input({parcels:4}))).status,201);
 }finally{server.close();await lite.close();}
});
