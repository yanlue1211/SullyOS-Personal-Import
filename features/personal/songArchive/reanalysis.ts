import type { Song } from '../../../context/MusicContext';
import { fetchSongAudio, fetchSongLyrics, songAudioToPayload, describeAudioWithAudioApi, isAudioApiReady } from '../../../utils/audioApi';
import { loadAudioApiConfig, publishSongListenStatus } from '../../../utils/songListening';
import { loadMusicCfgStandalone, loadLocalAlbumStandalone } from '../../../context/MusicContext';

import type { SongSoundRecord } from './storage';

/** Reuse the actual imported source; never interpret a missing local song as a NetEase ID. */
export function resolveArchiveSong(record: SongSoundRecord): Song {
  const local = loadLocalAlbumStandalone().find(song => song.id === record.songId);
  if (local) return local;
  if (record.sourceKind === 'local' || record.songId < 0) {
    throw new Error('原歌曲不在本地歌单中，请先重新导入原音频或链接；旧分析会保留');
  }
  return { id: record.songId, name: record.songName, artists: record.artists,
    album: record.album || '', albumPic: '', duration: 0, fee: 0 };
}

/**
 * 重新分析先返回候选，不写 DB。只有用户在音迹里点击「采用新版」才覆盖旧档案。
 */
export async function analyzeSongSoundPreview(song: Song): Promise<string> {
  const config = loadAudioApiConfig();
  if (!isAudioApiReady(config)) throw new Error('请先配置音频 API');
  publishSongListenStatus('⏳ 正在重新分析：' + song.name);
  const cfg = loadMusicCfgStandalone();
  const [audio, lyrics] = await Promise.all([
    fetchSongAudio(song, cfg, config.songQuality || 'exhigh'), fetchSongLyrics(song, cfg),
  ]);
  const payload = await songAudioToPayload(audio.blob, audio.nameHint);
  const description = await describeAudioWithAudioApi(payload, config, lyrics.trim() ? {
    title: song.name, artists: song.artists, lyrics: lyrics.slice(0, 6000),
  } : undefined);
  publishSongListenStatus('✅ 新分析已生成，等待用户确认：' + song.name);
  return JSON.stringify({
    songName: song.name,
    artists: song.artists,
    album: song.album,
    description,
    sourceKind: song.local || song.remoteAudioUrl || song.localAssetKey ? 'local' : 'netease',
    isTrial: audio.isTrial,
  });
}
