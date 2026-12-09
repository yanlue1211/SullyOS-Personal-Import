/** Namespace-only helpers, safe to import from DB/backup code without a DB cycle. */
import type { Item } from "./schema";

export const OWNED_MEDIA_PREFIX = "yiyu-media:v1:";
export const OWNED_MEDIA_END = "yiyu-media:v1;";
export const isOwnedMediaKey = (id: unknown): id is string =>
  typeof id === "string" && id.startsWith(OWNED_MEDIA_PREFIX);
export const ownedMediaKey = (charId: string, itemId: string) =>
  OWNED_MEDIA_PREFIX + JSON.stringify([charId, itemId]);
export const ownedMediaRange = (charId: string) => {
  const prefix = OWNED_MEDIA_PREFIX + JSON.stringify([charId]).slice(0,-1) + ",";
  return IDBKeyRange.bound(prefix, prefix.slice(0,-1) + "-", false, true);
};
export type MediaFallback = "description" | "speech" | "transcript";
export interface OwnedMedia {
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
export const MAX_OWNED_FILE_BYTES = 32 * 1024 * 1024;
export const MAX_OWNED_ROLE_BYTES = 256 * 1024 * 1024;

export function expectedFallback(item: Pick<Item,"type"|"author">): MediaFallback | undefined {
  if (item.type === "photo") return "description";
  if (item.type === "voice") return item.author === "char" ? "speech" : "transcript";
}
export function usableBlob(type: Item["type"], value: unknown): value is Blob {
  if (!(value instanceof Blob) || !value.size || value.size > MAX_OWNED_FILE_BYTES) return false;
  return type === "photo" ? /^image\/(?:png|jpeg|webp|gif|avif)$/i.test(value.type)
    : type === "voice" && /^audio\/[a-z0-9.+-]+$/i.test(value.type);
}
export function validOwnedMediaRow(row: unknown): row is {id:string; data:OwnedMedia} {
  const r = row as {id?:unknown;data?:OwnedMedia} | null;
  const m = r?.data;
  return !!m && Object.keys(m).every(k=>["owner","charId","itemId","itemAt","author","type","fallback","fallbackText","version","blob"].includes(k)) && m.owner === "yiyu" && typeof m.charId === "string" && !!m.charId && m.charId.length <= 200
    && typeof m.itemId === "string" && !!m.itemId && m.itemId.length <= 1000
    && r!.id === ownedMediaKey(m.charId,m.itemId)
    && Number.isFinite(m.itemAt) && m.itemAt >= 0 && (m.author === "char" || m.author === "user")
    && (m.type === "photo" || m.type === "voice") && m.fallback === expectedFallback(m)
    && typeof m.fallbackText === "string" && !!m.fallbackText.trim() && m.fallbackText.length <= 16000
    && typeof m.version === "string" && !!m.version && m.version.length <= 100
    && usableBlob(m.type,m.blob);
}
export function matchingMedia(item: Item | undefined, value: unknown): OwnedMedia | undefined {
  if (!item || item.kind !== "item") return;
  const data = value as OwnedMedia;
  if (!validOwnedMediaRow({id:ownedMediaKey(item.charId,item.id),data}) ||
      data.itemAt !== item.at || data.author !== item.author || data.type !== item.type ||
      data.fallbackText !== item.text) return;
  return data;
}
/** Delete all ordinary assets on full restore, while preserving one App's
 * independent owned copies. Ranges exclude exactly its reserved namespace. */
export function clearOrdinaryAssets(store: IDBObjectStore) {
  store.delete(IDBKeyRange.upperBound(OWNED_MEDIA_PREFIX,true));
  store.delete(IDBKeyRange.lowerBound(OWNED_MEDIA_END));
}
