/** UI only: the full original title and body remain in storage, backups and context. */
export function readableTitle(item:{type:string;title?:string;text:string}){
 const title=item.title||"";
 if(item.type!=="text"||!title)return title;
 const normalize=(s:string)=>s.trim().replace(/\s+/g," ");
 const prefix=normalize(title).replace(/(?:…+|\.{3,})$/,"").trim();
 return prefix&&normalize(item.text).startsWith(prefix)?"":title;
}
