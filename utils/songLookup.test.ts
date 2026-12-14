import {afterEach,expect,it,vi} from 'vitest';
import {DB} from './db';
import {musicApi} from '../context/MusicContext';
import * as music from '../context/MusicContext';
import * as listening from './songListening';
import {getSongSoundRecord,saveSongSoundRecord} from '../features/personal/songArchive/storage';
import {lookupSongForChat,parseSongLookupDirective,setSongLookupEnabled,songLookupEnabled,songLookupReplyText} from '../features/personal/songArchive/lookup';
import {computeStreamPreviewBubbles} from './streamPreview';
afterEach(async()=>{vi.restoreAllMocks();await setSongLookupEnabled(false);});
it('only parses one completed lookup; no repeated action or speculative preview',()=>{
 expect(parseSongLookupDirective('先找一下 [[SONG_LOOKUP:歌 | 歌手]]')).toMatchObject({requested:true,query:'歌 | 歌手',text:'先找一下'});
 expect(parseSongLookupDirective('[[SONG_LOOKUP:歌]][[SONG_LOOKUP:另一首]]').query).toBeUndefined();
 expect(parseSongLookupDirective('[[SONG_LOOKUP:歌').query).toBeUndefined();
 expect(parseSongLookupDirective('<心声>[[SONG_LOOKUP:歌]]</心声>').query).toBeUndefined();
 expect(songLookupReplyText('好听。[[SONG_LOOKUP:另一首]][[LISTEN_SONG:另一首]]')).toBe('好听。');
 expect(computeStreamPreviewBubbles('先找一下\n[[SONG_LOOKUP:歌]]')).toEqual([]);
});
it('off by default and never searches while disabled',async()=>{
 await setSongLookupEnabled(false);
 const search=vi.spyOn(musicApi,'search');
 expect(await songLookupEnabled()).toBe(false);
 expect((await lookupSongForChat('未知歌','disabled')).status).toBe('unavailable');
 expect(search).not.toHaveBeenCalled();
});
it('preserves manually edited shared archive; card is durable and deduplicated before summarization',async()=>{
 await setSongLookupEnabled(true);
 const id=9123401,charId='lookup-reuse';
 await DB.saveCharacter({id:charId,name:'角色'} as any);
 await saveSongSoundRecord(id,JSON.stringify({songName:'音迹已有测试曲',artists:'指定歌手',description:'手改声音档案',isTrial:false}),{updatedBy:'user'});
 const search=vi.spyOn(musicApi,'search'),analysis=vi.spyOn(listening,'getOrAnalyzeSongSound');
 const a=await lookupSongForChat('音迹已有测试曲 | 指定歌手',charId),b=await lookupSongForChat('音迹已有测试曲 | 指定歌手',charId);
 expect(a.status).toBe('found');expect(a.content).toContain('手改声音档案');expect(a.cardId).toBe(b.cardId);
 expect((await DB.getMessagesByCharId(charId,true)).filter(m=>m.metadata?.source==='song-archive-recall')).toHaveLength(1);
 expect((await getSongSoundRecord(id))?.updatedBy).toBe('user');expect(search).not.toHaveBeenCalled();expect(analysis).not.toHaveBeenCalled();
});
it('searches exact requested singer, reuses shared analysis, and labels preview audio honestly',async()=>{
 await setSongLookupEnabled(true);
 const charId='lookup-new',id=9123402;await DB.saveCharacter({id:charId,name:'角色'} as any);
 vi.spyOn(music,'loadLocalAlbumStandalone').mockReturnValue([]);
 const search=vi.spyOn(musicApi,'search').mockResolvedValue({result:{songs:[{id:1,name:'同名检索测试曲',ar:[{name:'其他歌手'}]},{id,name:'同名检索测试曲',ar:[{name:'目标歌手'}]}]}});
 vi.spyOn(listening,'isSongListeningAvailable').mockReturnValue(true);
 const analysis=vi.spyOn(listening,'getOrAnalyzeSongSound').mockImplementation(async(song,_force,before)=>{
  await before?.();const value=JSON.stringify({songName:song.name,artists:song.artists,description:'试听声音描述',isTrial:true});await saveSongSoundRecord(song.id,value);return value;
 });
 const ambiguous=await lookupSongForChat('同名检索测试曲',charId);
 expect(ambiguous.status).toBe('ambiguous');expect(ambiguous.content).toContain('其他歌手');expect(ambiguous.content).toContain('目标歌手');expect(ambiguous.content).toContain('2 组不同演唱者');expect(analysis).not.toHaveBeenCalled();
 const found=await lookupSongForChat('同名检索测试曲 | 目标歌手',charId);
 expect(found.status).toBe('found');expect(found.content).toContain('试听片段');expect(analysis).toHaveBeenCalledTimes(1);expect(analysis.mock.calls[0][0].id).toBe(id);
 expect((await lookupSongForChat('同名检索测试曲 | 目标歌手',charId)).status).toBe('found');expect(analysis).toHaveBeenCalledTimes(1);expect(search).toHaveBeenCalledTimes(2);
});
it('uses imported link song before network, and failures create no false card',async()=>{
 await setSongLookupEnabled(true);const charId='lookup-local';await DB.saveCharacter({id:charId,name:'角色'} as any);
 vi.spyOn(music,'loadLocalAlbumStandalone').mockReturnValue([{id:-9123403,name:'直链测试曲',artists:'歌手',album:'',albumPic:'',duration:10,fee:0,local:true,remoteAudioUrl:'https://example.invalid/song.mp3'}] as any);
 vi.spyOn(listening,'isSongListeningAvailable').mockReturnValue(true);
 const search=vi.spyOn(musicApi,'search'),analysis=vi.spyOn(listening,'getOrAnalyzeSongSound').mockRejectedValue(Error('network'));
 expect((await lookupSongForChat('直链测试曲 | 歌手',charId)).status).toBe('failed');expect(analysis.mock.calls[0][0]).toMatchObject({id:-9123403,remoteAudioUrl:'https://example.invalid/song.mp3'});
 expect(search).not.toHaveBeenCalled();expect(await DB.getMessagesByCharId(charId,true)).toHaveLength(0);
});

it('selects own version from real candidates even when a cover is already archived; only chosen song is analyzed',async()=>{
 await setSongLookupEnabled(true);
 const charId='lookup-own-version',ownId=9123490,coverId=9123491;
 await saveSongSoundRecord(coverId,JSON.stringify({songName:'自己的测试歌',artists:'翻唱歌手',description:'翻唱声音',isTrial:false}));
 vi.spyOn(music,'loadLocalAlbumStandalone').mockReturnValue([]);
 vi.spyOn(musicApi,'search').mockResolvedValue({result:{songs:[{id:coverId,name:'自己的测试歌',ar:[{name:'翻唱歌手'}]},{id:ownId,name:'自己的测试歌',ar:[{name:'本人歌手'}]},{id:9123492,name:'自己的测试歌',ar:[{name:'本人歌手'}]}]}});
 vi.spyOn(listening,'isSongListeningAvailable').mockReturnValue(true);
 const analysis=vi.spyOn(listening,'getOrAnalyzeSongSound').mockImplementation(async(song,_force,before)=>{
  await before?.();const value=JSON.stringify({songName:song.name,artists:song.artists,description:'本人声音',isTrial:false});await saveSongSoundRecord(song.id,value);return value;
 });
 const choose=vi.fn(async(catalog:string)=>{
  expect(catalog).toContain('3 个歌曲版本');expect(catalog).toContain('2 组不同演唱者');
  expect(catalog).toContain('"序号":1,"歌名":"自己的测试歌","歌手":"本人歌手"');
  expect(catalog).toContain('翻唱歌手');expect(analysis).not.toHaveBeenCalled();return 'SELECT: 1';
 });
 const found=await lookupSongForChat('自己的测试歌',charId,undefined,{preferredArtist:'本人歌手',choose});
 expect(found.status).toBe('found');expect(found.content).toContain('本人声音');expect(found.content).not.toContain('翻唱声音');
 expect(choose).toHaveBeenCalledTimes(1);expect(analysis).toHaveBeenCalledTimes(1);expect(analysis.mock.calls[0][0].id).toBe(ownId);
});
it.each(['ASK','SELECT: 99','SELECT: 1\nSELECT: 2'])('asks with actual names and no audio when choice is %s',async answer=>{
 await setSongLookupEnabled(true);
 const charId='lookup-ask-'+answer;
 vi.spyOn(music,'loadLocalAlbumStandalone').mockReturnValue([]);
 vi.spyOn(musicApi,'search').mockResolvedValue({result:{songs:[{id:9123493,name:'待确认测试歌',ar:[{name:'甲歌手'}]},{id:9123494,name:'待确认测试歌',ar:[{name:'乙歌手'}]}]}});
 const analysis=vi.spyOn(listening,'getOrAnalyzeSongSound');
 const result=await lookupSongForChat('待确认测试歌',charId,undefined,{choose:async()=>answer});
 expect(result.status).toBe('ambiguous');expect(result.content).toContain('甲歌手');expect(result.content).toContain('乙歌手');
 expect(analysis).not.toHaveBeenCalled();expect(await DB.getMessagesByCharId(charId,true)).toHaveLength(0);
});

it('uses a correction made while choosing and never resurrects a deleted card',async()=>{
 const id=9123541,title='测试选歌期间修改',charId='edit-while-selecting';
 await setSongLookupEnabled(true);
 const save=(description:string)=>saveSongSoundRecord(id,JSON.stringify({songName:title,artists:'甲',description,isTrial:false}),{updatedBy:'user'});
 await save('旧版描述');
 vi.spyOn(music,'loadLocalAlbumStandalone').mockReturnValue([]);
 vi.spyOn(musicApi,'search').mockResolvedValue({result:{songs:[{id:id+1,name:title,ar:[{name:'乙'}]}]}});
 const found=await lookupSongForChat(title,charId,undefined,{choose:async()=>{await save('修改后描述');return 'SELECT: 1'}});
 expect(found.content).toContain('修改后描述');
 const analysis=vi.spyOn(listening,'getOrAnalyzeSongSound');
 const gone=await lookupSongForChat(title,charId,undefined,{choose:async()=>{
  await (await import('../features/personal/songArchive/storage')).deleteSongSoundRecord(id);
  return 'SELECT: 1';
 }});
 expect(gone.status).toBe('missing');
 expect(analysis).not.toHaveBeenCalled();
});

it('stops before the paid request when switched off during audio preparation',async()=>{
 const audio=await import('./audioApi');
 const name='测试下载中关闭';
 const old=localStorage.getItem('os_api_config');
 try{
  localStorage.setItem('os_api_config',JSON.stringify({audioApi:{enabled:true,baseUrl:'https://example.invalid',apiKey:'fake',model:'test'}}));
  await setSongLookupEnabled(true);
  vi.spyOn(music,'loadLocalAlbumStandalone').mockReturnValue([]);
  vi.spyOn(musicApi,'search').mockResolvedValue({result:{songs:[{id:9123550,name,ar:[{name:'歌手'}]}]}});
  vi.spyOn(audio,'fetchSongAudio').mockResolvedValue({blob:new Blob(),nameHint:'song',isTrial:false} as any);
  vi.spyOn(audio,'fetchSongLyrics').mockResolvedValue('');
  const encode=vi.spyOn(audio,'songAudioToPayload').mockImplementation(async()=>{
   await setSongLookupEnabled(false);
   return {bytes:1,format:'mp3'} as any;
  });
  const request=vi.spyOn(audio,'describeAudioWithAudioApi').mockRejectedValue(Error('unexpected'));
  const result=await lookupSongForChat(name,'cancel-download');
  expect(encode).toHaveBeenCalledOnce();expect(request).not.toHaveBeenCalled();expect(result.cardId).toBeUndefined();
 }finally{if(old===null)localStorage.removeItem('os_api_config');else localStorage.setItem('os_api_config',old)}
});
