import {readOwnedMedia} from "./mediaRetention";
/** Display-only thumbnail, never stored, sent to a model, or used to replace the original. */
export async function readPhotoPreview(charId:string,itemId:string):Promise<string|undefined>{
  const blob=await readOwnedMedia(charId,itemId);
  if(!blob||!/^image\//i.test(blob.type))return;
  const url=URL.createObjectURL(blob);
  try{
    const image=new Image();
    await new Promise<void>((resolve,reject)=>{
      const timer=setTimeout(()=>reject(Error("图片读取超时")),10000);
      image.onload=()=>{clearTimeout(timer);resolve()};
      image.onerror=()=>{clearTimeout(timer);reject(Error("图片无法显示"))};
      image.src=url;
    });
    const w=image.naturalWidth,h=image.naturalHeight;
    if(!w||!h||w*h>64000000)return;
    const scale=Math.min(1,320/Math.max(w,h));
    const canvas=document.createElement("canvas");
    canvas.width=Math.max(1,Math.round(w*scale));canvas.height=Math.max(1,Math.round(h*scale));
    const ctx=canvas.getContext("2d");if(!ctx)return;
    ctx.fillStyle="#fff";ctx.fillRect(0,0,canvas.width,canvas.height);
    ctx.drawImage(image,0,0,canvas.width,canvas.height);
    const data=canvas.toDataURL("image/jpeg",.82);
    return /^data:image\/jpeg;base64,/.test(data)&&data.length<=200000?data:undefined;
  }finally{URL.revokeObjectURL(url)}
}
