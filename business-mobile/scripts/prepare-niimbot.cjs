// Prepare licensed NIIMBOT iOS files for the Business app. Never store vendor
// binaries or Drive credentials in the public Git repository.
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { execFileSync } = require("node:child_process");
const root = path.resolve(__dirname, "../..");
const mobile = path.join(root, "mobile");
const vendor = path.join(mobile, "vendor", "niimbot-ios", "SDK");
const source = path.join(mobile, "modules", "niimbot-printer");
const target = path.join(root, "business-mobile", "modules", "niimbot-printer");
const files = [
  ["Libs", "JCAPI.a", 9875736],
  ["Libs", "JCLPAPI.a", 3059872],
  ["Libs", "libSkiaRenderLibrary.a", 69470616],
  ["font", "FONT.json", 4728],
  ["font", "ZT001.ttf", 8261128],
  ["font", "ZT002.otf", 6567296],
];
const required = [
  "Libs/libJCAPI.a", "Libs/libJCLPAPI.a", "Libs/libSkiaRenderLibrary.a",
  "font/FONT.json", "font/ZT001.ttf", "font/ZT002.otf"
];
const validVendor = () => files.every(([folder, name, size]) => {
  const file = path.join(vendor, folder, name);
  return fs.existsSync(file) && fs.statSync(file).size === size;
});
const prepared = () => required.every(p => fs.existsSync(path.join(source, "ios", "NiimbotSDK", p)));
const b64url = v => Buffer.from(JSON.stringify(v)).toString("base64url");
async function fetchChecked(url, init, label) {
  const response = await fetch(url, { ...init, signal: AbortSignal.timeout(180000) });
  if (!response.ok) throw new Error(label + " HTTP " + response.status);
  return response;
}
async function downloadPrivateDrive() {
  const raw = process.env.NIIMBOT_DRIVE_SERVICE_ACCOUNT_JSON;
  const folderId = process.env.NIIMBOT_DRIVE_SDK_FOLDER_ID;
  if (!raw || !folderId) throw new Error("Missing NIIMBOT_DRIVE_SERVICE_ACCOUNT_JSON or NIIMBOT_DRIVE_SDK_FOLDER_ID. Configure the private SDK in Codemagic (business_niimbot group).");
  if (!/^[A-Za-z0-9_-]+$/.test(folderId)) throw new Error("Invalid SDK folder ID");
  let service;
  try { service = JSON.parse(raw); } catch { throw new Error("Invalid NIIMBOT Drive service account JSON"); }
  if (service.type !== "service_account" || !service.client_email || !service.private_key) throw new Error("Invalid NIIMBOT Drive service account key");
  const now = Math.floor(Date.now() / 1000);
  const claims = { iss: service.client_email, scope: "https://www.googleapis.com/auth/drive.readonly", aud: "https://oauth2.googleapis.com/token", iat: now, exp: now + 3600 };
  const input = b64url({ alg: "RS256", typ: "JWT" }) + "." + b64url(claims);
  const assertion = input + "." + crypto.sign("RSA-SHA256", Buffer.from(input), service.private_key).toString("base64url");
  const response = await fetchChecked("https://oauth2.googleapis.com/token", {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion }),
  }, "NIIMBOT Drive authentication");
  const token = (await response.json()).access_token;
  if (typeof token !== "string" || !token) throw new Error("Drive access token missing");
  const headers = { Authorization: "Bearer " + token };
  const query = async (parent, name) => {
    const params = new URLSearchParams({ q: "'" + parent + "' in parents and name = '" + name + "' and trashed = false", fields: "files(id,name,mimeType,size),nextPageToken", pageSize: "100" });
    const data = await (await fetchChecked("https://www.googleapis.com/drive/v3/files?" + params, { headers }, "Drive file lookup: " + name)).json();
    if (data.nextPageToken || !Array.isArray(data.files) || data.files.length !== 1) throw new Error("Expected exactly one private SDK item: " + name);
    return data.files[0];
  };
  const folders = {};
  for (const folder of ["Libs", "font"]) {
    const entry = await query(folderId, folder);
    if (entry.mimeType !== "application/vnd.google-apps.folder") throw new Error("Invalid SDK folder: " + folder);
    folders[folder] = entry.id;
  }
  for (const [folder, name, size] of files) {
    const entry = await query(folders[folder], name);
    if (Number(entry.size) !== size) throw new Error("Unexpected SDK file size: " + name);
    const res = await fetchChecked("https://www.googleapis.com/drive/v3/files/" + encodeURIComponent(entry.id) + "?alt=media", { headers }, "SDK download: " + name);
    const data = Buffer.from(await res.arrayBuffer());
    if (data.length !== size) throw new Error("Incomplete SDK file: " + name);
    const destination = path.join(vendor, folder, name);
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    fs.writeFileSync(destination, data, { mode: 0o600 });
    console.log("Verified private SDK file: " + name + " (" + size + " bytes)");
  }
}
async function main() {
  const external = process.env.NIIMBOT_IOS_SDK_DIR;
  if (external && path.resolve(external) !== vendor) {
    fs.mkdirSync(vendor, { recursive: true });
    fs.cpSync(path.resolve(external), vendor, { recursive: true });
  }
  if (!validVendor() && !prepared()) {
    if (process.env.NIIMBOT_DRIVE_SERVICE_ACCOUNT_JSON || process.env.NIIMBOT_DRIVE_SDK_FOLDER_ID || process.env.BUSINESS_REQUIRE_NIIMBOT === "1") {
      await downloadPrivateDrive();
    } else {
      fs.rmSync(target, { recursive: true, force: true });
      console.warn("Business NIIMBOT SDK missing. Native printing is not available in this build.");
      return;
    }
  }
  if (!validVendor() && !prepared()) throw new Error("NIIMBOT SDK validation failed");
  execFileSync(process.execPath, [path.join(mobile, "scripts", "prepare-niimbot-sdk.js")], { stdio: "inherit" });
  fs.rmSync(target, { recursive: true, force: true });
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.cpSync(source, target, { recursive: true });
  console.log("Business NIIMBOT iOS module prepared for Expo autolinking.");
}
main().catch(error => {
  console.error("NIIMBOT preparation failed:", error.message);
  process.exitCode = 1;
});
