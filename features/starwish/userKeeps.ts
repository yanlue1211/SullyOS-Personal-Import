import {DB,openDB} from '../../utils/db';
import {visible,type WishState} from './model';
import {stateKey,WISH_UPDATED} from './storage';
// Private, local presentation preference. Never sent in the shared authority snapshot or model context.
export const userKeepsKey=(charId:string)=>'starwish:user-kept:v1:'+charId;
export const keptKey=(bottleId:string,starId:string)=>JSON.stringify([bottleId,starId]);
function parse(raw:unknown):string[]{
 if(raw==null||raw==='')return [];
 const value=JSON.parse(String(raw));
 if(!Array.isArray(value)||value.some(v=>typeof v!=='string'))throw Error('我的珍藏存档无效，请保留备份');
 return value;
}
export async function readUserKeeps(charId:string){return parse(await DB.getAsset(userKeepsKey(charId)));}
export async function setUserKeep(charId:string,bottleId:string,starId:string,keep:boolean):Promise<string[]>{
 const db=await openDB();let next:string[]=[];
 await new Promise<void>((resolve,reject)=>{
  const tx=db.transaction(['assets','characters'],'readwrite');let failure:unknown;
  const fail=(error:unknown)=>{failure=error;try{tx.abort();}catch{}};
  tx.oncomplete=()=>resolve();tx.onerror=()=>reject(failure||tx.error);tx.onabort=()=>reject(failure||tx.error||Error('珍藏未保存'));
  const assets=tx.objectStore('assets'),owner=tx.objectStore('characters').get(charId);
  owner.onsuccess=()=>{if(!owner.result){fail(Error('角色已不存在'));return;}
   const state=assets.get(stateKey(charId));
   state.onsuccess=()=>{try{
    const value=JSON.parse(state.result?.data||'null') as WishState|null;
    const bottle=value?.charId===charId?value.bottles.find(b=>b.id===bottleId&&visible(b,'user')):undefined;
    if(!bottle?.stars.some(s=>s.id===starId&&!!s.openedAt))throw Error('只能珍藏已拆开的星星');
    const req=assets.get(userKeepsKey(charId));
    req.onsuccess=()=>{try{const keys=new Set(parse(req.result?.data)),key=keptKey(bottleId,starId);if(keep)keys.add(key);else keys.delete(key);next=[...keys];assets.put({id:userKeepsKey(charId),data:JSON.stringify(next)});}catch(e){fail(e);}};
   }catch(e){fail(e);}};
  };
 });
 if(typeof window!=='undefined')window.dispatchEvent(new CustomEvent(WISH_UPDATED,{detail:{charId}}));
 return next;
}
