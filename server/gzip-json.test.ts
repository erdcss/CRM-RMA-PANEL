import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { gunzipSync } from "node:zlib";
import type { AddressInfo } from "node:net";
import express from "express";
import { sendGzipJson } from "./gzip-json";

test("large JSON is gzipped only for clients that accept it", async () => {
  const rows = Array.from({ length: 300 }, (_, id) => ({ id, name: "Çay makinesi ığüş" }));
  const app = express();
  app.get("/", (req, res) => { res.setHeader("Vary", "Authorization"); sendGzipJson(req, res, rows); });
  app.get("/small", (req, res) => sendGzipJson(req, res, []));
  const server = app.listen(0);
  const get = (path: string, headers: Record<string, string>) => new Promise<{ h: http.IncomingHttpHeaders; b: Buffer }>((resolve, reject) => {
    http.get({ port: (server.address() as AddressInfo).port, path, headers }, r => {
      const chunks: Buffer[] = [];
      r.on("data", c => chunks.push(c)).on("end", () => resolve({ h: r.headers, b: Buffer.concat(chunks) }));
    }).on("error", reject);
  });
  try {
    const zipped = await get("/", { "accept-encoding": "gzip" });
    assert.equal(zipped.h["content-encoding"], "gzip");
    assert.match(String(zipped.h["content-type"]), /application\/json.*utf-8/);
    assert.match(String(zipped.h.vary), /Authorization.*Accept-Encoding/);
    assert.deepEqual(JSON.parse(gunzipSync(zipped.b).toString()), rows);
    for (const headers of [{}, { "accept-encoding": "identity" }] as Record<string, string>[]) {
      const plain = await get("/", headers);
      assert.equal(plain.h["content-encoding"], undefined);
      assert.deepEqual(JSON.parse(plain.b.toString()), rows);
    }
    assert.equal((await get("/small", { "accept-encoding": "gzip" })).b.toString(), "[]");
  } finally { server.close(); }
});
