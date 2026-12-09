import type {APIConfig} from "../../types";
import {DB} from "../../utils/db";
import type {Call} from "./schema";
import {getScheduleDateKey} from "../../utils/scheduleTime";
import {describeImageWithVisionApi,isVisionApiReady} from "../../utils/visionApi";
import {getSpaceContext,reserveCall,finishCall} from "./storage";
import {checkPhotoHeader,ownedMediaUsage} from "./mediaRetention";
import {MAX_OWNED_ROLE_BYTES} from "./mediaContract";

export async function checkMediaAccess(charId:string,generation:string){
  const [char,space]=await Promise.all([DB.getCharacter(charId),getSpaceContext(charId)]);
  if(!char||!space||space.generation!==generation)throw Error("空间已变化，请重新打开");
  return char;
}
export async function reserveMediaRequest(charId:string,generation:string,model:string){
  const char=await checkMediaAccess(charId,generation);
  return reserveCall(charId,getScheduleDateKey(char),model,generation);
}
export async function preflightMediaBytes(charId:string,generation:string,bytes:number){
  await checkMediaAccess(charId,generation);
  if((await ownedMediaUsage(charId)).bytes+bytes>MAX_OWNED_ROLE_BYTES)throw Error("一隅媒体容量已满");
}
function dataUrl(blob:Blob):Promise<string>{
  return new Promise((resolve,reject)=>{
    const reader=new FileReader();
    reader.onload=()=>typeof reader.result==="string"?resolve(reader.result):reject(Error("读取图片失败"));
    reader.onerror=()=>reject(reader.error||Error("读取图片失败"));
    reader.readAsDataURL(blob);
  });
}
/** An explicit User action. Original bytes remain unchanged. No dialogue
 * fallback, no background request, no automatic retry or history write. */
export async function describePhoto(charId:string,generation:string,blob:Blob,api:APIConfig,signal:AbortSignal){
  await checkPhotoHeader(blob);
  if(blob.size>8*1024*1024)throw Error("识图请求限8 MB，原图仍可保存；也可手填描述");
  if(!isVisionApiReady(api.visionApi))throw Error("请先配置并开启原识图API");
  await preflightMediaBytes(charId,generation,blob.size);
  const image=await dataUrl(blob);
  let id:string|undefined,usage:Call["usage"];
  try{
    signal.throwIfAborted();
    const text=await describeImageWithVisionApi(image,api.visionApi,{
      charId,signal,noRetry:true,onUsage:value=>{usage=value},
      beforeRequest:async()=>{
        signal.throwIfAborted();
        const call=await reserveMediaRequest(charId,generation,api.visionApi!.model);
        id=call.id;
      },
    });
    if(id)await finishCall(charId,id,"success",undefined,usage);
    id=undefined;
    signal.throwIfAborted();
    await checkMediaAccess(charId,generation);
    return text;
  }catch(e){
    if(id)await finishCall(charId,id,"failed","照片识图未完成",usage).catch(()=>{});
    throw e;
  }
}
