import {beforeEach, expect, it, vi} from "vitest";
import {DB,openDB} from "./db";
import * as S from "../features/yiyu/storage";
import * as M from "../features/yiyu/mediaRetention";
import {ownedMediaRange, MAX_OWNED_FILE_BYTES} from "../features/yiyu/mediaContract";
import {complete,YIYU_STORE,defaultDesign} from "../features/yiyu/schema";
import {exportBackup,restoreBackup} from "../features/yiyu/backup";
import {externalizeVoiceMessageBlob,restoreVoiceMessageBlobs,VOICE_BACKUP_MARKER} from "./voiceMessageBackup";
import {exportActivityTextAsset} from "./activityBackup";

const a="owned-test:a", b="owned-test:ab";
beforeEach(async()=>{
  const db=await openDB(),tx=db.transaction([YIYU_STORE,"characters","assets","messages"],"readwrite"),done=complete(tx);
  for(const key of [YIYU_STORE,"characters","assets","messages"])tx.objectStore(key).clear();
  for(const id of [a,b])tx.objectStore("characters").put({id,name:id});
  await done;
  for(const id of [a,b]){
    await S.connect(id);
    const draft=await S.saveDraft(id,defaultDesign);
    await S.publish(id,1,draft.at);
  }
});
async function photo(owner:string,requestId:string){
  const item=await S.leave(owner,{type:"photo",text:"原图的描述",requestId});
  const generation=(await S.getSpace(owner)).space!.generation;
  return {item,generation,key:M.ownedMediaKey(owner,item.id)};
}
it("专属原图与录音沿原ZIP二进制通道，纯文字只留item，补媒体不覆盖已有版本",async()=>{
  const {item,generation,key}=await photo(a,"photo");
  const bytes=new Blob(["synthetic-photo"],{type:"image/png"});
  await M.attachOwnedMedia(a,item.id,bytes,"description",item.text,generation);
  expect(await M.ownedMediaUsage(a)).toEqual({photo:bytes.size,voice:0,bytes:bytes.size});
  const row={id:key,data:await DB.getAssetRaw(key)};
  expect(exportActivityTextAsset(row)).toBeUndefined();
  const files=new Map<string,Blob>();
  externalizeVoiceMessageBlob(row,0,(path,blob)=>files.set(path,blob));
  expect(files.size).toBe(1);
  expect(row.data.blob[VOICE_BACKUP_MARKER]).toBe(true);
  const serialized=JSON.parse(JSON.stringify(row));
  await restoreVoiceMessageBlobs([serialized],async path=>new Uint8Array(await files.get(path)!.arrayBuffer()));
  expect(await serialized.data.blob.text()).toBe("synthetic-photo");
  const records=await exportBackup(await openDB());
  expect(JSON.stringify(records)).not.toContain("synthetic-photo");
  expect(await M.restoreOwnedMediaRows(await openDB(),[serialized])).toEqual({restored:0,skipped:1});
  const plan=await M.previewMediaCleanup(a,[item.id]);
  await M.clearOwnedMedia(plan);
  await restoreBackup(await openDB(),records);
  expect(await M.readOwnedMedia(a,item.id)).toBeUndefined();
  await DB.importFullData({collaborationBackupMode:"media_only",assets:[serialized]} as any);
  expect(await (await M.readOwnedMedia(a,item.id))!.text()).toBe("synthetic-photo");
  await expect(M.readOwnedMedia(b,item.id)).rejects.toThrow();
  await expect(restoreVoiceMessageBlobs([JSON.parse(JSON.stringify(row))],async()=>null)).rejects.toThrow();
  const invalid={...serialized,data:{...serialized.data,charId:b}};
  await expect(M.restoreOwnedMediaRows(await openDB(),[invalid])).rejects.toThrow();
  expect((await S.getItem(a,item.id)).text).toBe(item.text);
});
it("普通全量资源恢复只替换原资源，不删一隅自有副本；角色删除仅删精确命名空间",async()=>{
  const one=await photo(a,"one"),two=await photo(b,"two");
  const blob=new Blob(["image"],{type:"image/png"});
  await M.attachOwnedMedia(a,one.item.id,blob,"description",one.item.text,one.generation);
  await M.attachOwnedMedia(b,two.item.id,blob,"description",two.item.text,two.generation);
  await DB.saveAsset("ordinary-before","old");
  await DB.importFullData({assets:[{id:"ordinary-after",data:"new"}]} as any);
  const db=await openDB();
  expect(await DB.getAsset("ordinary-before")).toBeNull();
  expect(await DB.getAsset("ordinary-after")).toBe("new");
  expect(await M.readOwnedMedia(a,one.item.id)).toBeInstanceOf(Blob);
  expect(await M.readOwnedMedia(b,two.item.id)).toBeInstanceOf(Blob);
  const removal=db.transaction("assets","readwrite"),removed=complete(removal);
  removal.objectStore("assets").delete(ownedMediaRange(a));
  await removed;
  expect(await DB.getAssetRaw(one.key)).toBeNull();
  expect(await DB.getAssetRaw(two.key)).not.toBeNull();
  expect(await DB.getAsset("ordinary-after")).toBe("new");
});
it("同一件媒体并发只存一份，不可跨角色、覆盖、附无转写文件或过期空间",async()=>{
  const {item,generation}=await photo(a,"concurrent");
  const blob=new Blob(["photo"],{type:"image/png"});
  const outcomes=await Promise.allSettled([
    M.attachOwnedMedia(a,item.id,blob,"description",item.text,generation),
    M.attachOwnedMedia(a,item.id,blob,"description",item.text,generation),
  ]);
  expect(outcomes.filter(x=>x.status==="fulfilled")).toHaveLength(1);
  expect((await M.ownedMediaUsage(a)).bytes).toBe(blob.size);
  await expect(M.attachOwnedMedia(b,item.id,blob,"description",item.text,generation)).rejects.toThrow();
  const voice=await S.leave(a,{type:"voice",text:"已保存转写",requestId:"voice"});
  const audio=new Blob(["voice"],{type:"audio/mpeg"});
  await expect(M.attachOwnedMedia(a,voice.id,audio,"transcript","",generation)).rejects.toThrow();
  await M.attachOwnedMedia(a,voice.id,audio,"transcript",voice.text,generation);
  const oversized=new Blob([new Uint8Array(MAX_OWNED_FILE_BYTES+1)],{type:"image/png"});
  expect(()=>M.makeOwnedMedia(item,oversized,"description",item.text)).toThrow();
  const other=await photo(a,"late");
  await S.setEnabled(a,false);
  await expect(M.attachOwnedMedia(a,other.item.id,blob,"description",other.item.text,generation)).rejects.toThrow();
});

it("真实User照片原子留下、重复提交不重写、清理预览只包含当前角色真实副本",async()=>{
  const generation=(await S.getSpace(a)).space!.generation;
  const blob=new Blob([Uint8Array.from([137,80,78,71,13,10,26,10,1,2,3])],{type:"image/png"});
  const input={title:"照片",text:"实际描述",requestId:"host-photo",blob,generation};
  await expect(M.leaveOwnedPhoto(a,{...input,blob:new Blob(["wrong"],{type:"image/png"})})).rejects.toThrow("图片格式");
  expect((await S.list(a)).items).toHaveLength(0);
  const item=await M.leaveOwnedPhoto(a,input);
  expect(await M.leaveOwnedPhoto(a,input)).toEqual(item);
  expect((await S.list(a)).items).toHaveLength(1);
  expect((await M.readOwnedMedia(a,item.id))?.size).toBe(blob.size);
  expect((await DB.getMessagesByCharId(a,true)).every(m=>!m.content?.includes("实际描述"))).toBe(true);
  const page=await M.listOwnedMediaForCleanup(a);
  expect(page.items).toHaveLength(1);
  expect(page.items[0]).toMatchObject({itemId:item.id,bytes:blob.size,author:"user",title:"照片"});
  expect((await M.listOwnedMediaForCleanup(b)).items).toHaveLength(0);
  await S.favorite(a,item.id,true);
  const plan=await M.previewMediaCleanup(a,[item.id]);
  expect(await M.clearOwnedMedia(plan)).toMatchObject({deleted:1,bytes:blob.size});
  expect(await M.readOwnedMedia(a,item.id)).toBeUndefined();
  expect(await S.getItem(a,item.id)).toEqual(item);
  expect(await S.isFavorite(a,item.id)).toBe(true);
  expect((await M.listOwnedMediaForCleanup(a)).items).toHaveLength(0);
});
it("原图写入事务失败不留下虚假照片条目",async()=>{
  const generation=(await S.getSpace(a)).space!.generation;
  const blob=new Blob([Uint8Array.from([137,80,78,71,13,10,26,10])],{type:"image/png"});
  const original=IDBObjectStore.prototype.add;
  const spy=vi.spyOn(IDBObjectStore.prototype,"add").mockImplementation(function(this:IDBObjectStore,...args:Parameters<IDBObjectStore["add"]>){
    if(this.name==="assets"&&String(args[0]?.id).startsWith("yiyu-media:v1:"))throw Error("simulated disk failure");
    return original.apply(this,args);
  });
  try{
    await expect(M.leaveOwnedPhoto(a,{title:"",text:"描述",requestId:"fail",blob,generation})).rejects.toThrow("simulated disk failure");
    expect((await S.list(a)).items).toHaveLength(0);
    expect((await M.ownedMediaUsage(a)).bytes).toBe(0);
  }finally{spy.mockRestore()}
});


it("实际录音和转写原子保存，清理之后只保留转写，不重复写知情历史",async()=>{
  const {encodeWavFromFloat32}=await import("./speechToText");
  const generation=(await S.getSpace(a)).space!.generation;
  const wav=encodeWavFromFloat32(new Float32Array(16000),16000,16000);
  const input={title:"留言",text:"已取得的真实转写",blob:wav,generation,requestId:"recorded"};
  await expect(M.leaveRecordedVoice(a,{...input,text:""})).rejects.toThrow();
  await expect(M.leaveRecordedVoice(a,{...input,blob:new Blob(["not audio"],{type:"audio/wav"})})).rejects.toThrow();
  const item=await M.leaveRecordedVoice(a,input);
  expect(item).toMatchObject({type:"voice",author:"user",text:input.text});
  expect(await M.leaveRecordedVoice(a,input)).toEqual(item);
  expect((await M.readOwnedMedia(a,item.id))?.size).toBe(wav.size);
  const plan=await M.previewMediaCleanup(a,[item.id]);
  expect(await M.clearOwnedMedia(plan)).toMatchObject({deleted:1,bytes:wav.size});
  expect(await M.readOwnedMedia(a,item.id)).toBeUndefined();
  expect(await S.getItem(a,item.id)).toEqual(item);
  expect((await DB.getMessagesByCharId(a,true)).every(m=>!m.content?.includes(input.text))).toBe(true);
});
it("识图显式调用前先占用一隅额度，真实用量只读取提供方结果，失败不调用主对话",async()=>{
  const {describeImageWithVisionApi,VISION_API_TEST_IMAGE_DATA_URL}=await import("./visionApi");
  const {reserveMediaRequest}=await import("../features/yiyu/mediaRequests");
  const generation=(await S.getSpace(a)).space!.generation;
  await S.setLimit(a,1);
  const spy=vi.spyOn(globalThis,"fetch").mockResolvedValue(new Response(JSON.stringify({choices:[{message:{content:"白底紫色圆点"}}],usage:{prompt_tokens:20,completion_tokens:6,total_tokens:26}}),{headers:{"Content-Type":"application/json"}}));
  const config={enabled:true,baseUrl:"https://vision.invalid/v1",apiKey:"test-key",model:"vision-test"};
  let reserved:string|undefined;
  const onUsage=vi.fn();
  const options={charId:a,noRetry:true,onUsage,beforeRequest:async()=>{reserved=(await reserveMediaRequest(a,generation,config.model)).id}};
  try{
    expect(await describeImageWithVisionApi(VISION_API_TEST_IMAGE_DATA_URL,config,options)).toBe("白底紫色圆点");
    expect(spy).toHaveBeenCalledTimes(1);
    expect(reserved).toBeTruthy();
    expect(onUsage).toHaveBeenCalledWith(expect.objectContaining({total:26}));
    await expect(describeImageWithVisionApi(VISION_API_TEST_IMAGE_DATA_URL,config,options)).rejects.toThrow("额度");
    expect(spy).toHaveBeenCalledTimes(1);
    await expect(describeImageWithVisionApi(VISION_API_TEST_IMAGE_DATA_URL,{...config,enabled:false},options)).rejects.toThrow();
    expect(spy).toHaveBeenCalledTimes(1);
  }finally{spy.mockRestore()}
});


it("角色真实语音仅点播生成，清理后仍可用绑定音色重新生成，缓存命中不计费",async()=>{
  const {perform}=await import("../features/yiyu/activities");
  const {generateOwnedSpeech}=await import("../features/yiyu/voicePlayback");
  const {encodeWavFromFloat32}=await import("./speechToText");
  const {buildMiniMaxTtsPayload,buildMiniMaxTtsCacheKey,getMiniMaxParamVersion}=await import("./minimaxTts");
  const {saveCachedTts}=await import("./ttsCache");
  const char={...(await DB.getCharacter(a))!,voiceProfile:{voiceId:"bound-test-voice"}};
  const db=await openDB(),tx=db.transaction("characters","readwrite"),done=complete(tx);
  tx.objectStore("characters").put(char);await done;
  const api={ttsProvider:"minimax",minimaxApiKey:"test-dedicated",apiKey:"unused-main"} as any;
  const generation=(await S.getSpace(a)).space!.generation;
  const spoken="今天给你留几句话。";
  const before=await S.recentCalls(a);
  await perform(a,{action:"leave",items:[{type:"voice",text:spoken}]},"tts-leave",generation);
  const item=(await S.list(a)).items[0];
  expect(item).toMatchObject({author:"char",type:"voice",text:spoken});
  expect(await M.readOwnedMedia(a,item.id)).toBeUndefined();
  expect(await S.recentCalls(a)).toEqual(before);
  const wav=encodeWavFromFloat32(new Float32Array(16000),16000,16000);
  const hex=Array.from(new Uint8Array(await wav.arrayBuffer()),v=>v.toString(16).padStart(2,"0")).join("");
  const spy=vi.spyOn(globalThis,"fetch").mockImplementation(async (_url,init)=>{
    const body=JSON.parse(String(init?.body));
    expect(body.voice_setting.voice_id).toBe("bound-test-voice");
    expect(new Headers(init?.headers).get("Authorization")).toBe("Bearer test-dedicated");
    return new Response(JSON.stringify({data:{audio:hex},base_resp:{status_code:0}}),{headers:{"Content-Type":"application/json"}});
  });
  const signal=new AbortController().signal;
  try{
    await expect(generateOwnedSpeech(a,item.id,{...api,minimaxApiKey:""},signal)).rejects.toThrow("独立MiniMax");
    expect(spy).not.toHaveBeenCalled();
    const [first,second]=await Promise.all([generateOwnedSpeech(a,item.id,api,signal),generateOwnedSpeech(a,item.id,api,signal)]);
    expect(first.size).toBe(second.size);
    expect(spy).toHaveBeenCalledTimes(1);
    expect((await S.recentCalls(a)).filter(c=>c.status==="success")).toHaveLength(1);
    const original=await DB.getMessagesByCharId(a,true);
    await M.clearOwnedMedia(await M.previewMediaCleanup(a,[item.id]));
    expect(await M.readOwnedMedia(a,item.id)).toBeUndefined();
    expect(await S.getItem(a,item.id)).toEqual(item);
    const payload=buildMiniMaxTtsPayload(spoken,char.voiceProfile,{});
    const cacheKey=buildMiniMaxTtsCacheKey(payload,getMiniMaxParamVersion(char.voiceProfile));
    await saveCachedTts(cacheKey,wav);
    await generateOwnedSpeech(a,item.id,api,signal);
    expect(spy).toHaveBeenCalledTimes(1);
    expect((await S.recentCalls(a)).filter(c=>c.status==="success")).toHaveLength(1);
    await expect(generateOwnedSpeech(b,item.id,api,signal)).rejects.toThrow();
    expect(await DB.getMessagesByCharId(a,true)).toEqual(original);
    await M.clearOwnedMedia(await M.previewMediaCleanup(a,[item.id]));
    expect(await DB.getAssetRaw(cacheKey)).not.toBeNull();
  }finally{spy.mockRestore()}
});


it("音乐与独占媒体共存：同一额外调用硬限、备份引用及清理隔离",async()=>{
  vi.stubGlobal("window",{dispatchEvent:vi.fn()});
  const A=await import("../features/personal/songArchive/storage");
  const {prepareMusic}=await import("../features/yiyu/musicPreparation");
  const {commitMusicDecision,perform}=await import("../features/yiyu/activities");
  const {reserveMediaRequest}=await import("../features/yiyu/mediaRequests");
  const {getScheduleDateKey}=await import("./scheduleTime");
  const song={id:918230099,name:"联合回归歌曲",artists:"测试歌手",album:"测试版",albumPic:"",duration:90,fee:0};
  const generation=(await S.getSpace(a)).space!.generation;
  try{
    await DB.saveAsset("music-user-playlists",JSON.stringify([{id:"combined",title:"测试歌单",songs:[song]}]));
    await A.saveSongSoundRecord(song.id,JSON.stringify({songName:song.name,artists:song.artists,description:"测试材料：钢琴和人声",isTrial:false}));
    const prepared=await prepareMusic(a,generation,song.id,false);
    await commitMusicDecision(prepared,{songId:song.id,share:true,note:"听后留下的文字"},"combined-music");
    await perform(a,{action:"leave",items:[{type:"voice",text:"想说的话"}]},"combined-voice",generation);
    const image=new Blob([Uint8Array.from([137,80,78,71,13,10,26,10])],{type:"image/png"});
    const photo=await M.leaveOwnedPhoto(a,{title:"原图",text:"原图描述",requestId:"combined-photo",blob:image,generation});
    const items=(await S.list(a)).items;
    const music=items.find(i=>i.type==="music")!;
    const voice=items.find(i=>i.type==="voice")!;
    expect(music.music?.songId).toBe(song.id);
    expect(voice.text).toBe("想说的话");
    expect(items).toHaveLength(3);
    await S.favorite(a,photo.id,true);
    const before=await DB.getMessagesByCharId(a,true);
    const plan=await M.previewMediaCleanup(a,[photo.id,music.id,voice.id]);
    expect(plan.candidates.map(c=>c.itemId)).toEqual([photo.id]);
    const backup=await exportBackup(await openDB());
    const row={id:M.ownedMediaKey(a,photo.id),data:await DB.getAssetRaw(M.ownedMediaKey(a,photo.id))};
    await M.clearOwnedMedia(plan);
    expect(await M.readOwnedMedia(a,photo.id)).toBeUndefined();
    await restoreBackup(await openDB(),backup);
    await M.restoreOwnedMediaRows(await openDB(),[row]);
    expect((await M.readOwnedMedia(a,photo.id))?.size).toBe(image.size);
    expect(await S.getItem(a,music.id)).toEqual(music);
    expect(await S.getItem(a,voice.id)).toEqual(voice);
    expect(await S.isFavorite(a,photo.id)).toBe(true);
    expect(await DB.getMessagesByCharId(a,true)).toEqual(before);
    await S.setLimit(a,2);
    const day=getScheduleDateKey((await DB.getCharacter(a))!);
    const musicCall=await S.reserveCall(a,day,"space-test",generation,"combined-decision");
    await S.finishCall(a,musicCall.id,"success");
    const mediaCall=await reserveMediaRequest(a,generation,"vision-test");
    await S.finishCall(a,mediaCall.id,"success");
    await expect(reserveMediaRequest(a,generation,"vision-test")).rejects.toThrow("额度");
    await expect(S.reserveCall(a,day,"space-test",generation,"combined-second")).rejects.toThrow("额度");
  }finally{
    await A.deleteSongSoundRecord(song.id);
    vi.unstubAllGlobals();
  }
});

it('设置清理复核扫描后的收藏，保留识别文字和转写，按角色和类型隔离',async()=>{
 const {settingsMedia}=await import('../features/yiyu/settingsMedia');
 const generation=(await S.getSpace(a)).space!.generation;
 const blob=new Blob([Uint8Array.from([137,80,78,71,13,10,26,10,1,2,3])],{type:'image/png'});
 const image=await M.leaveOwnedPhoto(a,{generation,title:'照片',blob,text:'原图识别文字',requestId:'pic'});
 const {encodeWavFromFloat32}=await import('./speechToText');
 const voice=await M.leaveRecordedVoice(a,{generation,title:'录音',text:'转写',requestId:'voice',blob:encodeWavFromFloat32(new Float32Array(16000),16000,16000)});
 expect((await settingsMedia('photo',b)).bytes).toBe(0);
 for(const item of [image,voice]){
  const kind=item===image?'photo':'voice';
  const plan=await settingsMedia(kind);
  expect(plan.targets).toHaveLength(1);
  await S.favorite(a,item.id,true);
  expect((await settingsMedia(kind,undefined,plan)).bytes).toBe(0);
  expect((await settingsMedia(kind)).targets).toHaveLength(0);
  expect(await M.readOwnedMedia(a,item.id)).toBeDefined();
  await S.favorite(a,item.id,false);
  expect((await settingsMedia(kind,undefined,plan)).bytes).toBeGreaterThan(0);
  expect(await S.getItem(a,item.id)).toEqual(item);
 }
});
