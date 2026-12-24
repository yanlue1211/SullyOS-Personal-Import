import { assertCode, type WorkroomCode } from "../workroom/schema";
import type { DoodleArtwork } from "./doodle";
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
export const FRAME_THEMES = ["green", "yellow", "blue"] as const;
export type FrameTheme = (typeof FRAME_THEMES)[number];
export const FRAME_NAMES: Record<FrameTheme, string> = { green: "春叶", yellow: "拾星", blue: "浅海" };
export function frameTheme(value: unknown): FrameTheme {
  return FRAME_THEMES.includes(value as FrameTheme) ? value as FrameTheme : "green";
}
export const CABINET_MOTIFS = ["paper","shell","leaf","star","ticket","bottle"] as const;
export type CabinetMotif = (typeof CABINET_MOTIFS)[number];
export const CABINET_NAMES: Record<CabinetMotif,string> = {paper:"纸条",shell:"贝壳",leaf:"叶片",star:"星星",ticket:"票根",bottle:"小瓶"};
export function cabinetMotif(design?: Pick<Design,"name"|"frameTheme"|"cabinetMotif">): CabinetMotif {
  if (design?.cabinetMotif && CABINET_MOTIFS.includes(design.cabinetMotif)) return design.cabinetMotif;
  const name=design?.name||"";
  if (/冰箱|便签|纸条|信笺|手帐/.test(name)) return "paper";
  if (/海洋|海边|海底|贝壳|海岸/.test(name)) return "shell";
  return design?.frameTheme==="blue"?"shell":design?.frameTheme==="yellow"?"star":design?.frameTheme==="green"?"leaf":"paper";
}
export interface CabinetArt { css: string; js: string }
export interface Design extends WorkroomCode {
  /** Optional custom renderer, isolated exactly like the scene; legacy motif is fallback only. */
  cabinetArt?: CabinetArt;
  cabinetMotif?: CabinetMotif;
  frameTheme?: FrameTheme;
  /** Optional version-bound total display cap and themed navigation. */
  sceneCapacity?: number;
  name: string;
  description: string;
}
export type DecorationMode = "standard" | "detailed" | "homeOnly" | "cabinetOnly";
export interface DecorationPartial {
  stageIndex: number;
  at: number;
  raw: string;
  reason: string;
  /** A conflicting continuation is retained separately rather than replacing the usable prefix. */
  lastReply?: string;
  limited?: true;
}
export interface DecorationCheckpoint {
  id: string; generation: string; revision: number; draftAt: number; mode: DecorationMode; text: string;
  /** Absent is the original four-stage detailed plan. Version 2 separates HTML and CSS. */
  stageVersion?: 2;
  parts: string[]; active?: {callId: string; until: number};
  partial?: DecorationPartial;
}
function decorationPartLimit(v:DecorationCheckpoint) {
  return v.mode==="standard"?2:v.mode==="detailed"?(v.stageVersion===2?5:4):1;
}
function validDecorationPartial(v:DecorationCheckpoint){
  const p=v.partial;
  return p===undefined|| (!!p && typeof p==="object" &&
    p.stageIndex===v.parts.length && p.stageIndex<decorationPartLimit(v) &&
    Number.isSafeInteger(p.at)&&p.at>=0 && typeof p.raw==="string"&&!!p.raw.trim()&&p.raw.length<=1600000 &&
    typeof p.reason==="string"&&p.reason.length<=1000 &&
    (p.lastReply===undefined||(typeof p.lastReply==="string"&&p.lastReply.length<=1600000)) &&
    (p.limited===undefined||p.limited===true));
}
export function validDecoration(value: unknown): value is DecorationCheckpoint {
  const v=value as DecorationCheckpoint;
  return !!v && typeof v==="object" && typeof v.id==="string" && /^[a-f0-9-]{36}$/i.test(v.id) &&
    typeof v.generation==="string"&&!!v.generation&&v.generation.length<=200&&
    Number.isSafeInteger(v.revision) && v.revision>=1 && Number.isSafeInteger(v.draftAt) && v.draftAt>=0 &&
    ["standard","detailed","homeOnly","cabinetOnly"].includes(v.mode) && typeof v.text==="string" && v.text.length<=32000 &&
    (v.stageVersion===undefined||(v.stageVersion===2&&v.mode==="detailed")) &&
    Array.isArray(v.parts) && v.parts.length<=decorationPartLimit(v) &&
    v.parts.every(p=>typeof p==="string"&&p.length>0&&p.length<=1600000) &&
    v.parts.reduce((n,p)=>n+p.length,0)<=1800000 && validDecorationPartial(v) &&
    (v.active===undefined||(!!v.active&&typeof v.active.callId==="string"&&/^[a-f0-9-]{36}$/i.test(v.active.callId)&&Number.isSafeInteger(v.active.until)&&v.active.until>=0));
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
  singingDay?:string;
  singingMarker?:string;
  singingTask?:string;
  lastBookingGeneration?:string;
  background?: {source:string;owner:number;zone:string;pending?:{id:string;due:number;day:string;call:string}};
  decoration?: DecorationCheckpoint;
  dailyLlmLimit?: number;
  dailyActivityLimit?: number;
  /** Management display only; retained records still enforce quotas and idempotency. */
  recordsClearedAt?: number;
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
export const MAX_ITEM_RESPONSES = 20;
export const MAX_RESPONSE_TEXT = 400;
export interface ItemResponse {
  id: string;
  author: "user" | "char";
  at: number;
  text: string;
  discoveredAt?: number;
}
export function validResponses(value: unknown): value is ItemResponse[] {
  if (!Array.isArray(value) || value.length > MAX_ITEM_RESPONSES) return false;
  const ids = new Set<string>();
  return value.every(v => {
    if (!v || typeof v !== "object" || !Object.keys(v).every(k => ["id","author","at","text","discoveredAt"].includes(k)) ||
        typeof v.id !== "string" || !v.id || v.id.length > 1000 || ids.has(v.id) ||
        !["user","char"].includes(v.author) || !Number.isFinite(v.at) || v.at < 0 ||
        typeof v.text !== "string" || !v.text.trim() || v.text.length > MAX_RESPONSE_TEXT ||
        (v.discoveredAt !== undefined && (v.author !== "user" || !Number.isFinite(v.discoveredAt) || v.discoveredAt < 0))) return false;
    ids.add(v.id); return true;
  });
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
  wasPinned?: boolean;
  singingTask?:string;
  singingPending?:string;
  score?:string;
  music?: MusicReference;
  performance?:import('./performance').Performance;
  drawing?: DoodleArtwork;
  caption?: string; // optional one-line Char message, distinct from the full image description
  revisions?: {at:number;text:string;drawing?:DoodleArtwork;caption?:string}[];
  responses?: ItemResponse[];
  editedAt?: number;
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
  manualDecoration?: true;
  decorationStage?: string;
  requestBytes?: number;
  requestMessages?: number;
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
  if (v.sceneCapacity !== undefined && (!Number.isSafeInteger(v.sceneCapacity) || v.sceneCapacity < 1 || v.sceneCapacity > 6)) throw Error("场景展示容量须为1至6");
  if(v.cabinetMotif !== undefined && !CABINET_MOTIFS.includes(v.cabinetMotif)) throw Error("整理柜物件样式无效");
  assertCode(v);
  if(v.cabinetArt !== undefined){
    const a=v.cabinetArt;
    if(!a || typeof a!=="object" || Array.isArray(a) || Object.keys(a).some(k=>k!=="css"&&k!=="js") ||
       typeof a.css!=="string" || a.css.length>40000 || typeof a.js!=="string" || !a.js.trim() || a.js.length>60000)
      throw Error("整理柜自定义物件代码无效");
    assertCode({html:"",css:a.css,js:a.js});
  }
  return {
    name: v.name.trim(),
    description: v.description.trim(),
    html: v.html,
    css: v.css,
    js: v.js,
    ...(v.frameTheme === undefined ? {} : { frameTheme: frameTheme(v.frameTheme) }),
    ...(v.sceneCapacity === undefined ? {} : { sceneCapacity: v.sceneCapacity }),
    ...(v.cabinetMotif === undefined ? {} : { cabinetMotif:v.cabinetMotif }),
    ...(v.cabinetArt === undefined ? {} : { cabinetArt:{css:v.cabinetArt.css,js:v.cabinetArt.js} }),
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
  css: "html,body{background:#f8f4e9;color:#625e4f}main{padding:24px 20px;position:relative;min-height:100%;overflow:hidden}h1{font:500 26px serif;position:relative}p{font-size:14px;line-height:1.8}.light{position:absolute;inset:-80px -50px auto auto;width:230px;height:230px;background:radial-gradient(ellipse,#dce4bd88,transparent 70%)}section{display:grid;gap:15px;margin-top:25px}button{background:#fffdf8;border:1px solid #e5e4d5;color:inherit;padding:18px;text-align:left;border-radius:4px 16px 16px 16px;font:inherit;white-space:pre-wrap;overflow-wrap:anywhere;box-shadow:0 3px 12px #746c4808}small{display:block;color:#8a9071;margin-bottom:8px}img[data-yy-doodle],img[data-yy-photo]{display:none;max-width:100%;height:auto;max-height:180px;object-fit:contain}img[data-yy-doodle-ready],img[data-yy-photo-ready]{display:block}img[data-yy-photo-ready]+span{display:none}@media(prefers-reduced-motion:reduce){*{animation:none!important}}",
  js: '(async()=>{const p=await yiyu.list({view:"current"});document.querySelector("#empty").hidden=p.items.length>0;for(const i of p.items){const b=document.createElement("button");const l=document.createElement("small");l.textContent=i.author==="user"?"你留下的":"随手留下";b.append(l);if(i.type==="photo"&&i.author==="user"){const img=document.createElement("img");img.setAttribute("data-yy-photo",i.id);img.alt="图片留言";b.append(img);const t=document.createElement("span");t.textContent=i.title||i.text;b.append(t)}else if(i.type==="doodle"&&(i.drawing||i.hasDrawing)){const img=document.createElement("img");img.setAttribute("data-yy-doodle",i.id);img.alt="真实涂鸦";b.append(img);const t=document.createElement("span");t.textContent=i.title||i.text;b.append(t)}else b.append(document.createTextNode(i.title||i.text));b.setAttribute("data-yy-item",i.id);b.onclick=()=>yiyu.openItem(i.id);document.querySelector("#items").append(b);}})().catch(e=>{document.querySelector("#empty").textContent=e.message})',
};

/** Built-in pairs use the same palette in the trusted shell and isolated interior.
 * Existing custom designs are never rewritten automatically. */
export function builtinDesign(theme: FrameTheme): Design {
  const palettes = {
    green: ["#f1f8f3", "#284d3c", "#cdebd6", "#fbfefa", "#d4e7dc", "#47765d"],
    yellow: ["#fff8e9", "#63471f", "#ffe7a3", "#fffdf5", "#eeddb4", "#8b662c"],
    blue: ["#eef7ff", "#234d68", "#cde7fa", "#f8fcff", "#cbdff0", "#41779a"],
  } as const;
  const [paper,ink,light,card,border,muted] = palettes[theme];
  const motif = theme === "yellow" ? "✦ · ✧ · ✦" : theme === "blue" ? "﹏ · ﹏ · ﹏" : "❧ · ❧";
  return {
    ...defaultDesign, frameTheme: theme,
    css: defaultDesign.css
      .replace("#f8f4e9",paper).replace("#625e4f",ink)
      .replace("#dce4bd88",light+"aa").replace("#fffdf8",card)
      .replace("#e5e4d5",border).replace("#8a9071",muted)
      + "main:after{content:'"+motif+"';display:block;color:"+muted+";text-align:center;margin:32px 0 12px;letter-spacing:4px}button{border-radius:16px}h1{letter-spacing:.06em}",
  };
}

export function announceItems(charId:string){
  if(typeof window==="undefined")return;
  try{
    window.dispatchEvent(new CustomEvent("yiyu-items",{detail:charId}));
    if(typeof BroadcastChannel!=="undefined"){
      const channel=new BroadcastChannel("yiyu-items");
      channel.postMessage(charId);channel.close();
    }
  }catch{/* The transaction already committed. */}
}
