import { DB } from "../../utils/db";
import { loadMusicCfgStandalone, musicApi } from "../../context/MusicContext";
import { getItem } from "./storage";
import { validMusicReference } from "./schema";
import { resolveLibraryRecording } from "./musicPreparation";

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
    url = httpsUrl(row?.url);
  } else {
    const song = await resolveLibraryRecording(charId, item.music);
    if (song.remoteAudioUrl) url = httpsUrl(song.remoteAudioUrl);
    else if (song.localAssetKey) {
      const entry = await DB.getAssetRaw(song.localAssetKey);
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
