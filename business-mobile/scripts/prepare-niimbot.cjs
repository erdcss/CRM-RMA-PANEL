// Prepare the existing, licensed iOS NIIMBOT bridge for Business without
// redistributing vendor binaries or enabling it in Android builds.
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const root = path.resolve(__dirname, "../..");
const mobile = path.join(root, "mobile");
const vendor = path.join(mobile, "vendor", "niimbot-ios", "SDK");
const source = path.join(mobile, "modules", "niimbot-printer");
const target = path.join(root, "business-mobile", "modules", "niimbot-printer");
const external = process.env.NIIMBOT_IOS_SDK_DIR;
if (external && path.resolve(external) !== vendor) {
  fs.mkdirSync(vendor, { recursive: true });
  fs.cpSync(path.resolve(external), vendor, { recursive: true });
}
const required = [
  "Libs/libJCAPI.a", "Libs/libJCLPAPI.a", "Libs/libSkiaRenderLibrary.a",
  "font/FONT.json", "font/ZT001.ttf", "font/ZT002.otf"
];
const prepared = required.every(p => fs.existsSync(path.join(source, "ios", "NiimbotSDK", p)));
if (!fs.existsSync(vendor) && !prepared) {
  fs.rmSync(target, { recursive: true, force: true });
  const message = "Business NIIMBOT SDK missing. Native printing is not available in this build.";
  if (process.env.BUSINESS_REQUIRE_NIIMBOT === "1") throw new Error(message);
  console.warn(message);
  process.exit(0);
}
execFileSync(process.execPath, [path.join(mobile, "scripts", "prepare-niimbot-sdk.js")], { stdio: "inherit" });
fs.rmSync(target, { recursive: true, force: true });
fs.mkdirSync(path.dirname(target), { recursive: true });
fs.cpSync(source, target, { recursive: true });
console.log("Business NIIMBOT iOS module prepared for Expo autolinking.");
