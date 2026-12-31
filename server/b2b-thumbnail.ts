import { spawn } from "node:child_process";
import { createHash } from "node:crypto";

// This cache contains only public catalog thumbnails, not account-specific images.
// A digest of the original bytes invalidates it when an item image is replaced.
// Large enough for the whole catalog: a smaller cache re-encodes photos on every visit.
const maxCacheBytes = 48 * 1024 * 1024;
const maxEntries = 2000;
// A short wait is much quicker for phones than receiving the 10x larger original.
const maxJobs = 96;
const maxConcurrent = 3;
const cache = new Map<string, Buffer>();
const pending = new Map<string, Promise<Buffer | null>>();
const queue: Array<() => void> = [];
let cacheBytes = 0;
let active = 0;

function remember(key: string, value: Buffer) {
  cache.set(key, value);
  cacheBytes += value.length;
  while (cache.size > maxEntries || cacheBytes > maxCacheBytes) {
    const oldest = cache.keys().next().value;
    if (oldest === undefined) break;
    const entry = cache.get(oldest);
    if (entry) cacheBytes -= entry.length;
    cache.delete(oldest);
  }
}

/** ffmpeg fills in the RIFF size by seeking back, which a pipe does not allow once
 * its 32 KB buffer was flushed. Larger thumbnails then declare zero bytes and, with
 * the ffmpeg in our container, carry the size as four stray bytes at the end.
 * Browsers refuse both, so keep the complete chunks only and write the real size. */
export function finishWebp(output: Buffer): Buffer | null {
  if (output.length < 20 || output.toString("ascii", 0, 4) !== "RIFF" ||
    output.toString("ascii", 8, 12) !== "WEBP") return null;
  let end = 12;
  while (end + 8 <= output.length) {
    const size = output.readUInt32LE(end + 4), next = end + 8 + size + (size & 1);
    if (next > output.length) break;
    end = next;
  }
  // No complete chunk, or a truncated one: let the caller send the original photo.
  if (end === 12 || output.length - end > 4) return null;
  const image = output.subarray(0, end);
  image.writeUInt32LE(end - 8, 4);
  return image;
}

function runThumbnail(input: Buffer, edge: number): Promise<Buffer | null> {
  return new Promise(resolve => {
    let settled = false;
    let size = 0;
    const chunks: Buffer[] = [];
    // ffmpeg is already included in the production container. Decode a single
    // frame, keep aspect ratio, never upscale, and bound CPU, output and time.
    const child = spawn("ffmpeg", [
      "-hide_banner", "-loglevel", "error", "-nostdin",
      "-threads", "1", "-filter_threads", "1", "-protocol_whitelist", "pipe", "-max_pixels", "16000000", "-i", "pipe:0",
      "-frames:v", "1", "-vf", `scale='min(${edge},iw)':'min(${edge},ih)':force_original_aspect_ratio=decrease`,
      "-c:v", "libwebp", "-quality", "82", "-compression_level", "3",
      "-threads", "1", "-f", "webp", "pipe:1",
    ], { stdio: ["pipe", "pipe", "ignore"] });
    const finish = (result: Buffer | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(result);
    };
    const timer = setTimeout(() => { child.kill("SIGKILL"); finish(null); }, 1800);
    child.on("error", () => finish(null));
    child.stdin.on("error", () => { /* malformed input: process exit is handled below */ });
    child.stdout.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > 512 * 1024) {
        child.kill("SIGKILL");
        finish(null);
      } else if (!settled) chunks.push(chunk);
    });
    child.on("close", code => {
      if (code !== 0 || settled || !size || size >= input.length) return finish(null);
      return finish(finishWebp(Buffer.concat(chunks)));
    });
    child.stdin.end(input);
  });
}

function drain() {
  while (active < maxConcurrent && queue.length) {
    active++;
    queue.shift()?.();
  }
}

export async function getPublicProductThumbnail(input: Buffer, edge = 512): Promise<Buffer | null> {
  // Tiny or unexpectedly large assets do not need (or should not enter) the queue.
  if (input.length <= 64 * 1024 || input.length > 6 * 1024 * 1024) return null;
  const key = edge + ":" + createHash("sha256").update(input).digest("hex");
  const existing = cache.get(key);
  if (existing) {
    cache.delete(key);
    cache.set(key, existing);
    return existing;
  }
  const current = pending.get(key);
  if (current) return current;
  // Keep first requests responsive during a catalog-wide cold start.
  if (pending.size >= maxJobs) return null;
  const task = new Promise<Buffer | null>(resolve => {
    queue.push(() => {
      void runThumbnail(input, edge).then(result => {
        if (result) remember(key, result);
        resolve(result);
      }, () => resolve(null)).finally(() => {
        active--;
        pending.delete(key);
        drain();
      });
    });
  });
  pending.set(key, task);
  drain();
  return task;
}
