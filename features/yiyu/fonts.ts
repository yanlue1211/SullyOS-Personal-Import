import casualUrl from "../../assets/fonts/yiyu-zcool-kuaile.ttf?url";
import roundedUrl from "../../assets/fonts/subtitle-rounded-bold.woff2?url";
import handwrittenUrl from "../../assets/fonts/yiyu-zhimang.woff2?url";
import type { Design } from "./schema";
import { listSavedFonts, readSavedFont } from "../../utils/fontLibrary";
import { finePenRange } from "./finePenRange";
import supplementUrl from "@fontpkg/ramega-zhang-qingping-yingbi-xingshu/瑞美加张清平行楷.ttf?url";
import penUrl from "../../assets/fonts/yiyu-pen.woff2?url";
import longUrl from "../../assets/fonts/yiyu-LongCang-Regular.woff2?url";
import yozaiUrl from "../../assets/fonts/yiyu-medium.woff2?url";
const bundled:Record<string,string>={YiyuFinePen:penUrl,YiyuLongCang:longUrl,YiyuYozai:yozaiUrl,YiyuHandwritten:handwrittenUrl,YiyuCasual:casualUrl,YiyuRounded:roundedUrl};
const MAX=12*1024*1024;
const known=/\b(?:YiyuFinePen|YiyuLongCang|YiyuYozai|YiyuHandwritten|YiyuCasual|YiyuRounded|YiyuSaved_[a-f0-9]{64})\b/g;
export function yiyuFontFamilies(design:Design){
 const code=[design.html,design.css,design.js].join("\n");
 return [...new Set(code.match(known)||[])].slice(0,2);
}
export async function describeYiyuFonts(){
 const rows=await listSavedFonts().catch(()=>[]);
 return "本地导入字体（仅名称与CSS别名，单份不超过12MiB；缺失会用系统字体兜底）："+JSON.stringify(rows.slice(0,12).map(f=>({name:f.name,alias:"YiyuSaved_"+f.id.slice("font_library_".length)})));
}
/** Only the host reads its own assets. The existing private MessagePort carries
 * bytes to the trusted iframe renderer, not to the untrusted theme worker. */
export async function deliverYiyuFonts(design:Design,port:MessagePort,signal:AbortSignal){
 let sentPen=false;
 for(const family of yiyuFontFamilies(design)){
  if(signal.aborted)return;
  try{
   let bytes:ArrayBuffer;let weight="400";
   if(bundled[family]){
    const response=await fetch(bundled[family],{signal});
    if(!response.ok)continue;
    const length=Number(response.headers.get("content-length"));
    if(length>MAX)continue;
    bytes=await response.arrayBuffer();
    if(family==="YiyuRounded")weight="700";
   }else{
    const saved=await readSavedFont("font_library_"+family.slice("YiyuSaved_".length));
    if(!saved||saved.base64.length>Math.ceil(MAX/3)*4)continue;
    const data=atob(saved.base64);bytes=new ArrayBuffer(data.length);
    const view=new Uint8Array(bytes);for(let n=0;n<data.length;n++)view[n]=data.charCodeAt(n);
   }
   if(signal.aborted||!bytes.byteLength||bytes.byteLength>MAX)continue;
   port.postMessage({fontData:{family,bytes,weight}},[bytes]);
   if(family==="YiyuFinePen")sentPen=true;
  }catch{/* Missing or invalid fonts fall back to the CSS stack, not a failed theme. */}
 }
 // Let both selected families paint before fetching this optional face.
 if(!sentPen||signal.aborted)return;
 try{
  const response=await fetch(supplementUrl,{signal});
  if(!response.ok||Number(response.headers.get("content-length"))>MAX)return;
  const bytes=await response.arrayBuffer();
  if(signal.aborted||!bytes.byteLength||bytes.byteLength>MAX)return;
  port.postMessage({finePenSupplement:{bytes,range:finePenRange}},[bytes]);
 }catch{/* The existing pen already covers all GB2312 characters. */}
}
