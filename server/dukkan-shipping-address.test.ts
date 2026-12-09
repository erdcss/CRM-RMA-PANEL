import test from "node:test";
import assert from "node:assert/strict";
import {resolveShippingParty,resolveFreightContact} from "./dukkan-shipping-address";
const doc={kind:"sale",party_name:"Customer",address:"Cari sokak",district:"Cari ilçe",city:"İstanbul",phone:"111",contact_primary:"Cari yetkili"};
test("B2B order uses its delivery snapshot instead of current cari",()=>{
 assert.deepEqual(resolveShippingParty({...doc,shipping_method:"freight",shipping_address:{addressLine:"Sipariş sokak",district:"Merkez",city:"Uşak",postalCode:"64000",phone:"222",recipient:"Alıcı"}}),{name:"Customer",address:"Sipariş sokak / Merkez / Uşak / 64000",phone:"222",contact:"Alıcı"});
});
test("pickup does not use company warehouse address",()=>{
 assert.equal(resolveShippingParty({...doc,shipping_method:"pickup",shipping_address:{addressLine:"Depo"},billing_details:{addressLine:"Müşteri sokak",city:"Ankara"}}).address,"Müşteri sokak / Ankara");
});
test("regular cari retains own address and missing address uses saved address",()=>{
 assert.equal(resolveShippingParty(doc).address,"Cari sokak / Cari ilçe / İstanbul");
 assert.equal(resolveShippingParty({...doc,address:"",district:"",city:""}, {address_line:"Kayıtlı adres",district:"Merkez",city:"İzmir"}).address,"Kayıtlı adres / Merkez / İzmir");
 assert.equal(resolveShippingParty({...doc,address:""}).address,"");
});
test("supplier labels do not use B2B snapshots",()=>{
 assert.equal(resolveShippingParty({...doc,kind:"purchase",shipping_address:{addressLine:"Wrong"}}).address,"Cari sokak / Cari ilçe / İstanbul");
});

test("freight label uses order carrier name and phone rather than recipient",()=>{
 assert.deepEqual(resolveFreightContact({kind:"sale",shipping_method:"freight",shipping_address:{freightCompany:"Örnek Ambar",freightPhone:"0212 000 00 00",phone:"recipient"}}),{freightName:"Örnek Ambar",freightPhone:"0212 000 00 00"});
 assert.deepEqual(resolveFreightContact({kind:"sale",shipping_method:"freight",shipping_details:{companyName:"Kayıtlı Ambar",phone:"123"}}),{freightName:"Kayıtlı Ambar",freightPhone:"123"});
 assert.deepEqual(resolveFreightContact({kind:"sale",shipping_method:"cargo",shipping_address:{phone:"recipient"}}),{freightName:"",freightPhone:""});
});
