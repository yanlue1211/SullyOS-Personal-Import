import { hashBlob } from '@rei-standard/blob-store';
import { DB, openDB } from './db';
import { complete, result } from '../features/yiyu/schema';
import { readPersonalPlaylists } from './personalMusicLibrary';
const prefix = 'songwriting:haimian-audio:';
const task = (key: string) =>
  key.startsWith(prefix) && /^[a-zA-Z0-9_-]{1,80}$/.test(key.slice(prefix.length)) ? key.slice(prefix.length) : '';
export async function musicAsset(key: string) {
  const row = await DB.getAssetRaw(key);
  const id = task(key);
  if (row || !id) return row;
  const { credentials } = await import('../features/yiyu/singing');
  const { fetchSongFile } = await import('../features/songwriting/download');
  const { blob } = await fetchSongFile(id, credentials());
  return { blob, mimeType: blob.type };
}
export type MusicCandidate = { key: string; bytes: number; version?: string; title?: string; digest?: string };
export type RetainedMusic = MusicCandidate & { reason: 'link' | 'changed' };
export async function inspectMusic() {
  const db = await openDB(),
    store = db.transaction('assets').objectStore('assets');
  const keys = await result(
    store.getAllKeys(IDBKeyRange.bound(prefix, 'songwriting:haimian-audio;', false, true)),
  );
  const rows: MusicCandidate[] = [];
  if (!keys.length) return rows;
  // Old files may not contain a title. Recover it only from exact task/asset references.
  const titles = new Map<string, string>();
  try {
    for (const song of await DB.getAllSongs()) {
      for (const t of [...(song.production?.taskHistory || []), song.production?.task]) {
        if (t?.id && t.title) titles.set(prefix + t.id, t.title);
      }
    }
  } catch {
    /* An unreadable catalogue must not prevent scanning audio. */
  }
  try {
    for (const list of await readPersonalPlaylists())
      for (const song of list.songs) {
        if (song.localAssetKey && song.name) titles.set(song.localAssetKey, song.name);
      }
  } catch {
    /* Fall back to the task ID. */
  }
  for (const key of keys) {
    if (typeof key !== 'string' || !task(key)) continue;
    const data = await DB.getAssetRaw(key);
    if (data?.blob instanceof Blob && data.blob.size && !data.favorite) {
      const title = typeof data.title === 'string' && data.title.trim() ? data.title : titles.get(key);
      const digest = data.version ? undefined : await hashBlob(data.blob).catch(() => undefined);
      rows.push({
        key,
        bytes: data.blob.size,
        version: data.version,
        digest,
        ...(typeof title === 'string' && title ? { title } : {}),
      });
    }
  }
  return rows;
}
// Old assets have no version. Keep the transaction active until the digest is
// ready, and resume from an IDB event so a replacement cannot race the delete.
function matchesLegacy(store: IDBObjectStore, row: MusicCandidate, blob: Blob) {
  return new Promise<boolean>((resolve, reject) => {
    let matches: boolean | undefined;
    void hashBlob(blob).then(
      (value) => {
        matches = value === row.digest;
      },
      () => {
        matches = false;
      },
    );
    const hold = () => {
      const r = store.getKey(row.key);
      r.onerror = () => reject(r.error);
      r.onsuccess = () => {
        if (matches === undefined) hold();
        else resolve(matches);
      };
    };
    hold();
  });
}
async function removeUnchanged(db: IDBDatabase, row: MusicCandidate) {
  if (!task(row.key)) return 0;
  const tx = db.transaction('assets', 'readwrite'),
    done = complete(tx),
    store = tx.objectStore('assets');
  void done.catch(() => {});
  const data = (await result(store.get(row.key)))?.data;
  let bytes = 0;
  if (
    data?.blob instanceof Blob &&
    data.blob.size === row.bytes &&
    data.version === row.version &&
    !data.favorite &&
    (row.version || (row.digest && (await matchesLegacy(store, row, data.blob))))
  ) {
    await result(store.delete(row.key));
    bytes = row.bytes;
  }
  await done;
  return bytes;
}
function releasePlayers() {
  if (typeof window !== 'undefined')
    window.dispatchEvent(new CustomEvent('songwriting:active-task-player', { detail: null }));
  if (typeof window !== 'undefined') window.dispatchEvent(new Event('music:release-downloads'));
}
export async function clearMusic(rows: MusicCandidate[], onProgress?: (label: string) => void) {
  const db = await openDB();
  let bytes = 0;
  const retained: RetainedMusic[] = [];
  for (const [index, row] of rows.entries()) {
    onProgress?.(`核对下载地址并清理（${index + 1}/${rows.length}）`);
    const id = task(row.key);
    if (!id || (!row.version && !row.digest)) {
      retained.push({ ...row, reason: 'changed' });
      continue;
    }
    try {
      const { freshLink } = await import('../features/yiyu/singing');
      await freshLink(id);
    } catch {
      retained.push({ ...row, reason: 'link' });
      continue;
    }
    const removed = await removeUnchanged(db, row);
    if (removed) bytes += removed;
    else retained.push({ ...row, reason: 'changed' });
  }
  onProgress?.('正在释放播放器缓存…');
  releasePlayers();
  return { bytes, skipped: retained.length, retained };
}
/** Explicit per-file confirmation only. Never bypass identity or favorite protection. */
export async function forceClearMusic(row: RetainedMusic) {
  if (row.reason !== 'link' || !task(row.key)) return 0;
  const bytes = await removeUnchanged(await openDB(), row);
  if (bytes) releasePlayers();
  return bytes;
}
