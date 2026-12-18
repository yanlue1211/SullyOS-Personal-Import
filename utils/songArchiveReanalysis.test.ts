import { beforeEach, expect, it, vi } from 'vitest';
import { DB } from './db';
import { buildTestToneWav } from './audioApi';
import { musicApi } from '../context/MusicContext';
import { analyzeSongSoundPreview, resolveArchiveSong } from '../features/personal/songArchive/reanalysis';
import { getSongSoundRecord, saveSongSoundRecord } from '../features/personal/songArchive/storage';

beforeEach(async () => {
  vi.restoreAllMocks();
  localStorage.clear();
  vi.stubGlobal('window', new EventTarget());
  await DB.deleteDB();
});

it('reanalysis fetches the original imported URL, transmits its actual bytes and existing lyrics, and leaves the old analysis untouched', async () => {
  const song = { id: -42, name: '原曲', artists: '歌手', local: true, remoteAudioUrl: 'https://cdn.test/original.wav', localLyrics: '第一句歌词\n第二句歌词', album: '', albumPic: '', duration: 0, fee: 0 };
  localStorage.setItem('sully_music_local_album_v1', JSON.stringify([song]));
  localStorage.setItem('os_api_config', JSON.stringify({ audioApi: { enabled: true, baseUrl: 'https://audio.test/v1', apiKey: 'test', model: 'test' } }));
  const old = await saveSongSoundRecord(-42, JSON.stringify({ songName: song.name, description: '旧分析' }));
  const wav = buildTestToneWav();
  let outgoing: any;
  const request = vi.fn(async (url, options) => {
    if (String(url) === song.remoteAudioUrl) return new Response(await wav.arrayBuffer(), { headers: { 'Content-Type': 'audio/wav' } });
    outgoing = JSON.parse(String(options.body));
    return Response.json({ choices: [{ message: { content: '新分析：轻快的人声与伴奏。' } }] });
  });
  vi.stubGlobal('fetch', request);
  const netease = vi.spyOn(musicApi, '_raw');
  const candidate = JSON.parse(await analyzeSongSoundPreview(resolveArchiveSong(old)));
  expect(request).toHaveBeenCalledWith(song.remoteAudioUrl, expect.anything());
  expect(netease).not.toHaveBeenCalled();
  expect(outgoing.messages[1].content[0].text).toContain('第一句歌词');
  expect(atob(outgoing.messages[1].content[1].input_audio.data).slice(0, 4)).toBe('RIFF');
  expect(candidate.sourceKind).toBe('local');
  expect((await getSongSoundRecord(-42))?.description).toBe('旧分析');
});

it('blocks missing local sources including positive IDs, while preserving old NetEase compatibility', () => {
  const base = { songId: 42, songName: '歌', artists: '', description: '旧分析', isTrial: false, updatedAt: 1 };
  expect(() => resolveArchiveSong({ ...base, sourceKind: 'local' })).toThrow('重新导入');
  expect(() => resolveArchiveSong({ ...base, songId: -42 })).toThrow('重新导入');
  expect(resolveArchiveSong(base).id).toBe(42);
});
