import { describe, expect, it } from 'vitest';
import { matchesRecord, originals } from '../components/song/RecordShelf';
import type { SongSheet } from '../types';

describe('写歌成品列表',()=>{
  it('不把定稿、进行中或失败任务列作音频，同一音频只列一次',()=>{
    const audio={assetKey:'local',generatedAt:3};
    const task={id:'one',state:'complete',title:'旧歌名'};
    const song={coverImage:'blobref:my-cover',title:'新歌名',collaboratorId:'a',lastActiveAt:2,audio,
      audioVersions:[audio,{assetKey:'alt',generatedAt:1}],
      production:{task,taskHistory:[task,{id:'two',state:'failed'},{id:'three',state:'processing'}]}} as unknown as SongSheet;
    const before=JSON.stringify(song);
    const tracks=originals([song,{status:'completed'} as SongSheet],[{name:'云',id:'a'}]);
    expect(tracks.map(t=>[t.title,t.id,t.artist])).toEqual([['新歌名','local','云'],['旧歌名','one','云'],['新歌名','alt','云']]);
    expect(tracks.map(t=>t.coverImage)).toEqual(Array(3).fill('blobref:my-cover'));
    expect(JSON.stringify(song)).toBe(before);
  });
  it('搜索和角色筛选同时生效',()=>{
    expect(matchesRecord('约定 ABC','云',['ａｂｃ','云'])).toBe(true);
    expect(matchesRecord('约定 ABC','树',['约定','云'])).toBe(false);
    expect(matchesRecord('约定 ABC','小云',['云',''])).toBe(true);
  });
});
