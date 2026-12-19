import {beforeEach,it,expect} from 'vitest';
import {DB,openDB} from './db';
import {putImageBlob,getBlobForRef} from './blobRef';
import {scanSpace,releaseSelected,actionable} from './spaceReview';
import {transactionDone} from '../features/workroom/schema';
beforeEach(async()=>{
 const db=await openDB(), tx=db.transaction(['assets','messages','blob_assets'],'readwrite');
 for(const name of tx.objectStoreNames)tx.objectStore(name).clear();
 await transactionDone(tx);
});
const key='tts_0123456789abcdef',audio=new Blob(['voice'],{type:'audio/wav'}),scan=()=>scanSpace(()=>{},'语音');
it.each(['ok','favorite','changed','shared'])('rechecks TTS at commit and keeps transcript: %s',async mode=>{
 await DB.saveAssetRaw(key,{blob:audio});
 await DB.saveAssetRaw('voice_msg_8',{audioKey:key,originalText:'原文'});
 const rows=await scan();
 expect(rows.filter(actionable)).toHaveLength(1);
 if(mode==='favorite')await DB.saveAssetRaw('voice_favorites_index_v1',{items:[{source:'chat',sourceKey:'8'}]});
 if(mode==='changed')await DB.saveAssetRaw(key,{blob:new Blob(['other'],{type:'audio/wav'})});
 if(mode==='shared')await DB.saveAssetRaw('voice_msg_9',{audioKey:key,originalText:'新引用'});
 expect(await releaseSelected(rows,()=>{})).toBe(mode==='ok'?audio.size:0);
 expect((await DB.getAssetRaw('voice_msg_8')).originalText).toBe('原文');
 expect(!!await DB.getAssetRaw(key)).toBe(mode!=='ok');
});
it('recordings keep the original and reuse matching audio only',async()=>{
 const ids=[];
 for(const blob of [audio,audio,new Blob(['unique'],{type:'audio/wav'})]){
  const ref=await putImageBlob(blob);
  ids.push(await DB.saveMessage({role:'user',type:'audio',charId:'a',content:ref}));
 }
 const rows=await scan();
 expect(rows.filter(actionable)).toHaveLength(1);
 await releaseSelected(rows,()=>{});
 const refs=await Promise.all(ids.map(async id=>(await DB.getMessageById(id))!.content));
 expect(refs[0]).toBe(refs[1]);expect(refs[0]).not.toBe(refs[2]);
 for(const ref of refs)expect(await getBlobForRef(ref)).toBeTruthy();
});
