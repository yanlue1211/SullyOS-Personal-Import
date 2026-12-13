import {musicAsset} from '../../utils/downloadableMusic';
import { DB } from "../../utils/db";
import { loadMusicCfgStandalone, musicApi } from "../../context/MusicContext";
import { getItem } from "./storage";
import { validMusicReference } from "./schema";
import { checkSoundIdentity, resolveLibraryRecording } from "./musicPreparation";
import { getSongSoundRecord } from "../personal/songArchive/storage";
import { normalizeSongAudio, audioFormatFromMime } from "../../utils/audioApi";
import { fetchBlobForShare, shareOrDownloadBlob } from "../../utils/shareExport";

function httpsUrl(value: unknown): string {
  if (typeof value !== "string" || !value) throw Error("歌曲暂无可用播放地址");
  const url = new URL(value.replace(/^http:\/\//i, "https://"));
  if (url.protocol !== "https:" || url.username || url.password) throw Error("歌曲播放地址无效");
  return url.href;
}

/** User-only host read. Reuse the music app's actual address/config resolver;
 * do not start a shared listening session or write playback/knowledge history. */
export async function loadMusicPlayback(charId: string, itemId: string): Promise<{url: string; revoke: boolean}> {
  const item = await getItem(charId, itemId);
  if (item.type !== "music" || !validMusicReference(item.music)) throw Error("没有可播放的真实歌曲");
  let url: string | undefined;
  let blob: Blob | undefined;
  if (item.music.source === "netease") {
    const res = await musicApi.songUrlFresh(loadMusicCfgStandalone(), item.music.songId);
    const row = res?.data?.find((entry: any) => entry?.id === item.music!.songId);
    if(item.performance&&row?.freeTrialInfo)throw Error("当前仅有试听音源，无法演唱");
    url = httpsUrl(row?.url);
  } else {
    const song = await resolveLibraryRecording(charId, item.music);
    if (song.remoteAudioUrl) url = httpsUrl(song.remoteAudioUrl);
    else if (song.localAssetKey) {
      const entry = await musicAsset(song.localAssetKey);
      const value = entry instanceof Blob ? entry : entry?.blob;
      if (!(value instanceof Blob) || !value.size) throw Error("原始歌曲文件已不存在");
      blob = value;
    }
  }
  const live = await getItem(charId, itemId);
  if (live.type !== "music" || JSON.stringify(live.music) !== JSON.stringify(item.music))
    throw Error("歌曲内容已变化，请重新打开");
  if (url) return {url, revoke: false};
  if (blob) return {url: URL.createObjectURL(blob), revoke: true};
  throw Error("歌曲原始来源已不存在");
}

/** Read the same shared archive on demand; never analyze from a User click. */
export async function loadMusicArchive(charId: string, itemId: string) {
  const item = await getItem(charId, itemId);
  if (item.type !== "music" || !validMusicReference(item.music)) throw Error("歌曲引用无效");
  const record = await getSongSoundRecord(item.music.songId);
  if (!record) return null;
  checkSoundIdentity(record, {id: item.music.songId, name: item.title,
    artists: item.music.artists, album: item.music.album, local: item.music.source === "library"});
  const live = await getItem(charId, itemId);
  if (JSON.stringify(live.music) !== JSON.stringify(item.music)) throw Error("歌曲内容已变化，请重新打开");
  return {description:record.description, isTrial:record.isTrial, updatedAt:record.updatedAt};
}

/** User explicitly asks to export existing audio; no analysis, no new copy
 * saved to IndexedDB, no alternate recording when the source fails. */
export async function downloadMusicItem(charId: string, itemId: string, isCurrent: () => boolean = () => true) {
  const item = await getItem(charId, itemId);
  const playback = await loadMusicPlayback(charId, itemId);
  try {
    if (!isCurrent()) return "cancelled";
    const raw = await fetchBlobForShare(playback.url, "audio/mpeg");
    if (!isCurrent()) return "cancelled";
    if (raw.size > 64 * 1024 * 1024) throw Error("歌曲文件超过64MB，无法导出");
    const blob = await normalizeSongAudio(raw);
    const format = audioFormatFromMime(blob.type);
    const name = item.title.replace(/[\\/:*?"<>|\u0000-\u001f]/g,"_").slice(0,100).trim() || "歌曲";
    const live = await getItem(charId, itemId);
    if (!isCurrent() || JSON.stringify(live.music) !== JSON.stringify(item.music)) return "cancelled";
    return await shareOrDownloadBlob({blob,fileName:name+"."+format,shareTitle:item.title,nativeChunked:true});
  } finally {
    if (playback.revoke) URL.revokeObjectURL(playback.url);
  }
}
