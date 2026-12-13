import {openDB} from '../../utils/db';
import {OWNED_MEDIA_PREFIX,OWNED_MEDIA_END,validOwnedMediaRow,matchingMedia} from './mediaContract';
import {YIYU_STORE,complete,result,announceItems,type Item,type Space} from './schema';

type Target={key:string;generation:string;version:string;bytes:number};
type Kind='photo'|'voice';
export interface SettingsPlan{type:Kind;targets:Target[];bytes:number}
export async function settingsMedia(type:Kind,scope?:string,plan?:SettingsPlan){
 const db=await openDB();
 const tx=db.transaction(['assets',YIYU_STORE,'characters'],plan?'readwrite':'readonly');
 const done=complete(tx);void done.catch(()=>{});
 const assets=tx.objectStore('assets'),items=tx.objectStore(YIYU_STORE);
 const targets:Target[]=[],changed=new Set<string>();
 try{
 const planned=new Map(plan?.targets.map(t=>[t.key,t]));
 const keys=plan?[...planned.keys()]:await result(assets.getAllKeys(IDBKeyRange.bound(OWNED_MEDIA_PREFIX,OWNED_MEDIA_END,false,true)));
 for(const key of keys){
  if(typeof key!=='string'||!key.startsWith(OWNED_MEDIA_PREFIX))continue;
  const row=await result(assets.get(key));
  if(!validOwnedMediaRow(row)||row.data.type!==type||row.id!==key)continue;
  const {charId,itemId,version,blob}=row.data;
  if(scope&&scope!==charId)continue;
  const item=await result<Item|undefined>(items.get(itemId));
  if(!item||item.kind!=='item'||item.charId!==charId||!matchingMedia(item,row.data)||item.charCollected||item.pinned||item.wasPinned)continue;
  if(await result(items.getKey('favorite:'+itemId)))continue;
  const space=await result<Space|undefined>(items.get('space:'+charId));
  if(!space||!space.generation||!await result(tx.objectStore('characters').getKey(charId)))continue;
  const generation=space.generation,bytes=blob.size;
  if(plan){
   const prior=planned.get(key);
   if(type!==plan.type||prior?.generation!==generation||prior.version!==version||prior.bytes!==bytes)continue;
   await result(assets.delete(key));changed.add(charId);
  }
  targets.push({key,generation,version,bytes});
 }
 await done;
 }catch(e){try{tx.abort()}catch{}throw e}
 changed.forEach(announceItems);
 return {type,targets,bytes:targets.reduce((n,r)=>n+r.bytes,0)};
}
