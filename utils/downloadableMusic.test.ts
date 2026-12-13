import {expect,it,vi} from 'vitest';
import {DB} from './db';
import {inspectMusic,clearMusic,musicAsset} from './downloadableMusic';
const fetchFile=vi.hoisted(()=>vi.fn());
vi.mock('../features/yiyu/singing',()=>({credentials:()=>({}),freshLink:async(id:string)=>{if(id==='expired')throw Error();return 'https://cdn.test/audio'}}));
vi.mock('../features/songwriting/download',()=>({fetchSongFile:fetchFile}));
it('keeps local, changed and expired music, retrieves only the finished task after clearing',async()=>{
 const prefix='songwriting:haimian-audio:',blob=new Blob(['ID3']);
 for(const k of ['local',prefix+'complete',prefix+'expired',prefix+'edited'])await DB.saveAssetRaw(k,{blob});
 const rows=await inspectMusic();
 await DB.saveAssetRaw(prefix+'edited',{blob,version:'new'});
 expect(await clearMusic(rows)).toEqual({bytes:3,skipped:2});
 for(const key of ['local',prefix+'expired',prefix+'edited'])expect((await musicAsset(key)).blob.size).toBe(3);
 expect(fetchFile).not.toHaveBeenCalled();
 fetchFile.mockResolvedValue({blob});
 expect((await musicAsset(prefix+'complete')).blob.size).toBe(3);
 expect(fetchFile).toHaveBeenCalledWith('complete',{});
 expect(await DB.getAssetRaw(prefix+'complete')).toBeNull();
});
