import assert from "node:assert/strict";
import { test } from "node:test";
import express from "express";
import type { AddressInfo } from "node:net";
import { registerEdmRoutes } from "./edm";

test("EDM test-only route protects credentials, checks session and zero counter, and logs out", async (t) => {
  const priorUser = process.env.EDM_TEST_USERNAME;
  const priorPassword = process.env.EDM_TEST_PASSWORD;
  const priorPrefix = process.env.EDM_TEST_SOAP_ACTION_PREFIX;
  const realFetch = globalThis.fetch;
  const calls: string[] = [];
  let rejectLogin = false;
  process.env.EDM_TEST_USERNAME = "demo&test";
  process.env.EDM_TEST_PASSWORD = "not-a-real-password<";
  delete process.env.EDM_TEST_SOAP_ACTION_PREFIX;
  t.mock.method(globalThis, "fetch", async (url: string, options: RequestInit) => {
    assert.equal(url, "https://test.edmbilisim.com.tr/EFaturaEDM21ea/EFaturaEDM.svc");
    assert.equal(options.method, "POST");
    assert.equal(options.redirect, "error");
    const action = new Headers(options.headers).get("SOAPAction") || "";
    const body = String(options.body);
    assert.ok(body.includes("<CHANNEL_NAME>TEST</CHANNEL_NAME>"));
    if (action.endsWith('/Login"')) {
      calls.push("Login");
      assert.ok(body.includes("demo&amp;test"));
      assert.ok(body.includes("not-a-real-password&lt;"));
      if (rejectLogin) return new Response("<s:Fault>private information</s:Fault>", {status:500});
      return new Response('<LoginResponse xmlns="http://tempuri.org/"><SESSION_ID xmlns="">test-session-id</SESSION_ID></LoginResponse>');
    }
    assert.ok(body.includes("<SESSION_ID>test-session-id</SESSION_ID>"));
    if (action.endsWith('/CheckCounter"')) {
      calls.push("CheckCounter");
      return new Response('<CheckCounterResponse xmlns="http://tempuri.org/"><COUNTER_LEFT xmlns="">0</COUNTER_LEFT></CheckCounterResponse>');
    }
    assert.ok(action.endsWith('/Logout"'));
    calls.push("Logout");
    return new Response('<LogoutResponse xmlns="http://tempuri.org/"><REQUEST_RETURN><RETURN_CODE>0</RETURN_CODE></REQUEST_RETURN></LogoutResponse>');
  });
  const start = async () => {
    const app = express();
    registerEdmRoutes(app, (req, res, next) => {
      if (req.headers["x-test-admin"] !== "yes") { res.sendStatus(403); return; }
      next();
    });
    const server = app.listen(0, "127.0.0.1");
    await new Promise<void>((resolve, reject) => { server.once("listening", resolve); server.once("error", reject); });
    t.after(() => new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve())));
    return "http://127.0.0.1:" + (server.address() as AddressInfo).port;
  };
  const authorized = { "x-test-admin": "yes" };
  try {
    let base = await start();
    assert.equal((await realFetch(base + "/api/admin/edm/status")).status,403);
    assert.equal((await realFetch(base + "/api/admin/edm/test",{method:"POST"})).status,403);
    assert.deepEqual(calls, []);
    const status = await realFetch(base+"/api/admin/edm/status",{headers:authorized});
    assert.deepEqual(await status.json(),{configured:true,mode:"test",sendingEnabled:false});
    const result = await realFetch(base+"/api/admin/edm/test",{method:"POST",headers:authorized});
    assert.equal(result.status,200);
    const data = await result.json();
    assert.equal(data.connected,true);
    assert.equal(data.counter,0);
    assert.equal(data.mode,"test");
    assert.ok(!JSON.stringify(data).includes("test-session-id"));
    assert.deepEqual(calls, ["Login","CheckCounter","Logout"]);
    assert.equal((await realFetch(base+"/api/admin/edm/test",{method:"POST",headers:authorized})).status,429);
    base=await start();
    rejectLogin=true;
    const failure=await realFetch(base+"/api/admin/edm/test",{method:"POST",headers:authorized});
    assert.equal(failure.status,502);
    assert.ok(!(await failure.text()).includes("private information"));
    delete process.env.EDM_TEST_PASSWORD;
    base=await start();
    assert.equal((await realFetch(base+"/api/admin/edm/test",{method:"POST",headers:authorized})).status,409);
    assert.deepEqual(calls, ["Login","CheckCounter","Logout","Login"]);
  } finally {
    if (priorUser===undefined) delete process.env.EDM_TEST_USERNAME; else process.env.EDM_TEST_USERNAME=priorUser;
    if (priorPassword===undefined) delete process.env.EDM_TEST_PASSWORD; else process.env.EDM_TEST_PASSWORD=priorPassword;
    if (priorPrefix===undefined) delete process.env.EDM_TEST_SOAP_ACTION_PREFIX; else process.env.EDM_TEST_SOAP_ACTION_PREFIX=priorPrefix;
  }
});
