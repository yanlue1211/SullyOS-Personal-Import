import {activityErrorReason} from "./activityErrors";
import type { Song } from "../../context/MusicContext";
import type { CharacterProfile } from "../../types";
import { DB } from "../../utils/db";
import { getScheduleDateKey } from "../../utils/scheduleTime";
import { getOrAnalyzeSongSound, listListenSources, loadAudioApiConfig } from "../../utils/songListening";
import { readPersonalPlaylists } from "../../utils/personalMusicLibrary";
import { getSongSoundRecord, type SongSoundRecord } from "../personal/songArchive/storage";
import { assertAudioDescription, fetchSongLyrics } from "../../utils/audioApi";
import { loadMusicCfgStandalone, musicApi } from "../../context/MusicContext";
import { getSpaceContext, reserveCall, finishCall } from "./storage";
import { validMusicReference, type MusicReference } from "./schema";
import type { CloudMusicPage } from "./musicCloud";
import { recentCompletedSongs } from "./musicCompletion";

import {timeline,stamp,performanceChoice,type Line} from "./performance";
interface Candidate {
  song: Song;
  origin: "char" | "user";
  label: string;
}

/** Only trusted stored records or actual provider results may supply URLs/asset keys.
 * Never use a model-supplied URL, filename, or a fuzzy title as a recording identity. */
function identity(song: Song): string | undefined {
  if (!song || !Number.isSafeInteger(song.id) || !song.id || typeof song.name !== "string" || !song.name.trim() ||
      song.name.length > 300 || typeof song.artists !== "string" || song.artists.length > 1000 ||
      (song.album !== undefined && (typeof song.album !== "string" || song.album.length > 1000))) return;
  if (song.remoteAudioUrl) {
    try {
      const url = new URL(song.remoteAudioUrl);
      if (url.protocol !== "https:" || url.username || url.password) return;
      url.hash = "";
      return "remote:" + url.href;
    } catch { return; }
  }
  if (song.localAssetKey) return "asset:" + song.localAssetKey;
  if (!song.local && song.id > 0) return "netease:" + song.id;
}

/** One ID must identify one recording. Conflicting records fail closed instead
 * of choosing the first title or substituting a different cover/live version. */
export function uniqueMusicCandidates(input: Candidate[]): Candidate[] {
  const found = new Map<number, {candidate: Candidate; key: string}>();
  const conflicts = new Set<number>();
  for (const candidate of input) {
    const key = identity(candidate.song);
    if (!key) continue;
    const old = found.get(candidate.song.id);
    if (old && old.key !== key) conflicts.add(candidate.song.id);
    else if (!old) found.set(candidate.song.id, {candidate, key});
  }
  return [...found.values()].filter(v => !conflicts.has(v.candidate.song.id)).map(v => v.candidate);
}

async function requireSpace(charId: string, generation: string) {
  const [space, char] = await Promise.all([getSpaceContext(charId), DB.getCharacter(charId)]);
  if (!char || !space || space.generation !== generation) throw Error("一隅空间已关闭或授权已变化");
  return char;
}

async function candidates(char: CharacterProfile, forUser = false, generation?: string): Promise<Candidate[]> {
  const out: Candidate[] = [];
  const append = (songs: Song[], origin: Candidate["origin"], label: string) => {
    for (const song of songs) out.push({song, origin, label: typeof label === "string" ? label.slice(0, 300) : ""});
  };
  for (const list of char.musicProfile?.playlists || [])
    append(list.songs, "char", list.title);
  append((char.musicProfile?.recentPlays || []).map(row => row.song), "char", "近期听过");
  // Explicit existing user-music privacy switch still applies. The user has
  // authorized their personal playlists as a Yiyu source; no need for each
  // character to copy the songs into a separate playlist first.
  if (forUser || char.musicProfile?.canReadUserMusic !== false) {
    if (!forUser && generation!==undefined)
      append(await recentCompletedSongs(char.id,generation), "user", "刚播放结束的歌曲");
    for (const list of await readPersonalPlaylists())
      append(list.songs, "user", list.title);
    for (const source of await listListenSources(char, "User"))
      if (source.origin === "user") append(source.songs, "user", source.title);
  }
  return uniqueMusicCandidates(out);
}

export async function listMusicChoices(charId: string, generation: string, query = "", offset = 0) {
  if (!Number.isSafeInteger(offset) || offset < 0 || typeof query !== "string" || query.length > 200) throw Error("歌曲目录参数无效");
  const char = await requireSpace(charId, generation);
  const term = query.trim().toLocaleLowerCase();
  const matches = (await candidates(char,false,generation)).filter(({song, label}) =>
    !term || [song.name, song.artists, label].some(v => v.toLocaleLowerCase().includes(term)));
  const live = await requireSpace(charId, generation);
  if (char.musicProfile?.canReadUserMusic !== false && live.musicProfile?.canReadUserMusic === false)
    throw Error("用户音乐读取权限已变化");
  return {
    songs: matches.slice(offset, offset + 30).map(({song, origin, label}) => ({
      id: song.id, name: song.name, artists: song.artists, album: song.album, origin, label,
    })),
    next: offset + 30 < matches.length ? offset + 30 : undefined,
  };
}

/** Store a stable source identity without exposing source URLs or asset keys. */
export async function musicReference(song: Song): Promise<MusicReference> {
  const key = identity(song);
  if (!key) throw Error("歌曲来源无效");
  const source = key.startsWith("netease:") ? "netease" : "library";
  const fingerprint = source === "library"
    ? Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(key))), b => b.toString(16).padStart(2, "0")).join("")
    : undefined;
  const ref: MusicReference = {songId: song.id, artists: song.artists, album: song.album || "", source,
    ...(fingerprint ? {fingerprint} : {})};
  if (!validMusicReference(ref)) throw Error("歌曲资料无效");
  return ref;
}

export interface PreparedMusic {
  charId: string;
  generation: string;
  song: Song;
  origin: "char" | "user";
  reference: MusicReference;
  timing?: {rows:Line[];fingerprint:string};
  facts: {songId: number; title: string; artists: string; description: string; isTrial: boolean; lyrics?: string};
}

/** Existing sound archive is keyed by song ID. Refuse evidence of a reused
 * ID instead of silently applying another recording's analysis or overwriting it.
 * Legacy records may omit source/album; their available title/artist still match. */
export function checkSoundIdentity(record: SongSoundRecord, song: {id: number; name: string; artists: string; album?: string; local?: boolean}) {
  const norm = (v: string) => v.normalize("NFKC").trim().toLocaleLowerCase();
  if (record.songId !== song.id ||
      (record.songName && record.songName !== String(song.id) && norm(record.songName) !== norm(song.name)) ||
      (record.artists && song.artists && norm(record.artists) !== norm(song.artists)) ||
      (record.album && song.album && norm(record.album) !== norm(song.album)) ||
      (record.sourceKind && record.sourceKind !== (song.local ? "local" : "netease")))
    throw Error("音迹与当前歌曲版本不匹配，请在音迹核对原档案");
}
function validFacts(description: string) {
  if (typeof description !== "string" || !description.trim()) throw Error("歌曲尚无有效分析");
  assertAudioDescription(description);
}

/** Phase one: select an existing exact ID, reuse the shared sound archive,
 * or fill it via the existing analyzer. No share/subjective text is committed.
 * Phase two must receive facts and make an independent decision. */
export async function prepareMusic(charId: string, generation: string, choice: number | string, withLyrics = true, cloudPage?: CloudMusicPage): Promise<PreparedMusic> {
  if (typeof choice === "number" ? !Number.isSafeInteger(choice) || choice === 0 :
      typeof choice !== "string" || !choice.trim() || choice.length > 300) throw Error("歌曲选择无效");
  const char = await requireSpace(charId, generation);
  const pool = await candidates(char,false,generation);
  // Normalize typography, not recording identity. Never fuzzy-select a different title/version.
  const normalize = (s: string) => s.normalize("NFKC").toLocaleLowerCase().replace(/[\s|｜—–:：-]+/g,"");
  const requested=String(choice).trim();
  const pair=typeof choice==="string"?requested.split(/\s*[|｜—–]\s*|\s+-\s+|\s*[:：]\s*/):[];
  const matchesTitle = (c: Candidate) => {
    const {name,artists}=c.song;
    const names=[artists,...artists.split(/\s*\/\s*/)].filter(Boolean);
    if(pair.length===2&&pair.every(Boolean)){
      return names.some(a=>normalize(pair[0])===normalize(name)&&normalize(pair[1])===normalize(a)||
        normalize(pair[1])===normalize(name)&&normalize(pair[0])===normalize(a));
    }
    return normalize(requested)===normalize(name)||names.some(a=>
      normalize(requested)===normalize(name+" "+a)||normalize(requested)===normalize(a+" "+name));
  };
  let matches = typeof choice === "number" ? pool.filter(c => c.song.id === choice) : pool.filter(matchesTitle);
  if (cloudPage) {
    if (cloudPage.charId !== charId || cloudPage.generation !== generation || typeof choice !== "number")
      throw Error("云歌单选择授权无效");
    await cloudPage.assertAccess();
    matches = cloudPage.songs.filter(song=>song.id===choice &&
      !pool.some(p=>p.song.id===song.id && identity(p.song)!==identity(song)))
      .map(song=>({song,origin:"user",label:cloudPage.label}));
  }
  // A known song absent from authorized local sources can be selected from
  // actual public search results. Never turn an arbitrary model ID into a URL.
  const searches:string[]=[];
  let onlineResults:Candidate[]=[];
  if (!cloudPage && typeof choice === "string" && matches.length === 0) {
    const cfg=loadMusicCfgStandalone();
    const keyword=requested.replace(/\s*[|｜—–]\s*|\s+-\s+/g," ").trim();
    // One targeted search, then bounded title-only fallback if an explicit pair did not match.
    const keywords=[keyword,...(pair.length===2&&pair.every(Boolean)?[pair[0].trim()]:[])].filter((x,i,a)=>x&&a.indexOf(x)===i);
    for(const query of keywords){
      searches.push(query);
      const found = await musicApi.search(cfg,query);
      const rows=found?.result?.songs;
      if (!Array.isArray(rows)){
        if(found?.result?.songCount===0)continue;
        throw Error("歌曲搜索没有返回有效结果；搜索词："+query);
      }
      const online: Candidate[] = rows.slice(0,30).map((row: any) => ({
      origin: "char", label: "网易云搜索", song: {
        id: row?.id, name: row?.name, artists: (row?.ar || row?.artists || []).map((a: any) => String(a?.name || "")).join(" / "),
        album: row?.al?.name || row?.album?.name || "", albumPic: "",
        duration: Number(row?.dt || row?.duration || 0) / 1000, fee: Number(row?.fee || 0),
      },
    }));
      onlineResults=uniqueMusicCandidates([...onlineResults,...online]);
      matches = onlineResults.filter(matchesTitle).filter(c =>
        c.song.id > 0 && !pool.some(p => p.song.id === c.song.id && identity(p.song) !== identity(c.song)));
      if(matches.length)break;
    }
  }
  const candidate = matches.length === 1 ? matches[0] : undefined;
  if (!candidate){
    const sample=(matches.length?matches:onlineResults).slice(0,5).map(c=>c.song.name+" / "+c.song.artists).join("；");
    const evidence="；提交："+requested+(searches.length?"；实际搜索："+searches.join("；")+"；返回有效候选 "+onlineResults.length+" 首":"；未调用公开搜索（仅检查授权目录）")+"；匹配 "+matches.length+" 首"+(sample?"；候选："+sample:"");
    throw Error((matches.length>1?"歌曲不在可选来源的唯一版本：歌曲版本不明确，请确认歌手或版本":typeof choice==="number"?"歌曲不在可选来源：歌曲ID未在授权来源确认，请使用准确歌名及歌手":"歌曲不在可选来源：本次搜索未匹配指定歌曲或版本，请确认歌名及歌手")+evidence);
  }
  const song = {...candidate.song, ...(candidate.song.remoteAudioUrl || candidate.song.localAssetKey ? {local: true} : {})};
  const requireAccess = async () => {
    await cloudPage?.assertAccess();
    const live = await requireSpace(charId, generation);
    if (candidate.origin === "user" && live.musicProfile?.canReadUserMusic === false)
      throw Error("用户音乐读取权限已变化");
    return live;
  };
  let callId: string | undefined;
  const analyze = async () => {
    await requireAccess();
    const cached = await getSongSoundRecord(song.id);
    if (cached) checkSoundIdentity(cached, song);
    await getOrAnalyzeSongSound(song, false, async () => {
      const live = await requireAccess();
      const config = loadAudioApiConfig();
      if (!config) throw Error("音频 API 尚未配置完成");
      const call = await reserveCall(charId, getScheduleDateKey(live), config.model, generation);
      callId = call.id;
    });
    // The original analyzer persists the new analysis in the shared 音迹.
    // Re-read durable storage; never pretend a transient model response is saved.
    const record = await getSongSoundRecord(song.id);
    if (!record || record.songId !== song.id) throw Error("歌曲分析未成功保存");
    checkSoundIdentity(record, song);
    validFacts(record.description);
    if (callId) {
      await finishCall(charId, callId, "success");
      callId = undefined;
    }
    return record;
  };
  try {
    // Serialize Yiyu cache-miss requests across participating browser tabs.
    // Original analyzer still coalesces same-page callers; the fallback is
    // process-local, not a cross-tab guarantee.
    const record = typeof navigator !== "undefined" && navigator.locks?.request
      ? await navigator.locks.request("yiyu-song-analysis:" + song.id, analyze)
      : await analyze();
    const raw = withLyrics ? await fetchSongLyrics(song, loadMusicCfgStandalone(),true) : "";
    const rows=timeline(raw,song);
    const numbered=rows.map((r,i)=>r.words?(i+1)+" "+r.words:"").filter(Boolean).join("\n");
    const timing=!record.isTrial&&numbered&&numbered.length<=12000?{rows,fingerprint:await stamp(rows)}:undefined;
    const lyrics=timing?numbered:raw.replace(/\[[^\]]*\]/g,"").trim();
    await requireAccess();
    const reference = await musicReference(song);
    await requireAccess();
    return {charId, generation, song, origin: candidate.origin, reference, timing, facts: {
      songId: song.id, title: song.name, artists: song.artists,
      description: record.description, isTrial: record.isTrial,
      ...(lyrics.trim() ? {lyrics: lyrics.slice(0, 12000)} : {}),
    }};
  } catch (error) {
    if (callId) await finishCall(charId, callId, "failed", "歌曲分析："+activityErrorReason(error)).catch(() => {});
    throw error;
  }
}

/** The continuation may choose silence or share with an optional note.
 * It cannot substitute another song or inject its own audio metadata.
 * The trusted continuation alone may commit the parsed decision. */
export function readMusicDecision(prepared: PreparedMusic, value: unknown) {
  const v = value as {share?: unknown; note?: unknown; performance?:unknown; songId?: unknown} | null;
  if (!v || typeof v.share !== "boolean" || v.songId !== prepared.facts.songId ||
      (v.note !== undefined && (typeof v.note !== "string" || v.note.length > 16000)))
    throw Error("歌曲分享决定无效");
  const performance=v.share?performanceChoice(v.performance,prepared.timing?.rows||[],prepared.timing?.fingerprint||'',prepared.facts.isTrial,prepared.facts.lyrics):undefined;
  return {...(performance?{performance}:{}),share: v.share, note: v.share && typeof v.note === "string" ? v.note.trim() : "", songId: prepared.facts.songId};
}

/** User-initiated playback: resolve a persisted reference from the actual library.
 * No model calls or role knowledge changes. A deleted source is not substituted. */
export async function resolveLibraryRecording(charId: string, reference: MusicReference): Promise<Song> {
  if (!validMusicReference(reference) || reference.source !== "library") throw Error("本地歌曲引用无效");
  const char = await DB.getCharacter(charId);
  if (!char) throw Error("角色已不存在");
  const match = (await candidates(char, true)).find(c => c.song.id === reference.songId);
  if (!match || (await musicReference(match.song)).fingerprint !== reference.fingerprint)
    throw Error("歌曲原始来源已不存在");
  return match.song;
}
