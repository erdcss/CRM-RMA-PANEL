const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { stripTypeScriptTypes } = require("node:module");
const assert = require("node:assert/strict");
const { test } = require("node:test");
const vm = require("node:vm");

function loadBridge() {
  let stored = null;
  const calls = [];
  const printer = { id: "D110-M_TEST", name: "D110-M_TEST", source: "bluetooth" };
  let options;
  const native = {
    isIntegrationAvailable: async () => true,
    scanBusinessPrinters: async () => { calls.push("businessScan"); return [printer]; },
    scanPrinters: async () => { calls.push("legacyScan"); return [printer]; },
    getConnectionStatus: async () => ({ connected: false }),
    connectPrinter: async id => { calls.push("connect:" + id); },
    printBarcodeLabel: async job => { options = job; },
  };
  const src = readFileSync(join(__dirname, "../lib/niimbot.ts"), "utf8")
    .replace(/^import .*;\r?\n/gm, "")
    .replace(/^export /gm, "");
  const script = stripTypeScriptTypes(src, { mode: "transform" });
  const context = vm.createContext({
    Platform: { OS: "ios" },
    requireOptionalNativeModule: () => native,
    SecureStore: {
      getItemAsync: async () => stored,
      setItemAsync: async (_key, value) => { stored = value; },
    },
  });
  const bridge = vm.runInContext(script + "\n({scanBusinessPrinters, printBusinessBarcode, savedBusinessPrinter})", context);
  return { bridge, native, printer, calls, job: () => options };
}

test("Business uses the dedicated scan and supports a legacy native module", async () => {
  const { bridge, native, printer, calls } = loadBridge();
  assert.equal((await bridge.scanBusinessPrinters())[0].id, printer.id);
  assert.deepEqual(calls, ["businessScan"]);
  delete native.scanBusinessPrinters;
  await bridge.scanBusinessPrinters();
  assert.deepEqual(calls, ["businessScan", "legacyScan"]);
});

test("print preserves the chosen device and requests exactly one confirmed 40x12 label", async () => {
  const { bridge, printer, calls, job } = loadBridge();
  await bridge.printBusinessBarcode("123456789", printer);
  assert.deepEqual(calls, ["connect:" + printer.id]);
  assert.equal((await bridge.savedBusinessPrinter()).id, printer.id);
  assert.equal(job().value, "123456789");
  assert.equal(job().widthMm, 40);
  assert.equal(job().heightMm, 12);
  assert.equal(job().copies, 1);
  assert.equal(job().mode, "product");
  assert.equal(job().requiresConfirmedCompletion, true);
});

test("connection failures and missing acknowledgement do not report success", async () => {
  const { bridge, native, printer } = loadBridge();
  await assert.rejects(() => bridge.printBusinessBarcode("123", printer), /9 haneli/);
  native.connectPrinter = async () => { throw Error("SDK connection failed"); };
  await assert.rejects(() => bridge.printBusinessBarcode("123456789", printer), /Bluetooth üzerinden bulundu/);
  native.connectPrinter = async () => {};
  native.printBarcodeLabel = async () => { throw Error("Missing acknowledgement"); };
  await assert.rejects(() => bridge.printBusinessBarcode("123456789", printer), /Missing acknowledgement/);
});
