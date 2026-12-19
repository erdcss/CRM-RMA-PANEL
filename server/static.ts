import express, { type Express } from "express";
import fs from "fs";
import path from "path";
import { gzipSync } from "node:zlib";
import { injectB2BPreviewHtml, isB2BPreviewRequest, resolveB2BPreview } from "./b2b-link-preview";

export function serveStatic(app: Express) {
  const distPath = path.resolve(import.meta.dirname, "public");

  if (!fs.existsSync(distPath)) {
    throw new Error(
      `Could not find the build directory: ${distPath}, make sure to build the client first`,
    );
  }

  // Do not serve the generic index.html directly for the B2B homepage.
  // Share crawlers must receive route-specific metadata on the initial HTTP response.
  const indexPath = path.resolve(distPath, "index.html");
  const indexHtml = fs.readFileSync(indexPath, "utf-8");
  // Vite's content-hashed bundles are immutable. Pre-compress them once at
  // startup rather than allocating a compressor on every mobile request.
  const assetDir = path.join(distPath, "assets");
  const immutableAsset = /^[A-Za-z0-9_.-]+-[A-Za-z0-9_-]{8,}\.(?:js|css)$/;
  const gzipAssets = new Map<string, Buffer>();
  if (fs.existsSync(assetDir)) {
    for (const entry of fs.readdirSync(assetDir, { withFileTypes: true })) {
      if (!entry.isFile() || !immutableAsset.test(entry.name)) continue;
      const original = fs.readFileSync(path.join(assetDir, entry.name));
      if (original.length < 1024) continue;
      const compressed = gzipSync(original, { level: 6 });
      if (compressed.length < original.length) gzipAssets.set(entry.name, compressed);
    }
  }
  app.use((req, res, next) => {
    if (req.method !== "GET" && req.method !== "HEAD") return next();
    const filename = req.path.startsWith("/assets/") ? req.path.slice(8) : "";
    if (!immutableAsset.test(filename)) return next();
    res.vary("Accept-Encoding");
    const compressed = gzipAssets.get(filename);
    if (!compressed || req.headers.range || !req.get("Accept-Encoding") ||
        !req.acceptsEncodings("gzip")) return next();
    res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
    res.setHeader("Content-Encoding", "gzip");
    res.type(path.extname(filename));
    return res.send(compressed);
  });
  app.use(express.static(distPath, {
    index: false,
    setHeaders(res, filePath) {
      if (path.dirname(filePath) === assetDir && immutableAsset.test(path.basename(filePath))) {
        res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
      }
    },
  }));

  app.use("*", async (req, res, next) => {
    if (!isB2BPreviewRequest(req)) return res.sendFile(indexPath);
    try {
      const preview = await resolveB2BPreview(req.path);
      res.setHeader("Cache-Control", "no-store, max-age=0");
      res.type("html");
      return res.send(injectB2BPreviewHtml(indexHtml, preview));
    } catch (error) {
      console.error("B2B social preview metadata failed:", error);
      // Fail safely to the brand metadata, never the generic admin description.
      try {
        const preview = await resolveB2BPreview("/");
        res.setHeader("Cache-Control", "no-store, max-age=0");
        res.type("html");
        return res.send(injectB2BPreviewHtml(indexHtml, preview));
      } catch (fallbackError) { return next(fallbackError); }
    }
  });
}
