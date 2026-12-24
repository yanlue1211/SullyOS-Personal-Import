import {hasRealCharDrawing} from "./doodle";
import type {Item} from "./schema";
/** UI only: the full original title and body remain in storage, backups and context. */
export function readableTitle(item:{type:string;title?:string;text:string}){
 const title=item.title||"";
 if(item.type!=="text"||!title)return title;
 const normalize=(s:string)=>s.trim().replace(/\s+/g," ");
 const prefix=normalize(title).replace(/(?:…+|\.{3,})$/,"").trim();
 return prefix&&normalize(item.text).startsWith(prefix)?"":title;
}

export function drawingPresentation(item:Item){
  if(!hasRealCharDrawing(item))return item;
  const {drawing,revisions,...rest}=item;
  // Keep legacy arrays for existing decoration scripts; real markup is never
  // passed to the theme. Full descriptions/versions remain in the original.
  return {...rest,title:"",text:item.caption||"",hasDrawing:true,
    ...(Array.isArray(drawing)?{drawing}:{})};
}
