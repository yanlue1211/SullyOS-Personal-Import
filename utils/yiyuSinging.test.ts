import {it,beforeEach,expect,vi} from 'vitest';
import {openDB} from './db';
import {complete,YIYU_STORE,defaultDesign,result} from '../features/yiyu/schema';
import {excerpt,timeline,stamp,performanceChoice} from '../features/yiyu/performance';
import {validGuide,guideWave} from '../features/yiyu/guide';
import {prepare,submit,query,trial} from '../features/yiyu/singing';
import {connect,publish,saveDraft,transact,getItem,setEnabled} from '../features/yiyu/storage';
import {exportBackup,validateBackup} from '../features/yiyu/backup';
import {perform} from '../features/yiyu/activities';
const h=vi.hoisted(()=>({voice:vi.fn(),api:vi.fn(),file:vi.fn()}));
vi.mock('../features/songwriting/voiceClone',()=>({loadVoiceClone:h.voice}));
vi.mock('../features/songwriting/production',()=>({haimianCall:h.api}));
vi.mock('../features/songwriting/download',()=>({fetchSongFile:h.file}));
beforeEach(async()=>{
 vi.resetAllMocks();h.voice.mockResolvedValue({id:'42',state:'ready'});
 const db=await openDB(),tx=db.transaction([YIYU_STORE,'characters','messages','assets'],'readwrite'),done=complete(tx);
 for(const name of [YIYU_STORE,'characters','messages','assets'])tx.objectStore(name).clear();
 tx.objectStore('characters').put({id:'a',name:'角色A'});await done;
 await connect('a');const draft=await saveDraft('a',defaultDesign);await publish('a',1,draft.at);
 localStorage.setItem('songwriting:haimian-credentials:v1',JSON.stringify({token:'fake-token',cookie:'mock-cookie'}));
});
it('按时间轴选择完整乐句，可跨30秒，不猜末句',()=>{
 const lrc='[offset:100]\n[00:01.10][00:31.10]第一句\n[00:15.100]第二句\n[00:35.10]结尾';
 const rows=timeline(lrc);
 expect(excerpt(rows,1,3,40)).toEqual({start:1,end:35,lyrics:'第一句\n第二句\n第一句'});
 expect(excerpt(rows,2,3,40)).toMatchObject({start:15,end:35});
 expect(()=>excerpt(rows,4,4,40)).toThrow();
 expect(timeline('无时间戳')).toEqual([]);
});
it('只允许同一连续区间，可以跨段，不能拼句或把全曲当成清唱',async()=>{
 const rows=timeline('[00:02]主歌\n[00:05]\n[00:12]副歌甲\n[00:16]副歌乙\n[00:20]');
 const hash=await stamp(rows);
 const choose=(v:any,trial=false)=>performanceChoice(v,rows,hash,trial,'歌词');
 expect(choose({first:3,last:4})).toEqual({mode:'humming',first:3,last:4,stamp:hash});
 expect(excerpt(rows,3,4).lyrics).toBe('副歌甲\n副歌乙');
 expect(choose('cover')).toEqual({mode:'cover'});
 for(const v of [[1,3],{first:1,last:2},{first:3,last:3,lyrics:'拼接'},{first:3,last:2}])expect(()=>choose(v)).toThrow();
 expect(()=>choose('cover',true)).toThrow();
 expect(()=>excerpt(timeline('[00:01]甲\n[00:04]乙\n[00:09]'),1,2)).toThrow();
 expect(excerpt(rows,1,3).lyrics).toBe('主歌\n副歌甲');
 const linked=timeline('[00:01]如果明天有空，\n[Chorus]\n[00:04]就一起去看海。\n[00:08]下一句');
 for(const i of [1,2])expect(excerpt(linked,i,i)).toEqual({start:1,end:8,lyrics:'如果明天有空，\n就一起去看海。'});
 expect(()=>excerpt(linked,1,2,6)).toThrow();
 expect(()=>excerpt(linked.slice(0,2),1,1)).toThrow();
 expect(timeline('[00:01]甲\n[00:01]乙')).toEqual([]);
 const synced=timeline('甲\n乙\n丙',{lyricTimingMode:'synced',lyricLineTimings:[1,4,7]});
 expect(excerpt(synced,1,2)).toEqual({start:1,end:7,lyrics:'甲\n乙'});
});
it('音轨格式、最长时长和延音检查',async()=>{
 const wav=guideWave('12345'.repeat(20)),v=new DataView(await wav.arrayBuffer());
 expect(wav.size).toBe(2880044);
 expect([v.getUint16(20,true),v.getUint16(22,true),v.getUint32(24,true),v.getUint16(34,true)]).toEqual([1,1,48000,16]);
 for(const s of ['0---2345','00000000','1'.repeat(1001),'12345678'])expect(validGuide(s)).toBe(false);
});
it('专属音色、确认和当日预占，刷新后可查原任务',async()=>{
 await perform('a',{action:'leave',items:[{type:'singing',...trial}]},'s');
 const item=await transact('a',false,async s=>(await result<any[]>(s.getAll())).find(x=>x.kind==='item'));
 const sample=await prepare('a',item.id);
 expect(sample.score).toBe(trial.score);
 await expect(submit(sample,false)).rejects.toThrow('未确认');
 expect(h.api).not.toHaveBeenCalled();
 h.api.mockResolvedValueOnce({songTaskId:'song1',deductedCredit:5}).mockResolvedValueOnce({state:'complete'});
 h.file.mockResolvedValueOnce({blob:new Blob(['fake']),extension:'mp3'});
 const results=await Promise.allSettled([submit(sample,true),submit(sample,true)]);
 expect(results.filter(x=>x.status==='fulfilled')).toHaveLength(1);
 expect(h.api).toHaveBeenCalledTimes(1);
 expect(h.api.mock.calls[0][2]).toMatchObject({voiceId:'42',prompt:expect.stringContaining('清唱'),confirmUpload:true,confirmSpend:true,lyrics:trial.text});
 const sentPrompt=h.api.mock.calls[0][2].prompt;
 for(const term of ['日常清唱','干声','极轻微的自然空间混响','不使用明显混音','和声','不添加伴奏','自然音域','性别或音域','移调或调整八度','不模仿原唱声线','不改词','最后一句就结束','电子导唱仅标示人声'])expect(sentPrompt).toContain(term);
 expect(sentPrompt.length).toBeLessThan(2000);
 expect((await getItem('a',item.id)).singingTask).toBe('song1');
 expect((await query('song1'))?.extension).toBe('mp3');
 expect(h.api.mock.calls.map(x=>x[0])).toEqual(['/music/reference-sing','/music/original-status']);
 const rows=validateBackup(await exportBackup(await openDB()));
 expect(JSON.stringify(rows)).not.toMatch(/fake-token|mock-cookie|audioBase64/);
});
it('不回退音色，不执行关闭空间的请求，超时后不重复生成',async()=>{
 h.voice.mockResolvedValueOnce(null);await expect(prepare('a')).rejects.toThrow('音色');
 const sample=await prepare('a');
 h.voice.mockResolvedValueOnce({state:'ready',id:'73'});
 await expect(submit(sample,true)).rejects.toThrow('音色');
 h.api.mockRejectedValueOnce(Error('timeout'));
 await expect(submit(sample,true)).rejects.toThrow('timeout');
 await expect(submit(sample,true)).rejects.toThrow('今天');
 await setEnabled('a',false);await expect(submit(sample,true)).rejects.toThrow('变化');
 expect(h.api).toHaveBeenCalledTimes(1);
});
it('从完整音迹解码并只编码所选乐句',async()=>{
 vi.doMock('../features/yiyu/musicPlayback',()=>({loadMusicArchive:async()=>({isTrial:false}),loadMusicPlayback:async()=>({url:'blob:test'})}));
 vi.doMock('../context/MusicContext',()=>({loadMusicCfgStandalone:()=>({}),musicApi:{lyric:async()=>({lrc:{lyric:'[00:01]甲\n[00:05]乙\n[00:10]丙'}})}}));
 vi.doMock('./shareExport',()=>({fetchBlobForShare:async()=>new Blob(['music'])}));
 const start=vi.fn();
 vi.stubGlobal('OfflineAudioContext',class {
   constructor(_:number,public frames:number){}
   async decodeAudioData(){return {duration:45}}
   createBufferSource(){return {connect(){},start}}
   async startRendering(){return {getChannelData:()=>new Float32Array(this.frames)}}
 });
 try{
   await transact('a',true,async s=>{s.put({id:'clip',kind:'item',author:'char',charId:'a',type:'music',music:{source:'netease',songId:42}})});
   const clip=await prepare('a','clip',3);
   expect(start).toHaveBeenCalledWith(0,5,5);
   expect(clip.lyrics).toBe('乙');
   expect(clip.blob.size).toBe(480044);
   const mark=await stamp(timeline('[00:01]甲\n[00:05]乙\n[00:10]丙'));
   const choose=(stamp:string)=>transact('a',true,async s=>{s.put({id:'picked',kind:'item',author:'char',charId:'a',type:'music',music:{source:'netease',songId:42},performance:{mode:'humming',first:1,last:2,stamp}})});
   await choose(mark);
   expect(await prepare('a','picked',39)).toMatchObject({lyrics:'甲\n乙',start:1,end:10});
   await choose('0'.repeat(64));
   await expect(prepare('a','picked')).rejects.toThrow('时间轴已变化');
   expect(start).toHaveBeenCalledTimes(2);
 }finally{vi.unstubAllGlobals();vi.doUnmock('../features/yiyu/musicPlayback');vi.doUnmock('../context/MusicContext');vi.doUnmock('./shareExport')}
});
it('整曲用二进制，五分钟边界和原始歌词可用',async()=>{
 const {referenceBody}=await import('../features/yiyu/singing');
 expect(validGuide('1')).toBe(true);
 expect(validGuide('12345'.repeat(200))).toBe(true);
 expect(validGuide('1'.repeat(1001))).toBe(false);
 const clip=new Blob([new Uint8Array(28800044)]);
 vi.stubGlobal('fetch',async()=>Response.json({binary:1}));
 try{
   const body=await referenceBody(clip,{lyrics:'你好'}) as Blob;
   const n=new DataView(await body.slice(0,4).arrayBuffer()).getUint32(0);
   expect(JSON.parse(await body.slice(4,4+n).text())).toMatchObject({lyrics:'你好',confirmUpload:true,confirmSpend:true});
   expect(body.size).toBe(clip.size+n+4);
   await expect(referenceBody(new Blob([clip,'x']),{})).rejects.toThrow('5分钟');
 }finally{vi.unstubAllGlobals()}
});
it('翻唱只存任务，拒绝重发，清理记录不触碰原曲',async()=>{
 const {cover,takes,forget,plainLyrics}=await import('../features/songwriting/cover');
 expect(plainLyrics('[ar:test]\n[00:01.01]歌词')).toBe('歌词');
 const args=[{id:32,name:'歌'} as any,{id:'a',name:'角色'},guideWave('1234'),'歌词'] as const;
 h.api.mockResolvedValueOnce({songTaskId:'cover123'});
 await cover(...args);
 await expect(cover(...args)).rejects.toThrow('已有翻唱');
 expect(h.api).toHaveBeenCalledTimes(1);
 expect(h.api.mock.calls[0][2].prompt).toContain('伴奏');
 const row=takes().find(t=>t.id==='cover123')!;
 expect(JSON.stringify(row)).not.toMatch(/audioBase64|歌词|fake-token|mock-cookie/);
 await forget(row);
 expect(takes()).not.toContainEqual(row);
});

it('整首走伴奏翻唱，忽略播放位置；只提交一次，试听版不提交',async()=>{
 const loadMusicArchive=vi.fn().mockResolvedValueOnce({isTrial:true}).mockResolvedValue({isTrial:false});
 vi.doMock('../features/yiyu/musicPlayback',()=>({loadMusicArchive,loadMusicPlayback:vi.fn()}));
 vi.doMock('../features/songwriting/cover',()=>({coverPrompt:'保留原曲伴奏',coverSource:async()=>({lyrics:'完整歌词',blob:guideWave('1234'),duration:1.2})}));
 try{
   await transact('a',true,async s=>{s.put({id:'full',kind:'item',author:'char',charId:'a',title:'曲目',type:'music',music:{source:'netease',songId:42},performance:{mode:'cover'}})});
   await expect(prepare('a','full')).rejects.toThrow('完整音迹');
   const clip=await prepare('a','full',98);
   expect(clip).toMatchObject({cover:true,start:0,lyrics:'完整歌词'});
   h.api.mockResolvedValueOnce({songTaskId:'covered'});
   await submit(clip,true);
   expect(h.api.mock.calls[0][2]).toMatchObject({prompt:'保留原曲伴奏',lyrics:'完整歌词'});
   expect(h.api).toHaveBeenCalledTimes(1);
 }finally{vi.doUnmock('../features/yiyu/musicPlayback');vi.doUnmock('../features/songwriting/cover')}
});
it('作品点播只生成一次，清理后重新取回不扣费',async()=>{
 const {playCard}=await import('../features/yiyu/cardPlayback');
 await perform('a',{action:'leave',items:[{type:'singing',...trial}]},'direct');
 const item=await transact('a',false,async s=>(await result<any[]>(s.getAll())).find(x=>x.kind==='item'));
 h.api.mockResolvedValueOnce({songTaskId:'take'}).mockResolvedValue({state:'complete'});
 h.file.mockResolvedValue({blob:new Blob(['sound'])});
 const ids:string[]=[];
 const run=()=>playCard(item,()=>true,()=>{},id=>ids.push(id));
 for(let i=0;i<2;i++)URL.revokeObjectURL((await run()).url);
 expect(ids).toEqual(['take','take']);
 expect(h.api.mock.calls.map(c=>c[0])).toEqual(['/music/reference-sing','/music/original-status','/music/original-status']);
 expect(h.file).toHaveBeenCalledTimes(2);
 expect(h.api.mock.calls.slice(1).map(c=>c[2].recover)).toEqual([false,true]);
 h.api.mockResolvedValueOnce({state:"processing"});
 await expect(run()).rejects.toThrow("已保留原任务");
 expect(h.api).toHaveBeenCalledTimes(4);
});
it('普通分享只取原曲，不提交演唱',async()=>{
 const {playCard}=await import('../features/yiyu/cardPlayback');
 const loadMusicPlayback=vi.fn().mockResolvedValue({url:'https://example.invalid/original',revoke:false});
 vi.doMock('../features/yiyu/musicPlayback',()=>({loadMusicPlayback}));
 try{
   await transact('a',true,async s=>{s.put({id:'normal',kind:'item',author:'char',charId:'a',type:'music',music:{source:'netease',songId:42}})});
   const item=await getItem('a','normal');
   expect((await playCard(item,()=>true,()=>{},()=>{})).revoke).toBe(false);
   expect(loadMusicPlayback).toHaveBeenCalledWith('a','normal');
   expect(h.api).not.toHaveBeenCalled();
 }finally{vi.doUnmock('../features/yiyu/musicPlayback')}
});
