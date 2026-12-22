import {musicAsset} from '../utils/downloadableMusic';
/**
 * 全局音乐播放上下文
 *
 * 让音乐在 App 间切换、锁屏、甚至后台退出时都能继续播放：
 *   1. <audio> 元素挂在 Provider 上，不随 MusicApp 卸载销毁。
 *   2. 播放队列、进度、用户 cookie/配置 全部在 Context 中。
 *   3. localStorage 持久化 cookie/工作台地址/队列，刷新后可恢复。
 *   4. Media Session API 暴露锁屏控件 (Android/iOS 原生通知栏也能控制)。
 */
import React, {
  createContext, useCallback, useContext, useEffect,
  useMemo, useRef, useState,
} from 'react';
import { cachedCall as _cachedCall, invalidate as _invalidateCache, clearAll as _clearAllCache } from '../utils/musicCache';
import { DB } from '../utils/db';
import { getProxyWorkerUrl, DEFAULT_PROXY_WORKER, PROXY_WORKER_CHANGED_EVENT, isLegacyProxyWorkerUrl } from '../utils/proxyWorker';
import type { PostProcessMusicHooks } from '../utils/applyAssistantPostProcessing';
import { resolveRefToDataUrl } from '../utils/blobRef';
import { makeDebugLogger } from '../utils/devDebug';
import { completedPlayback, rememberCompletedPlayback, type PlaybackSource } from '../features/yiyu/musicCompletion';

/* ───────────── 类型 ───────────── */
export type MusicQuality = 'standard' | 'higher' | 'exhigh' | 'lossless' | 'hires';

export interface MusicCfg {
  workerUrl: string;
  cookie: string;
  quality: MusicQuality;
}

export interface Song {
  id: number;
  name: string;
  artists: string;
  album: string;
  albumPic: string;
  duration: number;
  fee: number;
  // ── Local-source extensions (used for AI-generated songs from 写歌 App) ──
  /** True for songs not from netease — play them via blob from IndexedDB. */
  local?: boolean;
  /** IndexedDB key (under DB.assets) where the audio Blob lives. */
  localAssetKey?: string;
  remoteAudioUrl?: string;
  /** Optional MIME type — used to set <audio> source correctly. */
  localMimeType?: string;
  /** Cover gradient/color for songs without album art. */
  localCoverStyle?: string;
  /** Char ID(s) credited as co-author. */
  customAuthorCharIds?: string[];
  /** Raw lyric text (with [Verse]/[Chorus] markers OK) — for synced display. */
  localLyrics?: string;
  lyricTimingMode?: 'plain' | 'synced';
  /** Manual timestamps (seconds) per visible lyric line — overrides auto distribution. */
  lyricLineTimings?: number[];
}

export interface LyricLine { t: number; text: string; }

export interface NeteaseProfile {
  userId: number;
  nickname: string;
  avatarUrl: string;
  signature?: string;
  backgroundUrl?: string;
  vipType?: number;
  province?: number;
  gender?: number;
  followeds?: number;
  follows?: number;
  eventCount?: number;
  playlistCount?: number;
}

/* ───────────── 默认 / 常量 ───────────── */
const LS_CFG_KEY = 'sully_music_cfg_v1';
const LS_STATE_KEY = 'sully_music_state_v1';
const LS_LOCAL_ALBUM_KEY = 'sully_music_local_album_v1';

const loadLocalAlbum = (): Song[] => {
  try {
    const raw = localStorage.getItem(LS_LOCAL_ALBUM_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (error) { console.warn('[Music] 专辑读取失败', error);  return []; }
};
const saveLocalAlbum = (songs: Song[]) => {
  try { localStorage.setItem(LS_LOCAL_ALBUM_KEY, JSON.stringify(songs)); } catch (error) { console.warn('[Music] 专辑保存失败', error); }
};
// workerUrl 空串 = 跟随「设置 → 网络代理」的中心地址；非空 = 用户在播放器里手填的，
// 只在音乐这一处生效。存的是"跟不跟随"这个意图，不是当时中心地址的一份快照——
// 存快照的话事后分不清"用户敲的"和"当时抄的"，中心一改就留下打不通的幽灵地址。
export const MUSIC_DEFAULT_CFG: MusicCfg = {
  workerUrl: '',
  cookie: '',
  quality: 'exhigh',
};

/* ───────────── 工具 ───────────── */
const normalizeHost = (u: string): string => (u || '').trim().replace(/\/+$/, '');

/**
 * 音乐请求实际要打的地址。每次发请求现算，中心地址改了立刻生效。
 * @param central 只有 MusicProvider 传：它把中心地址放进了 state，好让界面在中心
 *                地址变化时重渲染；其余调用方省略，直接现读中心配置。
 */
export const resolveMusicWorkerUrl = (
  cfg?: Pick<MusicCfg, 'workerUrl'> | null,
  central?: string,
): string => normalizeHost(cfg?.workerUrl || '') || normalizeHost(central || '') || getProxyWorkerUrl();

// 存量迁移：把"其实是跟着中心走"的地址收敛成空串（= 跟随）。命中三种：
//   1. 已死的两个历史公共实例（sully-n.qegj567.workers.dev 国内超时、
//      sullymeow.ccwu213.cc 域名注册过期，2026-07 起 DNS 都解析不到）；
//   2. 当前的公共默认实例；
//   3. 跟当前中心地址一模一样的——老版本会把中心地址抄一份存进音乐配置。
// 只有跟以上都不同的地址才原样保留。读到需要改写时落盘一次。
const migrateWorkerUrl = (url: string | undefined): string => {
  const own = normalizeHost(url || '');
  if (!own) return '';
  const lower = own.toLowerCase();
  if (lower === normalizeHost(DEFAULT_PROXY_WORKER).toLowerCase()) return '';
  if (lower === normalizeHost(getProxyWorkerUrl()).toLowerCase()) return '';
  if (isLegacyProxyWorkerUrl(own)) return '';
  return own;
};

const loadCfg = (): MusicCfg => {
  try {
    const raw = localStorage.getItem(LS_CFG_KEY);
    if (!raw) return { ...MUSIC_DEFAULT_CFG };
    const cfg = { ...MUSIC_DEFAULT_CFG, ...JSON.parse(raw) };
    const migrated = migrateWorkerUrl(cfg.workerUrl);
    if (migrated !== cfg.workerUrl) {
      cfg.workerUrl = migrated;
      try { localStorage.setItem(LS_CFG_KEY, JSON.stringify(cfg)); } catch (error) { console.warn('[Music] 音乐设置保存失败', error); }
    }
    return cfg;
  } catch { return { ...MUSIC_DEFAULT_CFG }; }
};

/**
 * 非 React 调用者（Proactive / activeMsgClient / prompt 构造层）读取当前 user 的
 * MusicCfg。走 localStorage 持久化层，不挂 Context。
 */
export const loadMusicCfgStandalone = (): MusicCfg => loadCfg();
export const loadLocalAlbumStandalone = (): Song[] => loadLocalAlbum();
export const loadNeteaseUidStandalone = (): number | null => null;

/**
 * 实时播放快照 — 给 OSContext 主动消息流程读，避免 OSProvider 在 MusicProvider
 * 外层导致拿不到 useMusic()。MusicProvider mount 后会持续把当前播放状态写到这里。
 */
/**
 * 最近一次「一起听途中换歌」的记录 — 切歌本身不触发任何主动消息，
 * 只把信息留在这里，等 char 下一轮正常回复时经 prompt 注入"察觉"到换歌。
 */
export interface RecentTrackChange {
  previousSong: { id: number; name: string; artists: string };
  /** 换歌那一刻正在"一起听"的 char（只有这些 char 需要被提示） */
  charIds: string[];
  at: number;
}

export interface MusicPlaybackSnapshot {
  requestedByCharId?: string;
  current: Song | null;
  playing: boolean;
  lyric: LyricLine[];
  activeLyricIdx: number;
  listeningTogetherWith: string[];
  cfg: MusicCfg;
  recentTrackChange?: RecentTrackChange | null;
}
let __musicPlaybackSnapshot: MusicPlaybackSnapshot | null = null;
export const loadMusicPlaybackSnapshot = (): MusicPlaybackSnapshot | null => __musicPlaybackSnapshot;

/**
 * 模块级 musicHooks 出口 — 给 ChatParser.MUSIC_ACTION 用的三个钩子打包成一个对象, 由
 * MusicProvider mount 后持续写入最新闭包. 让 useChatAI (本地 fetch 路径) 和
 * activeMsgRuntime (云端回复的冲刷) 都从这里取, 避免逻辑双份维护 / push 路径漏注入.
 * 行为细节见 chatParser.ts 的 MUSIC_ACTION 分支.
 */
let __musicHooks: PostProcessMusicHooks | null = null;
export const loadMusicHooks = (): PostProcessMusicHooks | null => __musicHooks;
let __musicControl: { playSong: (song: Song, opts?: {requestedByCharId?: string}) => Promise<void> } | null = null;
export const loadMusicControl = () => __musicControl;

const saveCfg = (cfg: MusicCfg) => {
  try { localStorage.setItem(LS_CFG_KEY, JSON.stringify(cfg)); } catch (error) { console.warn('[Music] 音乐设置保存失败', error); }
};

const loadState = (): { queue: Song[]; idx: number } => {
  try {
    const raw = localStorage.getItem(LS_STATE_KEY);
    if (!raw) return { queue: [], idx: -1 };
    const s = JSON.parse(raw);
    return { queue: Array.isArray(s.queue) ? s.queue : [], idx: typeof s.idx === 'number' ? s.idx : -1 };
  } catch (error) { console.warn('[Music] 播放队列读取失败', error);  return { queue: [], idx: -1 }; }
};

const saveState = (queue: Song[], idx: number) => {
  try {
    if (queue.length === 0 && idx === -1 && !localStorage.getItem(LS_STATE_KEY)) return;
    localStorage.setItem(LS_STATE_KEY, JSON.stringify({ queue, idx }));
  } catch (error) { console.warn('[Music] 播放队列保存失败', error); }
};

export const parseLyric = (txt: string): LyricLine[] => {
  if (!txt) return [];
  const out: LyricLine[] = [];
  const offset=Number(/\[offset:([+-]?\d+)\]/i.exec(txt)?.[1]||0)/1000;
  for (const line of txt.split(/\r?\n/)) {
    const tags=[...line.matchAll(/\[(\d+):(\d{1,2})(?:[.:](\d+))?\]/g)];
    if(!tags.length)continue;
    const text=line.replace(/\[\d+:\d{1,2}(?:[.:]\d+)?\]/g,'').trim();
    if(!text)continue;
    for(const m of tags){
      const seconds=Number(m[2]);if(seconds>=60)continue;
      const fraction=m[3]?Number('0.'+m[3]):0;
      out.push({t:Math.max(0,Number(m[1])*60+seconds+fraction+offset),text});
    }
  }
  out.sort((a, b) => a.t - b.t);
  return out;
};

export const normalizeCookie = (raw: string): string => {
  const s = (raw || '').trim(); if (!s) return '';
  if (/(?:^|;\s*)MUSIC_U=/i.test(s)) return s;
  return `MUSIC_U=${s}`;
};

/**
 * 把网易云返回的 http:// 资源 URL 升级成 https://
 * 浏览器在 HTTPS 页面里加载 http:// 图片会抛 Mixed Content 警告、并强制升级请求，
 * 我们直接在映射层就升级，避免控制台噪音。
 * - 只处理明文 http:// 开头的；https / data / 相对路径保持原样
 * - 空/非字符串直接返回原值
 */
export const toHttps = (url: string): string => {
  if (!url || typeof url !== 'string') return url;
  if (url.startsWith('http://')) return 'https://' + url.slice('http://'.length);
  return url;
};

// Playback URL refreshes must bypass both the browser's 90-second cached result
// and the proxy's 180-second edge cache. The proxy forwards only ids/level to
// NetEase; the unique marker changes only its cache key, never the upstream args.
let songUrlRefreshSerial = 0;
// Logs only structured request outcomes; never the audio URL, login cookie or API secret.
const musicTrace = makeDebugLogger('music', 'MusicPlayback');
/* ───────────── API ───────────── */
export const musicApi = {
  // 内部：真正打网络（不走缓存）
  async _raw(cfg: MusicCfg, path: string, body: any = {}) {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    const cookie = normalizeCookie(cfg.cookie);
    if (cookie) headers['X-Netease-Cookie'] = cookie;
    const url = `${resolveMusicWorkerUrl(cfg)}/netease${path.startsWith('/') ? path : '/' + path}`;
    const isSongUrl = path === '/song/url';
    const songId = Number(Array.isArray(body?.ids) ? body.ids[0] : body?.id);
    const started = Date.now();
    // 彼方和播放器会共享歌词请求。超时覆盖响应头和正文，并让后续来访可以重试。
    const lyric = path === '/lyric' ? new AbortController() : undefined;
    const timer = lyric && setTimeout(() => lyric.abort(), 5_000);
    let res: Response;
    let j;
    try {
      res = await fetch(url, { method: 'POST', headers, body: JSON.stringify(body || {}), ...(lyric ? { signal: lyric.signal } : {}) });
      j = await res.json().catch(error => {
        if (lyric?.signal.aborted) throw error;
        return {};
      });
    } catch (error: any) {
      if (isSongUrl) musicTrace.warn('song-url-proxy-fetch-failed', {
        songId: Number.isFinite(songId) ? songId : null, stage: 'proxy-fetch',
        errorName: String(error?.name || 'unknown').slice(0, 60),
        elapsedMs: Date.now() - started,
        online: typeof navigator !== 'undefined' ? navigator.onLine : null,
      });
      throw error;
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
    if (isSongUrl) {
      let audioHost = '';
      try { audioHost = j?.data?.[0]?.url ? new URL(j.data[0].url).hostname : ''; } catch {}
      musicTrace.info('song-url-proxy-result', {
        songId: Number.isFinite(songId) ? songId : null,
        httpStatus: res.status, apiCode: typeof j?.code === 'number' ? j.code : null,
        hasAudioUrl: typeof j?.data?.[0]?.url === 'string' && !!j.data[0].url.trim(),
        audioHost: audioHost || null,
        quality: body?.level || null, refresh: !!body?.playbackRefreshNonce,
        elapsedMs: Date.now() - started,
      });
    }
    if (!res.ok) {
      const rawErr = j?.error || j?.message || `HTTP ${res.status}`;
      const detail = typeof j?.detail === 'string' ? j.detail.trim() : '';
      if (/risk-control|code=-460|code=-7/i.test(detail)) {
        throw new Error('网易云接口触发风控，请稍后再试');
      }
      throw new Error(rawErr === 'netease upstream fetch failed (all sources)' && detail
        ? `${rawErr} (${detail})`
        : rawErr);
    }
    if (j?.code === -460 || j?.code === -7) {
      throw new Error(j?.message || j?.msg || '网易云接口触发风控，请稍后再试');
    }
    return j;
  },
  // 对外：默认走 TTL 缓存 + in-flight 去重；无匹配规则的 path 会透传
  async call(cfg: MusicCfg, path: string, body: any = {}) {
    return _cachedCall(path, body, cfg.cookie, () => musicApi._raw(cfg, path, body));
  },
  search(cfg: MusicCfg, keyword: string, offset = 0) {
    return musicApi.call(cfg, '/search', { keyword, limit: 30, offset, type: 1 });
  },
  songUrl(cfg: MusicCfg, id: number) {
    return musicApi.call(cfg, '/song/url', { ids: [id], level: cfg.quality });
  },
  /** Retry a broken CDN address without reusing the same local/edge cache entry. */
  songUrlFresh(cfg: MusicCfg, id: number) {
    _invalidateCache('/song/url', cfg.cookie); // ephemeral URLs only, never saved songs.
    return musicApi._raw(cfg, '/song/url', {
      ids: [id], level: cfg.quality, playbackRefreshNonce: `${Date.now()}-${++songUrlRefreshSerial}`,
    });
  },
  lyric(cfg: MusicCfg, id: number) {
    return musicApi.call(cfg, '/lyric', { id });
  },
  loginStatus(cfg: MusicCfg) {
    return musicApi.call(cfg, '/login/status', {});
  },
  userDetail(cfg: MusicCfg, uid: number) {
    return musicApi.call(cfg, '/user/detail', { uid });
  },
  userPlaylist(cfg: MusicCfg, uid: number) {
    return musicApi.call(cfg, '/user/playlist', { uid, limit: 60 });
  },
  userRecord(cfg: MusicCfg, uid: number, type = 1) {
    return musicApi.call(cfg, '/user/record', { uid, type });
  },
  userCloud(cfg: MusicCfg) {
    return musicApi.call(cfg, '/user/cloud', {});
  },
  userSubcount(cfg: MusicCfg) {
    return musicApi.call(cfg, '/user/subcount', {});
  },
  playlistDetail(cfg: MusicCfg, id: number) {
    return musicApi.call(cfg, '/playlist/detail', { id });
  },
  playlistTrackAll(cfg: MusicCfg, id: number, limit = 50, offset = 0) {
    return musicApi.call(cfg, '/playlist/track/all', { id, limit, offset });
  },
  recommendSongs(cfg: MusicCfg) {
    return musicApi.call(cfg, '/recommend/songs', {});
  },
  personalFm(cfg: MusicCfg) {
    return musicApi.call(cfg, '/personal_fm', {});
  },
  dailySignin(cfg: MusicCfg, type = 1) {
    return musicApi.call(cfg, '/daily_signin', { type });
  },
  toplist(cfg: MusicCfg) {
    return musicApi.call(cfg, '/toplist', {});
  },
  loginQrKey(cfg: MusicCfg) {
    return musicApi.call(cfg, '/login/qr/key', {});
  },
  loginQrCreate(cfg: MusicCfg, key: string) {
    return musicApi.call(cfg, '/login/qr/create', { key, qrimg: true });
  },
  loginQrCheck(cfg: MusicCfg, key: string) {
    return musicApi.call(cfg, '/login/qr/check', { key });
  },
  loginCellphone(cfg: MusicCfg, phone: string, captcha: string) {
    return musicApi.call(cfg, '/login/cellphone', { phone, captcha });
  },
  captchaSent(cfg: MusicCfg, phone: string) {
    return musicApi.call(cfg, '/captcha/sent', { phone });
  },
  logout(cfg: MusicCfg) {
    return musicApi.call(cfg, '/logout', {});
  },
};

/* ───────────── Context 定义 ───────────── */
type PlayMode = 'loop' | 'shuffle' | 'single';

interface MusicContextType {
  cfg: MusicCfg;
  setCfg: (next: MusicCfg) => void;
  /** 当前真正在用的服务地址：cfg.workerUrl 留空时 = 中心代理地址 */
  effectiveWorkerUrl: string;

  // 播放队列 / 当前曲
  queue: Song[];
  setQueue: (next: Song[],selectFirst?:boolean) => void;
  idx: number;
  current: Song | null;

  requestedByCharId?: string;
  // 播放状态
  playing: boolean;
  progress: number;
  duration: number;
  loadingSong: boolean;

  // 歌词
  lyric: LyricLine[];
  tlyric: LyricLine[];
  activeLyricIdx: number;

  // 用户
  profile: NeteaseProfile | null;
  profileLoading: boolean;
  setAccountViewOpen: (open: boolean) => void;
  likesStatus: 'loading' | 'ready' | 'error';
  retryAccount: () => void;

  // 操作
  playSong: (song: Song, opts?: { alsoSetQueue?: boolean; replaceQueue?: Song[]; startIdx?: number; requestedByCharId?: string }) => Promise<void>;
  togglePlay: () => void;
  nextSong: () => void;
  prevSong: () => void;
  seek: (pct: number) => void;

  // 播放模式 & 喜欢
  playMode: PlayMode;
  setPlayMode: (m: PlayMode) => void;
  liked: boolean;
  toggleLike: () => Promise<boolean>;

  // 一起听 — 当前哪些 char 和 user 一起听（仅视觉状态，不影响播放）
  // 歌曲切换 / 结束时自动清空
  listeningTogetherWith: string[];
  addListeningPartner: (charId: string) => void;
  removeListeningPartner: (charId: string) => void;
  clearListeningPartners: () => void;
  /** 最近一次一起听途中换歌的记录（供 prompt 注入"察觉换歌"，不触发主动消息） */
  recentTrackChange: RecentTrackChange | null;

  // toast 转发 (解耦)
  toast: (msg: string, type?: 'info' | 'success' | 'error') => void;
  setToastHandler: (h: (msg: string, type?: 'info' | 'success' | 'error') => void) => void;

  // 「一起写的歌」专辑 — 从 写歌 App 同步过来的本地生成歌
  localAlbumSongs: Song[];
  addLocalSong: (song: Song) => void;
  patchSongLyrics: (song: Song, fields: Partial<Song>, overwrite: boolean) => boolean;
  removeLocalSong: (songId: number) => void;
  // 实时重录状态 — 让音乐 App 即使在切到其他界面也能看到"正在重录"提示
  regeneratingId: number | null;
  regeneratingStatus: string;
  markRegenerating: (id: number | null, status?: string) => void;
}

const MusicContext = createContext<MusicContextType | undefined>(undefined);
// Animation consumers sample media time directly. Progress events must not
// re-render the entire desktop or route cross-origin audio through Web Audio.
export const SongClockContext = createContext<{
  track: number;
  playing: boolean;
  time: () => number;
  lyric: LyricLine[];
  duration: number;
  partners: string[];
} | null>(null);
export const MusicPreviewProvider = MusicContext.Provider;

/* ───────────── Provider ───────────── */
export const MusicProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [cfg, setCfgState] = useState<MusicCfg>(loadCfg);
  const setCfg = useCallback((next: MusicCfg) => {
    setCfgState(prev => {
      // 换账号 → 上一个账号的缓存全部失效，避免看到旧账号数据。
      // 换地址那一半由下面 effectiveWorkerUrl 的 effect 统一管（中心地址变化也走那条）。
      if (prev.cookie !== next.cookie) _clearAllCache();
      return next;
    });
    saveCfg(next);
  }, []);

  // 中心地址（设置 → 网络代理）。cfg.workerUrl 留空时用的就是它，进 state 是为了让
  // 设置页显示的"当前生效地址"能跟着变——请求那边不看这份，每次现读中心配置。
  const [centralWorkerUrl, setCentralWorkerUrl] = useState<string>(getProxyWorkerUrl);
  useEffect(() => {
    const onProxyChanged = () => {
      setCentralWorkerUrl(getProxyWorkerUrl());
      // 中心变了会带动存量迁移（存的地址正好等于新中心 → 收敛成"跟随"），重读一次。
      setCfgState(prev => {
        const next = loadCfg();
        return next.workerUrl === prev.workerUrl ? prev : next;
      });
    };
    window.addEventListener(PROXY_WORKER_CHANGED_EVENT, onProxyChanged);
    return () => window.removeEventListener(PROXY_WORKER_CHANGED_EVENT, onProxyChanged);
  }, []);

  const effectiveWorkerUrl = resolveMusicWorkerUrl(cfg, centralWorkerUrl);
  // 生效地址真的变了 → 上一个地址拉回来的东西全部作废（首次挂载不算变）
  const lastWorkerUrlRef = useRef(effectiveWorkerUrl);
  useEffect(() => {
    if (lastWorkerUrlRef.current === effectiveWorkerUrl) return;
    lastWorkerUrlRef.current = effectiveWorkerUrl;
    _clearAllCache();
  }, [effectiveWorkerUrl]);

  const initialState = useMemo(loadState, []);
  const [queue, setQueueState] = useState<Song[]>(initialState.queue);
  const [idx, setIdx] = useState<number>(initialState.idx);
  const current = idx >= 0 && idx < queue.length ? queue[idx] : null;

  // 「一起写的歌」本地专辑 — 由写歌 App 同步过来的 ACE-Step / MiniMax 出歌
  const [localAlbumSongs, setLocalAlbumSongs] = useState<Song[]>(loadLocalAlbum);
  const localAlbumRef=useRef(localAlbumSongs);
  localAlbumRef.current=localAlbumSongs;
  const addLocalSong = useCallback((song: Song) => {
    const next=[song,...localAlbumRef.current.filter(s=>s.id!==song.id)];
    localStorage.setItem(LS_LOCAL_ALBUM_KEY,JSON.stringify(next));
    localAlbumRef.current=next;
    setLocalAlbumSongs(next);
    setQueueState(prev=>prev.map(item=>item.id===song.id?song:item));
  }, []);
  const patchSongLyrics = useCallback((song: Song, fields: Partial<Song>, overwrite: boolean) => {
    const same = (item: Song) => item.id === song.id || !!song.remoteAudioUrl && item.remoteAudioUrl === song.remoteAudioUrl || !!song.localAssetKey && item.localAssetKey === song.localAssetKey;
    const patch = (item: Song) => same(item) && (overwrite || !item.localLyrics?.trim()) ? {...item, ...fields} : item;
    const album = localAlbumRef.current.map(patch);
    localStorage.setItem(LS_LOCAL_ALBUM_KEY, JSON.stringify(album));
    localAlbumRef.current = album; setLocalAlbumSongs(album);
    setQueueState(items => items.map(patch));
    return true;
  }, []);
  const removeLocalSong = useCallback((songId: number) => {
    setLocalAlbumSongs(prev => {
      const next = prev.filter(s => s.id !== songId);
      saveLocalAlbum(next);
      return next;
    });
  }, []);

  // 重录状态 — 单个 id + 状态文案，跨 App 可见
  const [regeneratingId, setRegeneratingId] = useState<number | null>(null);
  const [regeneratingStatus, setRegeneratingStatus] = useState<string>('');
  const markRegenerating = useCallback((id: number | null, status: string = '') => {
    setRegeneratingId(id);
    setRegeneratingStatus(status);
  }, []);

  const setQueue = useCallback((next: Song[],selectFirst=false) => {
    if(selectFirst&&next.length)setIdx(0);
    setQueueState(next);
  }, []);

  // 队列持久化
  useEffect(() => { saveState(queue, idx); }, [queue, idx]);

  // 响应 localStorage 镜像自愈（lsMirror 回填后派发 storage 事件）或跨标签页同步
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === null || e.key === LS_CFG_KEY) {
        setCfgState(loadCfg());
      }
      if (e.key === null || e.key === LS_STATE_KEY) {
        const nextState = loadState();
        setQueueState(nextState.queue);
        setIdx(nextState.idx);
      }
      if (e.key === null || e.key === LS_LOCAL_ALBUM_KEY) {
        setLocalAlbumSongs(loadLocalAlbum());
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  // 播放
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [requestedByCharId, setRequestedByCharId] = useState<string>();
  const [progress, setProgress] = useState(0);
  const [duration, setDuration] = useState(0);
  const [loadingSong, setLoadingSong] = useState(false);

  // 歌词
  const [lyric, setLyric] = useState<LyricLine[]>([]);
  const [tlyric, setTlyric] = useState<LyricLine[]>([]);
  // Refresh imported lyrics without restarting audio or changing playback progress.
  useEffect(() => {
    if (!current?.lyricTimingMode) return;
    if (!current.localLyrics) { if(current.local){setLyric([]);setTlyric([]);}return; }
    const lines = current.localLyrics.split(/\r?\n/).map(text=>text.trim()).filter(Boolean);
    setLyric(lines.map((text,i)=>({text,t:current.lyricTimingMode==='synced' ? current.lyricLineTimings?.[i] ?? 0 : 0})));
    setTlyric([]);
  }, [current?.id, current?.localLyrics, current?.lyricTimingMode, current?.lyricLineTimings]);
  const activeLyricIdx = useMemo(() => {
    if (!lyric.length || (current?.lyricTimingMode==='plain' && !current.lyricLineTimings?.length)) return -1;
    let i = -1;
    for (let k = 0; k < lyric.length; k++) if (lyric[k].t <= progress) i = k; else break;
    return i;
  }, [lyric, progress, current]);

  // toast 转发
  const toastHandlerRef = useRef<(msg: string, type?: 'info' | 'success' | 'error') => void>(() => {});
  const toast = useCallback((msg: string, type: 'info' | 'success' | 'error' = 'info') => {
    try { toastHandlerRef.current(msg, type); } catch {}
  }, []);
  const setToastHandler = useCallback((h: (msg: string, type?: 'info' | 'success' | 'error') => void) => {
    toastHandlerRef.current = h;
  }, []);

  // 用户信息
  const [accountViewOpen, setAccountViewOpen] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const retryAccount = () => {
    _invalidateCache('/login/status', cfg.cookie);
    _invalidateCache('/likelist', cfg.cookie);
    setAttempt(n => n + 1);
  };
  // 账号接口只依赖凭据和服务地址；切歌和调整音质无需重新读取。
  const account = useMemo(() => ({ ...MUSIC_DEFAULT_CFG, cookie: cfg.cookie, workerUrl: effectiveWorkerUrl }),
    [cfg.cookie, effectiveWorkerUrl]);
  const [profileResult, setProfileResult] = useState<{ account: MusicCfg; value: NeteaseProfile | null } | null>(null);
  const [likesResult, setLikesResult] = useState<{ account: MusicCfg; ids: Set<number> | null } | null>(null);
  useEffect(() => {
    setProfileResult(null);
    setLikesResult(null);
    if (!accountViewOpen || !account.cookie) return;
    let active = true;
    musicApi.loginStatus(account).then(r => {
      const p = r?.data?.profile || r?.profile;
      if (active) setProfileResult({ account, value: p ? {
        userId: p.userId,
        nickname: p.nickname || '',
        avatarUrl: toHttps(p.avatarUrl || ''),
        signature: p.signature || '',
        backgroundUrl: toHttps(p.backgroundUrl || ''),
        vipType: p.vipType ?? 0,
        province: p.province,
        gender: p.gender,
        followeds: p.followeds,
        follows: p.follows,
        eventCount: p.eventCount,
        playlistCount: p.playlistCount,
      } : null });
    }).catch(() => { if (active) setProfileResult({ account, value: null }); });
    musicApi.call(account, '/likelist', {}).then(r => {
      const ids = r?.ids ?? r?.data?.ids;
      if (active) setLikesResult({ account, ids: Array.isArray(ids) ? new Set<number>(ids) : null });
    }).catch(() => { if (active) setLikesResult({ account, ids: null }); });
    return () => { active = false; };
  }, [accountViewOpen, account, attempt]);
  const profile = profileResult?.account === account ? profileResult.value : null;
  const profileLoading = !!account.cookie && profileResult?.account !== account;
  const likedSet = likesResult?.account === account ? likesResult.ids : undefined;
  const likesStatus = likedSet === undefined ? 'loading' : likedSet === null ? 'error' : 'ready';

  // 「喜欢」逻辑分两条路:
  //   - 网易云歌 → 走 likelist API
  //   - 本地歌 → 在 localAlbum 里就算喜欢，不在就不喜欢；toggle = add/remove
  const liked = !!current && (
    current.local
      ? localAlbumSongs.some(s => s.id === current.id)
      : !!likedSet?.has(current.id)
  );
  const toggleLike = useCallback(async () => {
    if (!current) return false;
    // ── 本地歌：toggle from album ──
    if (current.local) {
      const inAlbum = localAlbumSongs.some(s => s.id === current.id);
      if (inAlbum) {
        removeLocalSong(current.id);
        toast('已从「一起写的歌」移除', 'info');
      } else {
        addLocalSong(current);
        toast('已加入「一起写的歌」', 'success');
      }
      return true;
    }
    // ── 网易云歌 ──
    if (!cfg.cookie) { toast('需要登录网易云账号', 'error'); return false; }
    if (!likedSet) return false;
    const willLike = !likedSet.has(current.id);
    try {
      await musicApi.call(cfg, '/like', { id: current.id, like: willLike });
      _invalidateCache('/likelist', cfg.cookie);
      setLikesResult(prev => {
        if (prev?.account !== account || !prev.ids) return prev;
        const next = new Set(prev.ids);
        if (willLike) next.add(current.id); else next.delete(current.id);
        return { account, ids: next };
      });
      toast(willLike ? '已添加到喜欢' : '已取消喜欢', 'success');
      return true;
    } catch (e: any) {
      toast(`喜欢失败: ${e.message}`, 'error');
      return false;
    }
  }, [current, cfg, account, likedSet, localAlbumSongs, addLocalSong, removeLocalSong, toast]);

  // 播放模式
  const [playMode, setPlayMode] = useState<PlayMode>('loop');

  // 一起听 - char 加入后在 miniPlayer / 播放页显示徽标；切歌 / 结束自动清空
  const [listeningTogetherWith, setListeningTogetherWith] = useState<string[]>([]);
  const addListeningPartner = useCallback((charId: string) => {
    setListeningTogetherWith(prev => prev.includes(charId) ? prev : [...prev, charId]);
  }, []);
  const removeListeningPartner = useCallback((charId: string) => {
    setListeningTogetherWith(prev => prev.filter(id => id !== charId));
  }, []);
  const clearListeningPartners = useCallback(() => {
    setListeningTogetherWith(prev => prev.length ? [] : prev);
  }, []);

  // 切歌后清空上一首的"一起听"。只结束状态，不触发主动消息 ——
  // 换歌信息记进 recentTrackChange，char 下一轮正常回复时经 prompt 注入察觉，
  // 自行决定是否重新加入。
  const previousSongRef = useRef<Song | null>(null);
  const listeningTogetherRef = useRef(listeningTogetherWith);
  listeningTogetherRef.current = listeningTogetherWith;
  const [recentTrackChange, setRecentTrackChange] = useState<RecentTrackChange | null>(null);
  useEffect(() => {
    const previousSong = previousSongRef.current;
    if (previousSong && previousSong.id !== current?.id) {
      const wasListening = listeningTogetherRef.current;
      if (wasListening.length > 0) {
        setRecentTrackChange({
          previousSong: { id: previousSong.id, name: previousSong.name, artists: previousSong.artists },
          charIds: [...wasListening],
          at: Date.now(),
        });
      }
      setListeningTogetherWith([]);
    }
    previousSongRef.current = current;
  }, [current]);

  // 前进/后退 refs (避免循环依赖 & audio 事件闭包陷阱)
  const queueRef = useRef(queue); queueRef.current = queue;
  const idxRef = useRef(idx); idxRef.current = idx;
  const modeRef = useRef(playMode); modeRef.current = playMode;
  const cfgRef = useRef(cfg); cfgRef.current = cfg;
  const endedHandlerRef = useRef<() => void>(() => {});
  const failedHandlerRef = useRef<(error?:any) => void>(() => {});
  const activeAudioSourceRef = useRef<string | null>(null);
  const completedSourceRef = useRef<PlaybackSource>();
  const playAttemptRef = useRef(0);
  const networkRetryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const failedSongsRef = useRef(new Set<number>());
  const wantsPlaybackRef = useRef(false);
  const recoveredPauseRef = useRef(false);
  const requestPause = useCallback(() => {
    wantsPlaybackRef.current = false;
    if (networkRetryTimerRef.current !== null || !activeAudioSourceRef.current) {
      if (networkRetryTimerRef.current !== null) clearTimeout(networkRetryTimerRef.current);
      networkRetryTimerRef.current = null;
      playAttemptRef.current += 1;
      activeAudioSourceRef.current = null;
      completedSourceRef.current = undefined;
    }
    audioRef.current?.pause();
    setPlaying(false);
    setLoadingSong(false);
  }, []);

  // 初始化 audio（仅 Provider 生命周期创建一次）
  useEffect(() => {
    const a = new Audio();
    a.preload = 'metadata';
    // 注意: 不要设置 crossOrigin — NetEase CDN 没有 CORS 头，会变成静默加载失败
    audioRef.current = a;

    let watchTimer: ReturnType<typeof setTimeout> | null = null;
    let lastTime = 0, lastProgressAt = Date.now(), watchAttempt = -1;
    let observedPlayback = false, endHandled = false;
    const active = () => wantsPlaybackRef.current && !!activeAudioSourceRef.current &&
      a.src === activeAudioSourceRef.current && networkRetryTimerRef.current === null;
    const stopWatch = () => {
      if (watchTimer !== null) clearTimeout(watchTimer);
      watchTimer = null;
    };
    const syncAttempt = () => {
      if (watchAttempt !== playAttemptRef.current) {
        watchAttempt = playAttemptRef.current;
        recoveredPauseRef.current = false;
        observedPlayback = false;
        endHandled = false;
        lastTime = a.currentTime;
        lastProgressAt = Date.now();
      }
    };
    const scheduleWatch = () => {
      if (!active() || watchTimer !== null) return;
      watchTimer = setTimeout(() => { watchTimer = null; checkPlayback(); }, 2000);
    };
    const onPlay = () => {
      if (!active()) {
        if (!wantsPlaybackRef.current) a.pause();
        return;
      }
      syncAttempt();
      observedPlayback = true;
      if (!a.ended) endHandled = false;
      lastTime = a.currentTime;
      lastProgressAt = Date.now();
      setPlaying(true);
      scheduleWatch();
    };
    const onPause = () => {
      setPlaying(!a.paused);
      if (active()) scheduleWatch(); else stopWatch();
    };
    const onTime = () => setProgress(a.currentTime);
    const onMeta = () => setDuration(a.duration || 0);
    // 播放出错 → 清掉 playing 状态 + 清掉"一起听"伙伴（防止 UI 卡在残留状态）
    const onErr = () => {
      // Never count teardown/no-source errors as failure of the newly queued song.
      if(a.error && activeAudioSourceRef.current && a.src === activeAudioSourceRef.current)
        failedHandlerRef.current(a.error);
    };
    const finishTrack = (nativeEnded: boolean) => {
      if (!active()) return;
      syncAttempt();
      if (endHandled) return;
      endHandled = true;
      stopWatch();
      try {
        const source=completedSourceRef.current;
        const partners=source && previousSongRef.current?.id===source.song.id ? listeningTogetherRef.current : [];
        const event=completedPlayback(source,playAttemptRef.current,activeAudioSourceRef.current,a.src,nativeEnded && a.ended,partners);
        if(event)void rememberCompletedPlayback(event).catch(()=>{});
      }catch{/* the optional Yiyu link must never block next track */}
      endedHandlerRef.current();
    };
    const onEnd = () => {
      if (a.ended) finishTrack(true);
    };
    function checkPlayback() {
      if (!active()) { stopWatch(); return; }
      syncAttempt();
      if (a.ended) { finishTrack(true); return; }
      if (observedPlayback && a.paused && !a.seeking && Number.isFinite(a.duration) &&
          a.duration > 0 && a.currentTime >= a.duration) {
        // A missing ended event may advance at the actual media boundary, but
        // must not produce a synthetic completed-playback hint for Yiyu.
        finishTrack(false);
        return;
      }
      if (a.currentTime !== lastTime) {
        lastTime = a.currentTime;
        lastProgressAt = Date.now();
      }
      if (observedPlayback && a.paused && !a.seeking && !a.error) {
        if (!recoveredPauseRef.current) {
          recoveredPauseRef.current = true;
          musicTrace.info('track-resume-unexpected-pause', {songId: completedSourceRef.current?.song.id ?? null});
          const attempt = playAttemptRef.current;
          void a.play().catch(error => {
            if (attempt !== playAttemptRef.current || !active()) return;
            wantsPlaybackRef.current = false;
            setPlaying(false);
            musicTrace.warn('track-resume-failed', {errorName:String(error?.name || 'unknown').slice(0,60)});
          });
        } else if (Date.now() - lastProgressAt >= 8000) {
          wantsPlaybackRef.current = false;
          stopWatch();
          return;
        }
      } else if (observedPlayback && !a.paused && !a.seeking && !a.error &&
          a.readyState < 3 && Date.now() - lastProgressAt >= 20000 &&
          completedSourceRef.current && !completedSourceRef.current.song.local) {
        a.pause();
        failedHandlerRef.current({code:2,message:'audio network stalled'});
        return;
      }
      scheduleWatch();
    }
    const onReturn = () => { if (active()) checkPlayback(); };

    a.addEventListener('play', onPlay);
    a.addEventListener('pause', onPause);
    a.addEventListener('timeupdate', onTime);
    a.addEventListener('loadedmetadata', onMeta);
    a.addEventListener('error', onErr);
    a.addEventListener('ended', onEnd);
    a.addEventListener('waiting', scheduleWatch);
    a.addEventListener('stalled', scheduleWatch);
    document.addEventListener('visibilitychange', onReturn);
    window.addEventListener('pageshow', onReturn);

    return () => {
      wantsPlaybackRef.current = false;
      stopWatch();
      a.removeEventListener('waiting', scheduleWatch);
      a.removeEventListener('stalled', scheduleWatch);
      document.removeEventListener('visibilitychange', onReturn);
      window.removeEventListener('pageshow', onReturn);
      playAttemptRef.current += 1;
      if (networkRetryTimerRef.current !== null) {
        clearTimeout(networkRetryTimerRef.current);
        networkRetryTimerRef.current = null;
      }
      a.removeEventListener('play', onPlay);
      a.removeEventListener('pause', onPause);
      a.removeEventListener('timeupdate', onTime);
      a.removeEventListener('loadedmetadata', onMeta);
      a.removeEventListener('error', onErr);
      a.removeEventListener('ended', onEnd);
      try { a.pause(); a.src = ''; } catch {}
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Audio URL proxy failures are transient. Wait rather than hammering the same upstream.
  const NETWORK_RETRY_DELAY_MS = 3000;
  const MAX_NETWORK_RETRIES = 3;

  // 播放单曲
  const playSong = useCallback(async (song: Song, opts: { alsoSetQueue?: boolean; replaceQueue?: Song[]; startIdx?: number; recovering?:boolean; freshUrl?:boolean; networkRetryCount?:number; requestedByCharId?: string } = {}):Promise<void> => {
    const { alsoSetQueue = true, replaceQueue, startIdx } = opts;
    setRequestedByCharId(opts.requestedByCharId);
    wantsPlaybackRef.current=true;
    const attempt=++playAttemptRef.current;
    // A manual song change, queue navigation or a fresh retry invalidates earlier timers.
    if (networkRetryTimerRef.current !== null) {
      clearTimeout(networkRetryTimerRef.current);
      networkRetryTimerRef.current = null;
    }
    if(!opts.recovering)failedSongsRef.current.clear();
    let handled=false;
    let retryScheduled=false;
    const failed=(error?:any)=>{
      if(attempt!==playAttemptRef.current || handled || !wantsPlaybackRef.current)return;
      // MEDIA_ERR_ABORTED (code 1) is an expected result of switching tracks,
      // not evidence that the replacement track cannot play.
      const code=Number(error?.code);
      if(error?.name==='AbortError' || code===1)return;
      if(error?.name==='NotAllowedError'){wantsPlaybackRef.current=false;setPlaying(false);setLoadingSong(false);toast('请点击播放以继续音乐','info');return;}
      handled=true;
      completedSourceRef.current=undefined;
      const reason=String(error?.message || '');
      const serviceFailure = error?.name==='TypeError'
        || /(?:Failed to fetch|NetworkError|network error|timed? ?out|timeout|HTTP 5[0-9][0-9]|HTTP 429|upstream fetch failed|all sources)/i.test(reason);
      const audioNetworkFailure=code===2;
      const urlExpiredOrUnsupported=code===4 || error?.name==='NotSupportedError';
      const emptyUrl=error?.missingSongUrl===true;
      musicTrace.warn('track-failed', {
        songId: song.id,
        stage: !song.local && !activeAudioSourceRef.current ? 'address-fetch' : 'audio-load',
        mediaCode: Number.isFinite(code) ? code : null,
        errorName: String(error?.name || 'unknown').slice(0, 60),
        emptyUrl, serviceFailure, audioNetworkFailure, urlExpiredOrUnsupported,
        freshRetry: !!opts.freshUrl, networkRetryCount: opts.networkRetryCount || 0, local: !!song.local,
        online: typeof navigator !== 'undefined' ? navigator.onLine : null,
      });
      // Keep the user's original automatic skip, but let transient network / 502
      // failures recover first: 3 retries, spaced 3s apart (4 requests total).
      // Other bad/expired URLs retain the existing single immediate refresh.
      const networkFailure = !song.local && (audioNetworkFailure || serviceFailure);
      const retriesDone = Math.max(0, opts.networkRetryCount || 0);
      if (networkFailure && retriesDone < MAX_NETWORK_RETRIES) {
        retryScheduled=true;
        setPlaying(false);setLoadingSong(true);
        musicTrace.info('track-retry-address', {
          songId:song.id, reason:audioNetworkFailure?'audio-network':'proxy-network',
          retryNumber:retriesDone+1, maxRetries:MAX_NETWORK_RETRIES, delayMs:NETWORK_RETRY_DELAY_MS,
        });
        if (retriesDone === 0) toast('音乐网络波动，正在间隔 3 秒重试这首歌','info');
        networkRetryTimerRef.current=setTimeout(()=>{
          networkRetryTimerRef.current=null;
          if(attempt!==playAttemptRef.current)return; // User changed tracks or provider unmounted.
          void playSong(song,{alsoSetQueue:false,recovering:true,freshUrl:true,
            networkRetryCount:retriesDone+1,requestedByCharId:opts.requestedByCharId});
        },NETWORK_RETRY_DELAY_MS);
        return;
      }
      if(!song.local && !opts.freshUrl && (emptyUrl || urlExpiredOrUnsupported)){
        setPlaying(false);setLoadingSong(true);
        musicTrace.info('track-retry-address', {
          songId:song.id, reason:emptyUrl?'empty-url':'audio-unsupported', retryNumber:1, delayMs:0,
        });
        void playSong(song,{alsoSetQueue:false,recovering:true,freshUrl:true,requestedByCharId:opts.requestedByCharId});
        return;
      }
      if(networkFailure)musicTrace.warn('network-retries-exhausted', {
        songId:song.id, retries:retriesDone, nextAction:'auto-skip',
      });
      if(failedSongsRef.current.has(song.id))return;
      failedSongsRef.current.add(song.id);
      setPlaying(false);setLoadingSong(false);setListeningTogetherWith([]);
      const q=queueRef.current,cur=q.findIndex(s=>s.id===song.id);
      const next=Array.from({length:q.length},(_,i)=>(Math.max(0,cur)+i+1)%q.length).find(i=>!failedSongsRef.current.has(q[i].id));
      if(next===undefined){wantsPlaybackRef.current=false;activeAudioSourceRef.current=null;toast('当前队列歌曲均无法播放，已暂停','error');return;}
      musicTrace.info('track-auto-skipped', { songId:song.id, nextSongId:q[next].id, mediaCode:Number.isFinite(code)?code:null });
      toast('播放失败，已跳过这首歌','info');idxRef.current=next;setIdx(next);
      void playSong(q[next],{alsoSetQueue:false,recovering:true});
    };
    // During teardown/async URL lookup, a late error from the previous source must
    // not call the handler for the newly selected track.
    failedHandlerRef.current=()=>{};
    activeAudioSourceRef.current=null;
    completedSourceRef.current=undefined;
    if(audioRef.current){
      const a=audioRef.current, previous=a.src;
      a.pause();
      a.removeAttribute('src');
      // Do NOT call a.load() with an empty src: on some phone browsers it fires
      // a media error which formerly cascaded into skipping the next queued track.
      if(previous.startsWith('blob:'))URL.revokeObjectURL(previous);
    }

    if (replaceQueue) {
      queueRef.current=replaceQueue;
      setQueueState(replaceQueue);
      idxRef.current=typeof startIdx==='number'?startIdx:replaceQueue.findIndex(s=>s.id===song.id);
      setIdx(typeof startIdx === 'number' ? startIdx : replaceQueue.findIndex(s => s.id === song.id));
    } else if (alsoSetQueue) {
      const qnow = queueRef.current;
      const existing = qnow.findIndex(s => s.id === song.id);
      if (existing >= 0) {
        idxRef.current=existing;setIdx(existing);
      } else {
        queueRef.current=[...qnow,song];setQueueState(queueRef.current);
        idxRef.current=qnow.length;setIdx(qnow.length);
      }
    }

    setLoadingSong(true); setLyric([]); setTlyric([]); setProgress(0); setDuration(0);
    try {
      // ── Local-source branch ── 本地生成的歌（写歌 App 出歌）从 IndexedDB 取 blob
      if (song.local && (song.localAssetKey || song.remoteAudioUrl)) {
        const a = audioRef.current!;
        const entry = song.localAssetKey ? await musicAsset(song.localAssetKey).catch(() => null) as
          | { blob?: Blob; mimeType?: string }
          | Blob
          | null : null;
        if(attempt!==playAttemptRef.current)return;
        const blob: Blob | null = entry instanceof Blob ? entry : (entry?.blob instanceof Blob ? entry.blob : null);
        if (!blob && !song.remoteAudioUrl) {
          throw Error('本地歌曲文件丢失');
        }
        const prevSrc = a.src;
        if (prevSrc.startsWith('blob:')) URL.revokeObjectURL(prevSrc);
        if(song.remoteAudioUrl && new URL(song.remoteAudioUrl).protocol!=='https:')throw Error('歌曲链接需要使用 HTTPS');
        a.src = song.remoteAudioUrl || URL.createObjectURL(blob!);
        activeAudioSourceRef.current = a.src;
        completedSourceRef.current={song:{...song},source:a.src,attempt,requestedByCharId:opts.requestedByCharId};
        failedHandlerRef.current=failed;
        a.play().catch(failed);

        // ── 本地歌词时间分布 ──
        // MiniMax / ACE-Step 不返回带时间戳的歌词，但我们写歌时就有原文。
        // 等 metadata 加载完拿到 duration → 把每行歌词均匀铺到时长上，
        // 实现「跟着歌词滚动」的网易云播放器体验。
        if (song.localLyrics) {
          const distribute = () => {
            if(attempt!==playAttemptRef.current)return;
            const dur = a.duration;
            if (!isFinite(dur) || dur <= 0) return;
            const lines = song.localLyrics!
              .split(/\r?\n/)
              .map(l => l.trim())
              // 跳过 [Verse]/[Chorus]/[Bridge] 等章节标记（纯时间标，不显示）
              // 也跳过空行
              .filter(l => l && !/^\[[^\]]+\]$/i.test(l));
            if (lines.length === 0) {
              setLyric([]);
              setTlyric([]);
              return;
            }
            // 用户手动对轴的优先用，没对过用平均分布兜底
            let synced: LyricLine[];
            if (song.lyricLineTimings && song.lyricLineTimings.length === lines.length) {
              synced = lines.map((text, i) => ({
                t: song.lyricLineTimings![i] ?? 0,
                text,
              }));
            } else if (song.lyricTimingMode==='plain') {
              synced = lines.map(text=>({t:0,text}));
            } else {
              const intro = Math.min(2, dur * 0.05);
              const outro = Math.min(3, dur * 0.05);
              const usable = Math.max(dur - intro - outro, dur * 0.6);
              const step = usable / lines.length;
              synced = lines.map((text, i) => ({
                t: intro + i * step,
                text,
              }));
            }
            setLyric(synced);
            setTlyric([]);
          };
          if (a.readyState >= 1 && isFinite(a.duration) && a.duration > 0) {
            distribute();
          } else {
            const onMeta = () => { distribute(); a.removeEventListener('loadedmetadata', onMeta); };
            a.addEventListener('loadedmetadata', onMeta);
          }
        } else {
          setLyric([]);
          setTlyric([]);
        }

        if ('mediaSession' in navigator) {
          try {
            (navigator as any).mediaSession.metadata = new (window as any).MediaMetadata({
              title: song.name,
              artist: song.artists,
              album: song.album,
            });
          } catch {}
        }
        setLoadingSong(false);
        return;
      }

      // Do not wait for the lyrics endpoint before starting audio.
      if(song.localLyrics?.trim()){
        setLyric(song.localLyrics.split(/\r?\n/).filter(x=>x.trim()).map((text,i)=>({text,t:song.lyricLineTimings?.[i]??0})));setTlyric([]);
      }else void musicApi.lyric(cfgRef.current, song.id).then(lyricRes => {
        if(queueRef.current[idxRef.current]?.localLyrics?.trim())return;
        if(attempt!==playAttemptRef.current || !lyricRes)return;
        setLyric(parseLyric(lyricRes?.lrc?.lyric || ''));
        setTlyric(parseLyric(lyricRes?.tlyric?.lyric || ''));
      }).catch(()=>{});
      const urlRes = await (opts.freshUrl
        ? musicApi.songUrlFresh(cfgRef.current, song.id)
        : musicApi.songUrl(cfgRef.current, song.id));
      if(attempt!==playAttemptRef.current)return;
      const url: string | null = urlRes?.data?.[0]?.url || null;
      if (!url) {
        const error=new Error(urlRes?.data?.[0]?.fee && !cfgRef.current.cookie ? '需要会员 cookie' : '暂无播放地址') as Error & { missingSongUrl?: boolean };
        error.missingSongUrl=true;
        throw error;
      }
      const a = audioRef.current!;
      a.src = url.replace(/^http:\/\//i, 'https://');
      activeAudioSourceRef.current = a.src;
      completedSourceRef.current={song:{...song},source:a.src,attempt,requestedByCharId:opts.requestedByCharId};
      failedHandlerRef.current=failed;
      a.play().catch(failed);
      // 媒体会话（锁屏 / 通知栏）
      if ('mediaSession' in navigator) {
        try {
          // 锁屏/通知栏的封面不是 DOM，喂不了 blobref 令牌——那边只认能直接加载的地址。
          // 用户自己上传的歌曲封面存的就是令牌，不解析的话锁屏上是空白（而且不报错）。
          // resolveRefToDataUrl 对非令牌原样返回，所以可以无条件走。
          const artworkSrc = song.albumPic ? await resolveRefToDataUrl(song.albumPic) : '';
          if(attempt!==playAttemptRef.current)return;
          (navigator as any).mediaSession.metadata = new (window as any).MediaMetadata({
            title: song.name,
            artist: song.artists,
            album: song.album,
            artwork: artworkSrc ? [
              { src: artworkSrc, sizes: '300x300', type: 'image/jpeg' },
              { src: artworkSrc, sizes: '512x512', type: 'image/jpeg' },
            ] : [],
          });
        } catch {}
      }
    } catch (e: any) {
      failed(e);
    } finally {
      if(attempt===playAttemptRef.current && !retryScheduled)setLoadingSong(false);
    }
  }, [toast]);

  // 下一首 / 上一首
  const nextSong = useCallback(() => {
    const q = queueRef.current; if (!q.length) return;
    const cur = idxRef.current; if (cur < 0) return;
    let n: number;
    if (modeRef.current === 'shuffle' && q.length > 1) {
      do { n = Math.floor(Math.random() * q.length); } while (n === cur);
    } else if (modeRef.current === 'single') {
      n = cur;
    } else {
      n = (cur + 1) % q.length;
    }
    idxRef.current=n;setIdx(n); playSong(q[n], { alsoSetQueue: false });
  }, [playSong]);

  const prevSong = useCallback(() => {
    const q = queueRef.current; if (!q.length) return;
    const cur = idxRef.current; if (cur < 0) return;
    const n = (cur - 1 + q.length) % q.length;
    idxRef.current=n;setIdx(n); playSong(q[n], { alsoSetQueue: false });
  }, [playSong]);

  // 自动下一首（end 事件）— 通过 ref 转发，以免 useEffect([], []) 闭包陷阱
  useEffect(() => {
    endedHandlerRef.current = () => {
      if (modeRef.current === 'single') {
        const a = audioRef.current; if (a) { a.currentTime = 0; a.play().catch(error=>failedHandlerRef.current(error)); }
        return;
      }
      nextSong();
    };
  }, [nextSong]);

  useEffect(()=>{
    const release=()=>{
      const audio=audioRef.current;
      if(!audio)return;
      requestPause();playAttemptRef.current++;
      const src=audio.getAttribute('src');
      activeAudioSourceRef.current=null;completedSourceRef.current=undefined;
      audio.removeAttribute('src');audio.load();
      if(src?.startsWith('blob:'))URL.revokeObjectURL(src);
    };
    window.addEventListener('music:release-downloads',release);
    return ()=>window.removeEventListener('music:release-downloads',release);
  },[requestPause]);
  const togglePlay = useCallback(() => {
    const a = audioRef.current; if (!a) return;
    // 刷新后 audio 元素是新创建的、尚未设置 src；此时按播放键应根据持久化的队列按需加载当前曲目
    if (!a.src || !activeAudioSourceRef.current) {
      const q = queueRef.current; const i = idxRef.current;
      const cur = i >= 0 && i < q.length ? q[i] : null;
      if (cur) playSong(cur, { alsoSetQueue: false });
      return;
    }
    if (a.paused) {
      wantsPlaybackRef.current=true;recoveredPauseRef.current=false;
      a.play().catch(error=>failedHandlerRef.current(error));
    } else requestPause();
  }, [playSong,requestPause]);

  const seek = useCallback((pct: number) => {
    const a = audioRef.current; if (!a || !duration) return;
    a.currentTime = Math.max(0, Math.min(duration, duration * pct));
  }, [duration]);

  // Media Session handlers (锁屏播放/暂停/上下首)
  useEffect(() => {
    if (!('mediaSession' in navigator)) return;
    const ms = (navigator as any).mediaSession;
    try {
      ms.setActionHandler('play', () => {
        const a = audioRef.current; if (!a) return;
        if (!a.src || !activeAudioSourceRef.current) {
          const q = queueRef.current; const i = idxRef.current;
          const cur = i >= 0 && i < q.length ? q[i] : null;
          if (cur) playSong(cur, { alsoSetQueue: false });
          return;
        }
        wantsPlaybackRef.current=true;recoveredPauseRef.current=false;
        if (a.paused) a.play().catch(error=>failedHandlerRef.current(error));
      });
      ms.setActionHandler('pause', requestPause);
      ms.setActionHandler('nexttrack', () => nextSong());
      ms.setActionHandler('previoustrack', () => prevSong());
      ms.setActionHandler('seekto', (details: any) => {
        const a = audioRef.current; if (!a) return;
        if (typeof details.seekTime === 'number') a.currentTime = details.seekTime;
      });
    } catch { /* ignore */ }
  }, [nextSong, prevSong, playSong,requestPause]);

  // 播放状态同步到 mediaSession
  useEffect(() => {
    if (!('mediaSession' in navigator)) return;
    try { (navigator as any).mediaSession.playbackState = playing ? 'playing' : 'paused'; } catch {}
  }, [playing]);

  // 把当前播放状态写到模块级快照，供非 React 调用者（OSContext.runProactive
  // 等位于 MusicProvider 上层的代码）读取。useMusic() 在那一层用不了。
  useEffect(() => {
    __musicPlaybackSnapshot = {
      requestedByCharId,
      current,
      playing,
      lyric,
      activeLyricIdx,
      listeningTogetherWith,
      cfg,
      recentTrackChange,
    };
  }, [current, playing, lyric, activeLyricIdx, listeningTogetherWith, cfg, recentTrackChange, requestedByCharId]);

  // 把整组 musicHooks 写到模块级 slot — useChatAI 和 activeMsgRuntime 都从这里取.
  // current / addListeningPartner 变化时刷新闭包, 保证读到的是最新 React state.
  // addSongToCharPlaylist 直接落 DB, 落完广播 'char-music-profile-updated' 让 OSContext
  // 把新歌单同步回内存里的角色 (顺带刷主动消息 2.0 的云端快照).
  useEffect(() => {
    __musicHooks = {
      getListeningSnapshot: () => {
        if (!current) return null;
        return {
          songId: current.id,
          name: current.name,
          artists: current.artists,
          album: current.album,
          albumPic: current.albumPic,
          duration: current.duration,
          fee: current.fee,
        };
      },
      joinListeningTogether: (cid: string) => {
        addListeningPartner(cid);
        // 原版一起听仅更新伙伴状态。真实音频分析由聊天上下文管线按用户开关触发，
        // 防止这里后台抢先生成主观日记、造成主模型在分析完成前回复。

      },
      addSongToCharPlaylist: async (cid, song, target) => {
        try {
          const all = await DB.getAllCharacters();
          const targetChar = all.find(c => c.id === cid);
          if (!targetChar) return null;
          const profile = targetChar.musicProfile;
          if (!profile) return null;

          const now = Date.now();
          let playlists = profile.playlists.slice();
          let chosenIdx = -1;
          let created = false;

          if (target?.kind === 'new') {
            // 新建歌单 — 标题去重（已存在同名就当成 existing 处理）
            const dup = playlists.findIndex(p =>
              p.title.trim().toLowerCase() === target.title.trim().toLowerCase());
            if (dup >= 0) {
              chosenIdx = dup;
            } else {
              playlists.push({
                id: `pl-${now}-${playlists.length}`,
                title: target.title.trim(),
                description: (target.description || '').trim(),
                coverStyle: `gradient-0${(playlists.length % 6) + 1}`,
                songs: [],
                createdAt: now,
                updatedAt: now,
              });
              chosenIdx = playlists.length - 1;
              created = true;
            }
          } else if (target?.kind === 'existing') {
            const t = target.title.trim().toLowerCase();
            chosenIdx = playlists.findIndex(p => p.title.trim().toLowerCase() === t);
            if (chosenIdx < 0) chosenIdx = playlists.findIndex(p =>
              p.title.trim().toLowerCase().includes(t) || t.includes(p.title.trim().toLowerCase()));
            if (chosenIdx < 0 && playlists.length > 0) chosenIdx = 0;
          } else {
            if (playlists.length > 0) chosenIdx = 0;
          }

          if (chosenIdx < 0) {
            playlists.push({
              id: `pl-${now}-0`,
              title: '我喜欢的音乐',
              description: '',
              coverStyle: 'gradient-01',
              songs: [],
              createdAt: now,
              updatedAt: now,
            });
            chosenIdx = 0;
            created = true;
          }

          const pl = playlists[chosenIdx];
          if (pl.songs.find(s => s.id === song.id)) {
            return { playlistTitle: pl.title, created: false };
          }
          const updatedPl = { ...pl, songs: [...pl.songs, song], updatedAt: now };
          playlists[chosenIdx] = updatedPl;

          const updatedProfile = { ...profile, playlists, updatedAt: now };
          await DB.saveCharacter({ ...targetChar, musicProfile: updatedProfile });
          // 只落 DB 的话内存里那份角色还是旧歌单: 之后随便哪个 updateCharacter 都会拿旧内存
          // 合并写回, 把刚加的歌反向抹掉 (情绪 buff 踩过同一个坑); 主动消息 2.0 的云端快照
          // 也会停在加歌之前, 角色到点还当这首歌没收藏过。交给 OSContext 的监听补这两件事。
          window.dispatchEvent(new CustomEvent('char-music-profile-updated', {
            detail: { charId: cid, musicProfile: updatedProfile },
          }));
          return { playlistTitle: pl.title, created };
        } catch {
          return null;
        }
      },
    };
  }, [current, addListeningPartner]);

  const value: MusicContextType = {
    cfg, setCfg, effectiveWorkerUrl,
    queue, setQueue, idx, current,
    requestedByCharId, playing, progress, duration, loadingSong,
    lyric, tlyric, activeLyricIdx,
    profile, profileLoading, setAccountViewOpen, likesStatus, retryAccount,
    playSong, togglePlay, nextSong, prevSong, seek,
    playMode, setPlayMode,
    liked, toggleLike,
    listeningTogetherWith, addListeningPartner, removeListeningPartner, clearListeningPartners,
    recentTrackChange,
    toast, setToastHandler,
    localAlbumSongs, addLocalSong, patchSongLyrics, removeLocalSong,
    regeneratingId, regeneratingStatus, markRegenerating,
  };

  __musicControl = { playSong };
  const clock = useMemo(() => current ? {
    track: current.id, playing: playing && !loadingSong,
    time: () => audioRef.current?.currentTime ?? 0,
    lyric, duration, partners: listeningTogetherWith,
  } : null, [current, playing, loadingSong, lyric, duration, listeningTogetherWith]);
  return <MusicContext.Provider value={value}>
    <SongClockContext.Provider value={clock}>{children}</SongClockContext.Provider>
  </MusicContext.Provider>;
};

export const useMusic = (): MusicContextType => {
  const ctx = useContext(MusicContext);
  if (!ctx) throw new Error('useMusic must be used within MusicProvider');
  return ctx;
};
