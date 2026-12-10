import { assertCode, type WorkroomCode } from "../workroom/schema";
import type { DoodleDrawing } from "./doodle";
export const YIYU_STORE = "yiyu_records";
export const YIYU_CHANGED = "yiyu-changed";
export const TYPES = [
  "text",
  "photo",
  "video",
  "music",
  "lyrics",
  "voice",
  "singing",
  "doodle",
  "object",
] as const;
export type ContentType = (typeof TYPES)[number];
export interface Design extends WorkroomCode {
  name: string;
  description: string;
}
export interface Space {
  id: string;
  charId: string;
  kind: "space";
  generation: string;
  at: number;
  revision: number;
  enabled: boolean;
  current: string | null;
  displayLimit: number;
  pinLimit: number;
  dailyLlmLimit?: number;
  dailyActivityLimit?: number;
}
export interface Version {
  id: string;
  charId: string;
  kind: "version" | "draft";
  at: number;
  design: Design;
  startupReport?: { at: number; errors: string[]; notes: string };
}
/** Durable recording reference. Never contains a temporary URL or an asset key. */
export interface MusicReference {
  songId: number;
  artists: string;
  album: string;
  source: "netease" | "library";
  fingerprint?: string;
}
export function validMusicReference(value: unknown): value is MusicReference {
  const v = value as MusicReference;
  return !!v && typeof v === "object" && !Array.isArray(v) &&
    Object.keys(v).every(k => ["songId", "artists", "album", "source", "fingerprint"].includes(k)) &&
    Number.isSafeInteger(v.songId) && v.songId !== 0 &&
    typeof v.artists === "string" && v.artists.length <= 1000 &&
    typeof v.album === "string" && v.album.length <= 1000 &&
    (v.source === "netease" ? v.songId > 0 && v.fingerprint === undefined :
      v.source === "library" && typeof v.fingerprint === "string" && /^[a-f0-9]{64}$/.test(v.fingerprint));
}
export interface Item {
  id: string;
  charId: string;
  kind: "item";
  at: number;
  type: ContentType;
  author: "user" | "char";
  text: string;
  title: string;
  pinned: boolean;
  archived: boolean;
  shelf: "current" | "history";
  requestId: string;
  discoveredAt?: number;
  charCollected?: boolean;
  music?: MusicReference;
  drawing?: DoodleDrawing;
}
/** Private user data is never part of a character projection. */
export interface Favorite {
  id: string;
  charId: string;
  kind: "favorite";
  at: number;
  itemId: string;
}
export interface Call {
  id: string;
  charId: string;
  kind: "call";
  at: number;
  day: string;
  status: "reserved" | "success" | "failed";
  model: string;
  error?: string;
  usage?: {
    prompt?: number;
    completion?: number;
    total?: number;
    cached?: number;
    cacheWrite?: number;
  };
  endpoint?: string;
}
export interface Activity {
  id: string;
  charId: string;
  kind: "activity";
  at: number;
  generation: string;
  activityDay: string;
  action: string;
  text: string;
  result: unknown;
  notice?: "pending" | "dismissed";
}
export type Row = Space | Version | Item | Favorite | Call | Activity;
export const result = <T>(r: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
export const complete = (tx: IDBTransaction) =>
  new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error || Error("一隅事务取消"));
    tx.onerror = () => reject(tx.error || Error("一隅保存失败"));
  });
export function createYiyuStore(db: IDBDatabase, upgrade: IDBTransaction) {
  const s = db.objectStoreNames.contains(YIYU_STORE)
    ? upgrade.objectStore(YIYU_STORE)
    : db.createObjectStore(YIYU_STORE, { keyPath: "id" });
  if (!s.indexNames.contains("charId")) s.createIndex("charId", "charId");
  if (!s.indexNames.contains("shelfTime"))
    s.createIndex("shelfTime", ["charId", "shelf", "at", "id"]);
  if (!s.indexNames.contains("activityDay"))
    s.createIndex("activityDay", ["charId", "activityDay"]);
  if (!s.indexNames.contains("notice")) s.createIndex("notice", "notice");
  if (!s.indexNames.contains("callDay"))
    s.createIndex("callDay", ["charId", "day"]);
  if (!s.indexNames.contains("kindTime"))
    s.createIndex("kindTime", ["charId", "kind", "at", "id"]);
}
export function readDesign(value: unknown): Design {
  const v = value as Design;
  if (
    !v ||
    typeof v.name !== "string" ||
    !v.name.trim() ||
    v.name.length > 80 ||
    typeof v.description !== "string" ||
    !v.description.trim() ||
    v.description.length > 1000
  )
    throw Error("请填写空间名称与简介");
  assertCode(v);
  return {
    name: v.name.trim(),
    description: v.description.trim(),
    html: v.html,
    css: v.css,
    js: v.js,
  };
}
export function portableDesign(design: Design) {
  return { format: "sully-yiyu", version: 1, design: readDesign(design) };
}
export function importDesign(value: unknown): Design {
  const v = value as any;
  if (v?.format !== "sully-yiyu" || v.version !== 1)
    throw Error("不是一隅美化包");
  return readDesign(v.design);
}
export const defaultDesign: Design = {
  name: "一隅",
  description: "暂时留白的小空间，放下随手留下的日常。",
  html: '<main><div class="light"></div><h1>随手留下</h1><p>一些零碎，慢慢留在这里。</p><section id="items"></section><p id="empty">这里还留着空白。</p></main>',
  css: "html,body{background:#f8f4e9;color:#625e4f}main{padding:24px 20px;position:relative;min-height:100%;overflow:hidden}h1{font:500 26px serif;position:relative}p{font-size:14px;line-height:1.8}.light{position:absolute;inset:-80px -50px auto auto;width:230px;height:230px;background:radial-gradient(ellipse,#dce4bd88,transparent 70%)}section{display:grid;gap:15px;margin-top:25px}button{background:#fffdf8;border:1px solid #e5e4d5;color:inherit;padding:18px;text-align:left;border-radius:4px 16px 16px 16px;font:inherit;white-space:pre-wrap;overflow-wrap:anywhere;box-shadow:0 3px 12px #746c4808}small{display:block;color:#8a9071;margin-bottom:8px}@media(prefers-reduced-motion:reduce){*{animation:none!important}}",
  js: '(async()=>{const p=await yiyu.list({view:"current"});document.querySelector("#empty").hidden=p.items.length>0;for(const i of p.items){const b=document.createElement("button");const l=document.createElement("small");l.textContent=i.author==="user"?"你留下的":"随手留下";b.append(l,document.createTextNode(i.title||i.text));b.onclick=()=>yiyu.openItem(i.id);document.querySelector("#items").append(b);}})().catch(e=>{document.querySelector("#empty").textContent=e.message})',
};
