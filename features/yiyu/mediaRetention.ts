import { openDB } from "../../utils/db";
import { YIYU_STORE, result, complete, type Item, type Space } from "./schema";

/**
 * One Yiyu-owned copy, NOT a reference to the source App's asset.
 * Do not expose these storage keys to themes, other Apps or model tools.
 * This is a candidate retention layer; no production writer/UI is enabled
 * until the media backup, byte budget and source integration are verified.
 */
const PREFIX = "yiyu-media:v1:";
export const ownedMediaKey = (charId: string, itemId: string) =>
  PREFIX + JSON.stringify([charId, itemId]);

export type MediaFallback = "description" | "speech" | "transcript";
interface OwnedMedia {
  owner: "yiyu";
  charId: string;
  itemId: string;
  itemAt: number;
  author: Item["author"];
  type: "photo" | "voice";
  fallback: MediaFallback;
  fallbackText: string;
  version: string;
  blob: Blob;
}

function expectedFallback(item: Item): MediaFallback | undefined {
  if (item.type === "photo") return "description";
  if (item.type === "voice") return item.author === "char" ? "speech" : "transcript";
}

function usableBlob(type: Item["type"], value: unknown): value is Blob {
  if (!(value instanceof Blob) || !value.size) return false;
  return type === "photo" ? /^image\/(?:png|jpeg|webp|gif|avif)$/i.test(value.type)
    : type === "voice" && /^audio\/[a-z0-9.+-]+$/i.test(value.type);
}

/** Trusted host must supply the actual image description, spoken text or
 * completed transcription; never substitute a recording placeholder. */
export function makeOwnedMedia(item: Item, blob: Blob, fallback: MediaFallback, fallbackText: string): OwnedMedia {
  if (!item.text.trim() || fallbackText !== item.text || expectedFallback(item) !== fallback ||
      (item.type !== "photo" && item.type !== "voice") || !usableBlob(item.type, blob))
    throw Error("请先保留完整的图片描述、朗读文字或录音转写");
  return {
    owner: "yiyu", charId: item.charId, itemId: item.id, itemAt: item.at,
    author: item.author, type: item.type, fallback, fallbackText,
    version: crypto.randomUUID(), blob,
  };
}

function matchingMedia(item: Item | undefined, value: unknown): OwnedMedia | undefined {
  const data = value as Partial<OwnedMedia> | undefined;
  if (!item || item.kind !== "item" || !data || data.owner !== "yiyu" ||
      data.charId !== item.charId || data.itemId !== item.id || data.itemAt !== item.at ||
      data.author !== item.author || data.type !== item.type || !expectedFallback(item) ||
      data.fallback !== expectedFallback(item) || typeof item.text !== "string" ||
      !item.text.trim() || data.fallbackText !== item.text ||
      typeof data.version !== "string" || !data.version || !usableBlob(item.type, data.blob))
    return undefined;
  return data as OwnedMedia;
}

export interface CleanupCandidate {
  itemId: string;
  version: string;
  type: OwnedMedia["type"];
  bytes: number;
}
export interface CleanupPlan {
  charId: string;
  generation: string;
  candidates: CleanupCandidate[];
}

function validIds(ids: string[]) {
  if (!Array.isArray(ids) || ids.length > 100 || ids.some(id => typeof id !== "string" || !id || id.length > 1000))
    throw Error("每批最多检查100件内容");
  return [...new Set(ids)];
}

async function transaction<T>(charId: string, write: boolean,
  fn: (items: IDBObjectStore, assets: IDBObjectStore, space: Space) => Promise<T>) {
  const db = await openDB(), tx = db.transaction([YIYU_STORE, "assets", "characters"], write ? "readwrite" : "readonly"),
    done = complete(tx);
  void done.catch(() => {});
  try {
    const items = tx.objectStore(YIYU_STORE);
    const space = await result<Space | undefined>(items.get("space:" + charId));
    if (!space || !(await result(tx.objectStore("characters").get(charId))))
      throw Error("角色空间不存在");
    const value = await fn(items, tx.objectStore("assets"), space);
    await done;
    return value;
  } catch (e) {
    try { tx.abort(); } catch {}
    await done.catch(() => {});
    throw e;
  }
}

/** Preview explicit items only; absent, foreign or untranscribed media are not candidates. */
export async function previewMediaCleanup(charId: string, itemIds: string[]): Promise<CleanupPlan> {
  const ids = validIds(itemIds);
  return transaction(charId, false, async (items, assets, space) => {
    const candidates: CleanupCandidate[] = [];
    for (const id of ids) {
      const item = await result<Item | undefined>(items.get(id));
      if (item?.charId !== charId || item.kind !== "item") continue;
      const row = await result(assets.get(ownedMediaKey(charId, id)));
      const media = matchingMedia(item, row?.data);
      if (media) candidates.push({itemId: id, version: media.version, type: media.type, bytes: media.blob.size});
    }
    return {charId, generation: space.generation, candidates};
  });
}

/** Explicit confirmation from the trusted host only. The item and its original
 * text, timestamps, privacy, archive, favorites and history are never changed.
 * A newer take or changed fallback is kept; no arbitrary asset keys are accepted. */
export async function clearOwnedMedia(plan: CleanupPlan) {
  const ids = validIds(plan.candidates.map(candidate => candidate.itemId));
  return transaction(plan.charId, true, async (items, assets, space) => {
    if (space.generation !== plan.generation) throw Error("空间已变化，请重新检查");
    let deleted = 0, bytes = 0;
    for (const id of ids) {
      const candidate = plan.candidates.find(entry => entry.itemId === id)!;
      const item = await result<Item | undefined>(items.get(id));
      if (item?.charId !== plan.charId || item.kind !== "item") continue;
      const key = ownedMediaKey(plan.charId, id);
      const row = await result(assets.get(key));
      const media = matchingMedia(item, row?.data);
      if (!media || media.version !== candidate.version || media.type !== candidate.type || media.blob.size !== candidate.bytes) continue;
      await result(assets.delete(key));
      deleted++;
      bytes += media.blob.size;
    }
    return {deleted, bytes, skipped: ids.length - deleted};
  });
}
