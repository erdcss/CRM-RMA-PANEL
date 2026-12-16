// Orders may contain an absolute snapshot image or a relative marketplace media path.
export function orderImageUri(value: unknown, origin="https://admin.ecalisgan.com"): string | null {
  if(typeof value!=="string"||!value.trim())return null;
  const image=value.trim();
  if(/^data:image\/(?:png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(image))return image;
  try{
    if(image.startsWith("//"))return null;
    if(!image.startsWith("/")&&!/^https?:\/\//i.test(image))return null;
    const url=new URL(image,origin);
    return url.protocol==="https:"||url.protocol==="http:"?url.toString():null;
  }catch{return null;}
}
