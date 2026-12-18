import { DB } from "../../utils/db";
import { loadMusicCfgStandalone, resolveMusicWorkerUrl, musicApi, type Song } from "../../context/MusicContext";
import { getSpaceContext } from "./storage";

/** A single authorized cloud-playlist page. Account credentials stay in a
 * closure in the trusted host, never in the model payload or persistent items. */
export interface CloudMusicPage {
  charId: string;
  generation: string;
  songs: Song[];
  label: string;
  next?: number;
  nextPlaylist?: number;
  assertAccess: () => Promise<void>;
}
export async function readCloudMusicPage(charId: string, generation: string,
  query = "", offset = 0, playlistOffset = 0): Promise<CloudMusicPage> {
  if (typeof query !== "string" || query.length > 200 ||
      !Number.isSafeInteger(offset) || offset < 0 || offset > 100000 ||
      !Number.isSafeInteger(playlistOffset) || playlistOffset < 0 || playlistOffset > 59)
    throw Error("云歌单分页参数无效");
  const cfg = loadMusicCfgStandalone();
  const workerUrl = resolveMusicWorkerUrl(cfg);
  if (!cfg.cookie?.trim()) throw Error("请先在音乐App登录网易云");
  const account = {...cfg, workerUrl};
  const assertAccess = async () => {
    const [char, space] = await Promise.all([DB.getCharacter(charId), getSpaceContext(charId)]);
    const live = loadMusicCfgStandalone();
    if (!char || !space || space.generation !== generation ||
        char.musicProfile?.canReadUserMusic === false ||
        live.cookie !== cfg.cookie || resolveMusicWorkerUrl(live) !== workerUrl)
      throw Error("云歌单读取授权或账号已变化");
  };
  await assertAccess();
  // The original cache uses a short cookie suffix. For this private account
  // lookup use the original uncached transport, not the global cached profile.
  const login = await musicApi._raw(account, "/login/status", {});
  await assertAccess();
  const uid = login?.data?.profile?.userId ?? login?.profile?.userId;
  if (!Number.isSafeInteger(uid) || uid <= 0) throw Error("网易云登录状态无效");
  const result = await musicApi._raw(account, "/user/playlist", {uid, limit:60, offset:0});
  await assertAccess();
  if (result?.code && result.code !== 200 || !Array.isArray(result?.playlist))
    throw Error("云歌单目录读取失败");
  const playlists = result.playlist.slice(0,60).filter((p: any) =>
    Number.isSafeInteger(p?.id) && p.id > 0 && typeof p.name === "string" &&
    p.name.trim() && p.name.length <= 300);
  const term = query.trim().toLocaleLowerCase();
  const matches = playlists.filter((p: any) => !term || p.name.toLocaleLowerCase().includes(term));
  const chosen = matches[playlistOffset];
  if (!chosen) throw Error("当前账号没有匹配的云歌单");
  const page = await musicApi._raw(account, "/playlist/track/all", {id:chosen.id,limit:30,offset});
  await assertAccess();
  if (page?.code && page.code !== 200 || !Array.isArray(page?.songs))
    throw Error("云歌单歌曲读取失败");
  const songs: Song[] = page.songs.slice(0,30).flatMap((row: any) => {
    if (!Number.isSafeInteger(row?.id) || row.id <= 0 || typeof row.name !== "string" ||
        !row.name.trim() || row.name.length > 300) return [];
    const artists = row.ar || row.artists || [];
    if (!Array.isArray(artists)) return [];
    const artist = artists.map((a: any)=>typeof a?.name==="string"?a.name:"").filter(Boolean).join(" / ");
    const album = row.al?.name ?? row.album?.name ?? "";
    if (artist.length > 1000 || typeof album !== "string" || album.length > 1000) return [];
    return [{id:row.id,name:row.name,artists:artist,album,albumPic:"",
      duration:Math.max(0,Number(row.dt||row.duration||0)/1000)||0,fee:Number(row.fee)||0}];
  });
  const seen = new Set<number>();
  const duplicates = new Set<number>();
  for (const s of songs) {if (seen.has(s.id)) duplicates.add(s.id);seen.add(s.id);}
  return {charId,generation,songs:songs.filter(s=>!duplicates.has(s.id)),label:chosen.name,
    ...(page.songs.length===30 && (!Number.isFinite(chosen.trackCount) || offset+30<chosen.trackCount)?{next:offset+30}:{}),
    ...(playlistOffset+1<matches.length?{nextPlaylist:playlistOffset+1}:{}),assertAccess};
}
