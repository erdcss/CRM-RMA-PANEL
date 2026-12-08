import {promises as fs} from "node:fs";
import path from "node:path";
import {spawn} from "node:child_process";
import {pool} from "./db";
import {getUploadsDir} from "./image-storage";
import {ensurePrivateProductSchema} from "./b2b-private-products";
const MAX_INPUT=12*1024*1024,MAX_OUTPUT=5*1024*1024;
type Asset={link:string}|{bytes:Buffer;mime:string};
export function publicImageLink(value:string):string|null{
  try{const u=new URL(value);if(u.protocol!=="https:"||u.username||u.password||u.port||!u.hostname.includes(".")||/^(?:localhost|127\.|10\.|192\.168\.|169\.254\.|172\.(?:1[6-9]|2\d|3[01])\.)/i.test(u.hostname))return null;return u.href;}catch{return null;}
}
function mimeOf(b:Buffer):string|null{
  if(b.length>8&&b[0]===255&&b[1]===216&&b[2]===255)return "image/jpeg";
  if(b.length>8&&b.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])))return "image/png";
  if(b.length>12&&b.toString("ascii",0,4)==="RIFF"&&b.toString("ascii",8,12)==="WEBP")return "image/webp";
  if(b.length>6&&/^GIF8[79]a$/.test(b.toString("ascii",0,6)))return "image/gif";
  return null;
}
export async function resolveAsset(value:unknown):Promise<Asset|null>{
  if(typeof value!=="string"||!value.trim())return null;
  let v=value.trim();
  if(/^https:\/\/(?:admin|b2b)\.ecalisgan\.com\/uploads\//i.test(v))v=new URL(v).pathname;
  let bytes:Buffer;
  const data=/^data:image\/(?:jpeg|jpg|png|webp|gif);base64,([A-Za-z0-9+/=\r\n]+)$/i.exec(v);
  if(data){if(data[1].length>MAX_INPUT*1.4)return null;bytes=Buffer.from(data[1],"base64");}
  else if(/^\/uploads\/[A-Za-z0-9_-][A-Za-z0-9_.-]{0,180}$/.test(v)){
    const root=await fs.realpath(getUploadsDir());const file=await fs.realpath(path.join(root,path.basename(v))).catch(()=>null);
    if(!file||path.dirname(file)!==root)return null;
    const stat=await fs.stat(file);if(!stat.isFile()||stat.size>MAX_INPUT)return null;bytes=await fs.readFile(file);
  }else{const link=publicImageLink(v);return link?{link}:null;}
  const mime=mimeOf(bytes);return mime&&bytes.length<=MAX_INPUT?{bytes,mime}:null;
}
export async function productImageAsset(id:string):Promise<Asset|null>{
  await ensurePrivateProductSchema();
  const r=await pool!.query("SELECT image_data,images ->> 0 AS first_image,images ->> 1 AS second_image FROM b2b_products WHERE id::text=$1 AND is_active IS DISTINCT FROM FALSE AND assigned_customer_id IS NULL LIMIT 1",[id]);
  const row=r.rows[0];if(!row)return null;
  for(const candidate of [row.image_data,row.first_image,row.second_image]){const asset=await resolveAsset(candidate).catch(()=>null);if(asset)return asset;}
  return null;
}
async function toJpeg(bytes:Buffer):Promise<Buffer>{
  return new Promise((resolve,reject)=>{
    const child=spawn("ffmpeg",["-hide_banner","-loglevel","error","-nostdin","-protocol_whitelist","pipe","-i","pipe:0","-frames:v","1","-vf","scale=1600:1600:force_original_aspect_ratio=decrease","-f","image2pipe","-c:v","mjpeg","-q:v","3","pipe:1"],{stdio:["pipe","pipe","ignore"]});
    const chunks:Buffer[]=[];let total=0;const timer=setTimeout(()=>{child.kill("SIGKILL");reject(Error("image_timeout"));},10000);
    child.stdin.on("error",()=>{});child.stdout.on("data",(b:Buffer)=>{total+=b.length;if(total>MAX_OUTPUT){child.kill("SIGKILL");return;}chunks.push(b);});
    child.on("error",e=>{clearTimeout(timer);reject(e);});child.on("close",code=>{clearTimeout(timer);if(code!==0||!total||total>MAX_OUTPUT)reject(Error("image_conversion_failed"));else resolve(Buffer.concat(chunks));});child.stdin.end(bytes);
  });
}
export async function productImageHeader(asset:Asset,c:{token:string;sender:string;version:string}):Promise<{type:"image";image:{id:string}|{link:string}}>{
  if("link" in asset)return {type:"image",image:{link:asset.link}};
  const convert=asset.bytes.length>MAX_OUTPUT||!["image/jpeg","image/png"].includes(asset.mime);
  const bytes=convert?await toJpeg(asset.bytes):asset.bytes;const mime=convert?"image/jpeg":asset.mime;
  const form=new FormData();form.set("messaging_product","whatsapp");form.set("type",mime);form.set("file",new Blob([new Uint8Array(bytes)],{type:mime}),mime==="image/png"?"product.png":"product.jpg");
  const response=await fetch("https://graph.facebook.com/"+c.version+"/"+c.sender+"/media",{method:"POST",headers:{Authorization:"Bearer "+c.token},body:form,signal:AbortSignal.timeout(20000)});
  const data=await response.json().catch(()=>({})) as any;
  if(!response.ok||typeof data.id!=="string"||!/^\d+$/.test(data.id))throw Error("meta_media_http_"+response.status+"_error_"+String(data.error?.code??"unknown").slice(0,20));
  return {type:"image",image:{id:data.id}};
}
