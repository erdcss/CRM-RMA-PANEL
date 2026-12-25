import test from "node:test";
import assert from "node:assert/strict";
import {execFileSync,spawnSync} from "node:child_process";
import {finishWebp,getPublicProductThumbnail} from "./b2b-thumbnail";

test("the declared WebP size matches the file",()=>{
 const raw=Buffer.concat([Buffer.from("RIFF"),Buffer.alloc(4),Buffer.from("WEBPVP8 "),Buffer.alloc(40)]);
 assert.equal(finishWebp(raw)?.readUInt32LE(4),raw.length-8);
 assert.equal(finishWebp(Buffer.from("not an image, just some text")),null);
});
test("thumbnails above ffmpeg's pipe buffer stay readable",{skip:spawnSync("ffmpeg",["-version"]).status!==0},async()=>{
 // Noise compresses badly, so the 512 px thumbnail is well above 32 KB.
 const source=execFileSync("ffmpeg",["-loglevel","error","-f","lavfi","-i","nullsrc=s=900x900,geq=random(1)*255:128:128","-frames:v","1","-f","image2pipe","-c:v","png","pipe:1"],{maxBuffer:20_000_000});
 const thumbnail=await getPublicProductThumbnail(source);
 assert.ok(thumbnail&&thumbnail.length>32*1024);
 assert.equal(thumbnail.readUInt32LE(4),thumbnail.length-8);
});
