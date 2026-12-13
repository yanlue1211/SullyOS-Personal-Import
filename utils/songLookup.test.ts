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
 expect((await lookupSongForChat('同名检索测试曲',charId)).status).toBe('ambiguous');expect(analysis).not.toHaveBeenCalled();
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
