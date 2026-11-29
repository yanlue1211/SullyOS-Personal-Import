import {beforeEach,expect,it,vi} from 'vitest';
import {DB,openDB} from './db';
import {putImageBlob,getBlobForRef} from './blobRef';
import {REF_SOURCE_STORES} from './blobGc';
import {inspectAllVoices,clearAllVoices} from './voiceCleanup';
beforeEach(async()=>{localStorage.clear();const db=await openDB();await new Promise<void>((resolve,reject)=>{const tx=db.transaction([...REF_SOURCE_STORES,'blob_assets'],'readwrite');for(const name of [...REF_SOURCE_STORES,'blob_assets'])tx.objectStore(name).clear();tx.oncomplete=()=>resolve();tx.onerror=()=>reject(tx.error);});});
it('clears disposable speech while preserving manual favorites, text, music and pictures',async()=>{
 const audio=new Blob(['voice'],{type:'audio/wav'});
 for(const id of ['tts_test','voice_favorite_audio_fav','companion-touch-voice:a:test'])await DB.saveAssetRaw(id,{blob:audio});
 await DB.saveAssetRaw('voice_msg_1',{blob:audio,originalText:'原文',spokenText:'口语',favorite:true});
 await DB.saveAssetRaw('voice_msg_2',{blob:audio,originalText:'未收藏原文',spokenText:'未收藏口语'});
 await DB.saveAssetRaw('voice_favorites_index_v1',{version:1,items:[{id:'fav',originalText:'收藏文字'}]});
 await DB.putBlobAsset('companion-startup-voice:a:legacy',audio);
 await DB.saveAssetRaw('yueqi:audio:clip','data:audio/wav;base64,dm9pY2U=');
 await DB.saveAssetRaw('yueqi:session:one',{id:'one',summary:'总结',turns:[{text:'夜话'}],clips:[{id:'clip',text:'故事文字',audioKey:'yueqi:audio:clip',audioBytes:5}]});
 await DB.saveAssetRaw('yueqi:bgm:music',audio);
 await DB.saveAssetRaw('song-music',audio);
 await DB.saveAssetRaw('character_config',{voiceId:'keep-model',voiceSpeed:1});
 const image=await putImageBlob(new Blob(['picture'],{type:'image/png'}));
 const refs=[];
 for(const role of ['user','assistant'] as const){const ref=await putImageBlob(audio);refs.push(ref);await DB.saveMessage({charId:'a',role,type:'audio',content:ref,metadata:{audioDescription:'识别文字',personalAudio:{transcript:'保留字幕',analysis:'轻声'}} as any});}
 const plan=await inspectAllVoices();expect(plan.recordings).toHaveLength(2);
 const result=await clearAllVoices(plan);expect(result.freedBytes).toBeGreaterThan(20);
 expect(await DB.getAssetRaw('tts_test')).toBeNull();
 expect((await DB.getAssetRaw('voice_favorite_audio_fav')).blob).toBeInstanceOf(Blob);
 expect((await DB.getAssetRaw('voice_msg_1')).blob).toBeInstanceOf(Blob);
 expect(await DB.getAssetRaw('voice_msg_2')).toEqual({originalText:'未收藏原文',spokenText:'未收藏口语'});
 expect(await DB.getBlobAsset('companion-startup-voice:a:legacy')).toBeNull();
 expect(await DB.getAssetRaw('yueqi:audio:clip')).toBeNull();
 expect((await DB.getAssetRaw('yueqi:session:one')).clips).toEqual([{id:'clip',text:'故事文字'}]);
 expect((await DB.getAssetRaw('voice_favorites_index_v1')).items[0].originalText).toBe('收藏文字');
 expect(await DB.getAssetRaw('song-music')).toBeInstanceOf(Blob);expect(await DB.getAssetRaw('yueqi:bgm:music')).toBeInstanceOf(Blob);
 expect(await getBlobForRef(image)).not.toBeNull();for(const ref of refs)expect(await getBlobForRef(ref)).toBeNull();
 for(const msg of await DB.getMessagesByCharId('a',true)){expect(msg.metadata.audioCleared).toBe(true);expect(msg.metadata.audioDescription).toBe('识别文字');}
 expect(await DB.getAssetRaw('character_config')).toEqual({voiceId:'keep-model',voiceSpeed:1});
 expect((await inspectAllVoices()).estimatedBytes).toBe(0);
});
it('protects a voice newly favorited after scan, and keeps legacy favorite audio in blob_assets',async()=>{
 const audio=new Blob(['fav-voice'],{type:'audio/wav'});
 await DB.saveAssetRaw('voice_msg_12',{blob:audio,originalText:'喜欢这句'});
 await DB.putBlobAsset('voice_favorite_audio_legacy',audio);
 const plan=await inspectAllVoices();
 await DB.saveAssetRaw('voice_msg_12',{blob:audio,originalText:'喜欢这句',favorite:true});
 await clearAllVoices(plan);
 expect((await DB.getAssetRaw('voice_msg_12')).blob).toBeInstanceOf(Blob);
 expect(await DB.getBlobAsset('voice_favorite_audio_legacy')).not.toBeNull();
});
it('retains a recording file if an unrelated song still references the same blob',async()=>{
 const ref=await putImageBlob(new Blob(['voice'],{type:'audio/wav'}));await DB.saveMessage({charId:'a',role:'user',type:'audio',content:ref});
 const db=await openDB();await new Promise<void>((resolve,reject)=>{const tx=db.transaction('songs','readwrite');tx.objectStore('songs').put({id:1,url:ref});tx.oncomplete=()=>resolve();tx.onerror=()=>reject(tx.error);});
 expect((await clearAllVoices(await inspectAllVoices())).retainedFiles).toBe(1);expect(await getBlobForRef(ref)).not.toBeNull();
});
it('clears legacy inline audio without deleting its transcript',async()=>{
 const id=await DB.saveMessage({charId:'a',role:'user',type:'audio',content:'data:audio/wav;base64,dm9pY2U=',metadata:{audioTranscript:'旧录音字幕'}});
 const plan=await inspectAllVoices();expect(plan.recordings).toHaveLength(1);
 await clearAllVoices(plan);const row=(await DB.getMessagesByCharId('a',true)).find(m=>m.id===id)!;
 expect(row.metadata.audioTranscript).toBe('旧录音字幕');expect(row.metadata.audioCleared).toBe(true);expect(row.content).not.toContain('data:');
});
it('reclaims abandoned recording blobs while keeping music referenced by another source',async()=>{
 const orphan=await putImageBlob(new Blob(['abandoned-voice'],{type:'audio/wav'}));
 const music=await putImageBlob(new Blob(['song'],{type:'audio/mpeg'}));
 await DB.saveAssetRaw('yueqi:bgm:local',{ref:music});
 await clearAllVoices(await inspectAllVoices());
 expect(await getBlobForRef(orphan)).toBeNull();expect(await getBlobForRef(music)).not.toBeNull();
});

it('bulk clearing voice recordings avoids per-blob full database scans and reports progress',async()=>{
 const audio=new Blob(['voice'],{type:'audio/wav'});
 const refs:string[]=[];
 for(let i=0;i<20;i++){
  const ref=await putImageBlob(audio);refs.push(ref);
  await DB.saveMessage({charId:'batch-voice',role:'user',type:'audio',content:ref});
 }
 const plan=await inspectAllVoices();
 const pageSpy=vi.spyOn(DB,'getStoreRowsPage');
 const progress:string[]=[];
 try{
  const result=await clearAllVoices(plan,label=>progress.push(label));
  expect(result.retainedFiles).toBe(0);
  expect(result.freedBytes).toBeGreaterThanOrEqual(20*audio.size);
  // One marked reference sweep, not one sweep for each voice.
  const messagePages=pageSpy.mock.calls.filter(([store])=>store==='messages').length;
  expect(messagePages).toBeLessThan(12);
  expect(progress.some(label=>label.includes('共享引用'))).toBe(true);
  for(const ref of refs)expect(await getBlobForRef(ref)).toBeNull();
  const messages=await DB.getMessagesByCharId('batch-voice',true);
  expect(messages).toHaveLength(20);
  expect(messages.every(m=>m.metadata.audioCleared)).toBe(true);
 }finally{
  pageSpy.mockRestore();
 }
});
it('clears shared message audio and pointers while keeping the separate favorite', async () => {
 const id = await DB.saveMessage({charId:'shared',role:'assistant',type:'text',content:'你好'});
 const message = (await DB.getMessageById(id))!;
 const blob = new Blob(['shared voice'],{type:'audio/wav'});
 await DB.saveMessageVoiceIfCurrent(message,{blob,originalText:'你好'},{key:'tts_0123456789abcdef'});
 await DB.saveAssetRaw('voice_favorite_audio_saved',{blob});
 expect((await DB.getMessageVoice(id))?.blob).toBeInstanceOf(Blob);
 await clearAllVoices(await inspectAllVoices());
 expect(await DB.getAssetRaw(`voice_msg_${id}`)).toEqual({originalText:'你好'});
 expect(await DB.getAssetRaw('tts_0123456789abcdef')).toBeNull();
 expect((await DB.getAssetRaw('voice_favorite_audio_saved')).blob).toBeInstanceOf(Blob);
 expect((await DB.getMessageById(id))?.content).toBe('你好');
});
