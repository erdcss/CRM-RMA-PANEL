import type { Request, Response } from "express";
import { gzip } from "node:zlib";

/** Send a large JSON body gzipped when the client accepts it. Compression runs off the main thread. */
export function sendGzipJson(req: Request, res: Response, value: unknown): void {
  const body = Buffer.from(JSON.stringify(value));
  res.vary("Accept-Encoding");
  res.type("application/json");
  if (body.length < 2048 || !req.get("Accept-Encoding") || !req.acceptsEncodings("gzip")) {
    res.send(body);
    return;
  }
  gzip(body, { level: 5 }, (error, compressed) => {
    if (error) { res.send(body); return; }
    res.setHeader("Content-Encoding", "gzip");
    res.send(compressed);
  });
}
