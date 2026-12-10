import type { Song } from "../../context/MusicContext";
import { DB } from "../../utils/db";
import { getSpaceContext } from "./storage";

const WINDOW_MS = 90 * 60 * 1000;
const MAX_CHARACTERS = 64;
const MAX_SONGS = 3;
interface RecentPlayback {
  song: Song;
  at: number;
  generation: string;
}
const recent = new Map<string, RecentPlayback[]>();

/** The trusted player captures its actual assigned source, not the UI queue
 * entry (which may already have changed while another track loads). */
export interface PlaybackSource {
  song: Song;
  source: string;
  attempt: number;
  requestedByCharId?: string;
}
export function completedPlayback(source: PlaybackSource | undefined,
  attempt: number, activeSource: string | null, actualSource: string,
  ended: boolean, partners: readonly string[]) {
  if (!source || !ended || source.attempt !== attempt || !activeSource ||
      source.source !== activeSource || actualSource !== activeSource) return;
  const charIds = [...new Set([...partners, ...(source.requestedByCharId ? [source.requestedByCharId] : [])])]
    .filter(id => typeof id === "string" && id.length > 0);
  if (!charIds.length) return;
  return {song:{...source.song},charIds,at:Date.now()};
}

/** Transient, bounded, per-role hint only. Never creates a model request,
 * an activity, a history message, a playlist or a persistent event. */
export async function rememberCompletedPlayback(event: NonNullable<ReturnType<typeof completedPlayback>>) {
  const {song,at}=event;
  if (!Number.isSafeInteger(song.id) || !song.id || typeof song.name !== "string" ||
      !song.name.trim() || song.name.length > 300 || typeof song.artists !== "string" ||
      song.artists.length > 1000 || (song.album!==undefined && (typeof song.album!=="string"||song.album.length>1000))) return;
  await Promise.all(event.charIds.slice(0,MAX_CHARACTERS).map(async charId => {
    try {
      const [char,space]=await Promise.all([DB.getCharacter(charId),getSpaceContext(charId)]);
      if (!char || char.musicProfile?.canReadUserMusic===false || !space) return;
      const rows=(recent.get(charId)||[]).filter(r=>r.generation===space.generation && Date.now()-r.at<=WINDOW_MS);
      // Ignore a late duplicate or out-of-order completion for this recording.
      if (rows.some(r=>r.song.id===song.id && r.at>=at)) return;
      const next=[...rows.filter(r=>r.song.id!==song.id),{song:{...song},at,generation:space.generation}]
        .sort((a,b)=>b.at-a.at).slice(0,MAX_SONGS);
      recent.delete(charId);
      recent.set(charId,next);
      while(recent.size>MAX_CHARACTERS)recent.delete(recent.keys().next().value!);
    }catch{/* optional link must not interrupt ordinary music playback */}
  }));
}
export async function recentCompletedSongs(charId: string, generation?: string): Promise<Song[]> {
  const rows=recent.get(charId);
  if (!rows?.length) return [];
  try {
    const [char,space]=await Promise.all([DB.getCharacter(charId),getSpaceContext(charId)]);
    if (!char || char.musicProfile?.canReadUserMusic===false || !space) {
      recent.delete(charId);return [];
    }
    if(generation!==undefined && space.generation!==generation)return [];
    const valid=rows.filter(r=>r.generation===space.generation && Date.now()-r.at<=WINDOW_MS);
    if(valid.length!==rows.length) {
      if(valid.length)recent.set(charId,valid);else recent.delete(charId);
    }
    return valid.map(r=>({...r.song}));
  }catch{return [];}
}

export async function recentMusicContext(charId: string) {
  const songs=await recentCompletedSongs(charId);
  if(!songs.length)return "";
  const data=songs.map(s=>({songId:s.id,title:s.name,artists:s.artists}));
  return "\n【一隅·刚播放结束的歌曲】"+JSON.stringify(data)+
    "。这是有你参与的播放器曲目结束记录，并不表示从头听完或已理解曲意。若现在自然想听/分享其中一首，可用一隅music动作的准确songId；先取得音迹或实际分析后再决定。不想就忽略，不为此主动汇报、打卡或打断聊天。\n";
}
