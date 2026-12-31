// @vitest-environment jsdom
import { act, createElement, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import SongwritingApp from '../apps/SongwritingApp';
import { prepareRecording, commitRecordedTake } from '../features/songwriting/storage';
import { shareOrDownloadBlob } from './shareExport';

const fixture = vi.hoisted(() => ({
  config: { minimaxApiKey: 'PRIVATE_MINIMAX', aceStepApiKey: 'PRIVATE_REPLICATE' },
  song: {
    id: 'test', title: 'PRIVATE_TITLE', status: 'completed', genre: 'pop', mood: 'happy',
    coverStyle: 'midnight', musicProvider: 'minimax-free', aceStepCustomTags: 'PRIVATE_TAGS',
    lines: [{ id: '1', content: 'PRIVATE_LYRICS', section: 'verse', authorId: 'user', timestamp: 1 }], comments: [],
    audio: { provider: 'minimax-free', assetKey: 'mmmusic_old' },
  },
  updateSong: vi.fn(), addToast: vi.fn(), markRegenerating: vi.fn(),
}));
vi.mock('../context/OSContext', () => ({ useOS: () => ({
  ...fixture, apiConfig: fixture.config, songs: [fixture.song], characters: [], userProfile: {}, characterGroups: [],
}) }));
vi.mock('../context/MusicContext', () => ({ useMusic: () => ({ localAlbumSongs: [], markRegenerating: fixture.markRegenerating, addLocalSong: async () => true }) }));
vi.mock('../components/os/Modal', () => ({ default: (props: { isOpen: boolean; children: ReactNode; footer: ReactNode }) =>
  props.isOpen ? createElement('div', {}, props.children, props.footer) : null }));
vi.mock('../components/os/BackButton', () => ({ default: () => null }));
vi.mock('../components/os/TokenImg', () => ({ default: () => null }));
vi.mock('../components/character/CharacterGroupFilter', () => ({ GROUP_FILTER_ALL: 'all', filterCharactersByGroup: () => [], CharacterGroupFilterBar: () => null }));
vi.mock('../hooks/useConfirmDialog', () => ({ useConfirmDialog: () => ({}) }));
vi.mock('./analytics', () => ({ trackEvent: vi.fn() }));
vi.mock('./shareExport', () => ({ shareOrDownloadBlob: vi.fn(async () => 'downloaded') }));
vi.mock('./appShortcutLaunch', () => ({ useAppShortcut: () => {} }));
vi.mock('./context', () => ({ ContextBuilder: {} }));
vi.mock('./chatContextRange', () => ({}));
vi.mock('./memoryPalace/pipeline', () => ({}));
vi.mock('./blobRef', () => ({ useBlobRefUrl: () => null, BLOBREF_PREFIX: 'blobref:', isBlobRef: () => false }));
vi.mock('./db', () => ({ DB: { getAssetRaw: async () => ({ blob: new Blob(['cached']), mimeType: 'audio/mpeg' }), saveAssetRaw: async () => {} } }));

const button = (name: string) => Array.from(document.querySelectorAll('button')).find(b => b.textContent?.includes(name))!;


vi.mock('../features/songwriting/storage', () => ({prepareRecording:vi.fn(),commitRecordedTake:vi.fn(),mutateSong:vi.fn()}));
vi.mock('../components/song/SongwritingStudio',()=>({default:()=>null}));
vi.mock('../components/song/HaimianProduction',()=>({default:()=>null}));
vi.mock('./minimaxMusic',async original=>({...await original<typeof import('./minimaxMusic')>(),synthesizeSongMinimax:vi.fn()}));
import { synthesizeSongMinimax } from './minimaxMusic';

it.each(['预存失败','录音落盘失败','中途离开','成功'])('录音保存 · %s，双击只请求一次，保存成功才切换播放器', async scenario => {
  localStorage.clear();
  vi.clearAllMocks();
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.mocked(prepareRecording).mockResolvedValue(fixture.song as any);
  if (scenario==='预存失败') vi.mocked(prepareRecording).mockRejectedValueOnce(new Error('quota'));
  if (scenario==='录音落盘失败') vi.mocked(commitRecordedTake).mockRejectedValueOnce(new Error('quota'));
  else vi.mocked(commitRecordedTake).mockImplementation(async (song,audio)=>({...song,audio}));
  const blob = new Blob(['test'],{type:'audio/mpeg'});
  vi.mocked(synthesizeSongMinimax).mockResolvedValue({blob,url:'blob:temp',assetKey:'mmmusic_old',mimeType:blob.type,cached:false});
  let complete!: () => void;
  if (scenario==='中途离开') {
    vi.mocked(synthesizeSongMinimax).mockImplementationOnce(() => new Promise(resolve => {
      complete = () => resolve({blob,url:'blob:temp',assetKey:'late',mimeType:blob.type,cached:false});
    }));
  }
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  const revoke = vi.fn();
  class TestURL extends URL {
    static createObjectURL = vi.fn(() => 'blob:new').mockReturnValueOnce('blob:old');
    static revokeObjectURL = revoke;
  }
  vi.stubGlobal('URL',TestURL);
  try {
    await act(async () => root.render(createElement(SongwritingApp)));
    await act(async () => (host.querySelector('.sw-piece h3') as HTMLElement).click());
    expect(host.querySelector('audio')?.getAttribute('src')).toBe('blob:old');
    await act(async () => button('重录').click());
    await act(async () => button('MiniMax 付费版').click());
    const confirm = button('确认付费录制 · MiniMax');
    await act(async () => {confirm.click();confirm.click();});
    expect(prepareRecording).toHaveBeenCalledOnce();
    expect(synthesizeSongMinimax).toHaveBeenCalledTimes(scenario==='预存失败'?0:1);
    expect(host.querySelector('audio')?.getAttribute('src')).toBe(scenario==='成功'?'blob:new':'blob:old');
    if(scenario==='中途离开'){
      await act(async () => root.render(null));
      expect(vi.mocked(synthesizeSongMinimax).mock.calls[0][2]?.signal?.aborted).toBe(true);
      await act(async () => complete());
      expect(commitRecordedTake).not.toHaveBeenCalled();
      expect(revoke).toHaveBeenCalledWith('blob:temp');
      expect(fixture.markRegenerating).toHaveBeenLastCalledWith(null);
      return;
    }
    if(scenario!=='预存失败'){
      expect(vi.mocked(synthesizeSongMinimax).mock.calls[0][2]).toMatchObject({deferSave:true,forceRegenerate:true});
      expect(vi.mocked(commitRecordedTake).mock.calls[0][1].assetKey).not.toBe('mmmusic_old');
    }
    if(scenario==='录音落盘失败'){
      expect(revoke).not.toHaveBeenCalledWith('blob:old');
      await act(async () => button('下载未保存的录音').click());
      expect(shareOrDownloadBlob).toHaveBeenCalledWith(expect.objectContaining({blob,nativeChunked:true}));
    }
  } finally {
    await act(async () => root.unmount());
    host.remove();vi.unstubAllGlobals();
  }
});
