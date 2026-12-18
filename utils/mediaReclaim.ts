import { hashBlob, createBlobStore, extractRefs } from '@rei-standard/blob-store';
import { visitPendingSafetyCharacters } from './characterSafetySnapshots';
import { withAssetReferenceLock } from './assetReferenceLock';
import { tryAcquireMaintenanceLock, releaseMaintenanceLock } from './maintenanceLock';
import { REF_SOURCE_STORES } from './blobGc';
import { CONTENT_FAVORITES_INDEX_ASSET_ID, imageFingerprint } from './contentFavorites';
import { WORKROOM_STORES, transactionDone, idbResult } from '../features/workroom/schema';
import { YIYU_STORE } from '../features/yiyu/schema';
import { MOMENTS_STORE } from '../features/moments/schema';

type Progress = (s: string) => void;
type Projection = (store:string,row:any)=>any;
type Mark = {
  project?:Projection;
  texts: Set<Blob>;
  unreadable: number;
  issue?: string;
  uncertain?: boolean;
  tokens: Set<string>;
  favorite: Set<string>;
};
export type MediaFile = { backup?: {id:string; digest:string}; id: string; bytes: number; type: string };
const table = 'blob_assets';
const freshMs = 72 * 3600000;
// Only SDK-generated IDs with a plausible creation time qualify for *unowned*
// collection. img_ legacy IDs and other users of the mixed table stay untouched.
function mature(id: string) {
  const stamp = /^b_([a-z0-9]+)_[a-z0-9]+_[a-z0-9]{6}$/.exec(id);
  const t = stamp ? parseInt(stamp[1], 36) : NaN;
  return t >= Date.UTC(2020, 0, 1) && Date.now() - t >= freshMs;
}
function file(row: any): MediaFile | undefined {
  if (
    typeof row?.id !== 'string' ||
    !/^b_[a-z0-9_]+$|^img_[A-Za-z0-9_]+$/.test(row.id) ||
    !(row.blob instanceof Blob) ||
    !row.blob.size ||
    !/^(image|video)\//i.test(row.blob.type) ||
    Object.keys(row).some((k) => k !== 'blob' && k !== 'id')
  )
    return;
  return { id: row.id, bytes: row.blob.size, type: row.blob.type };
}
function inspect(mark: Mark, value: unknown, seen = new WeakSet<object>()) {
  if (typeof value === 'string') {
    if (!value.includes('blobref') && !value.includes('b_') && !value.includes('img_')) return;
    for (const token of extractRefs(value.replace(/blobref(?:%3a|\\u003a)/gi, 'blobref:'))) mark.tokens.add(token);
    for (const m of value.matchAll(/(?:^|[^a-z0-9_])((?:b_[a-z0-9]{7,}_|img_)[A-Za-z0-9_]+)/gi))
      mark.tokens.add('blobref:' + m[1]);
    return;
  }
  if (!value || typeof value !== 'object' || seen.has(value)) return;
  seen.add(value);
  if (value instanceof Blob) {
    // OpenXML office documents are ZIP files, not XML text.
    const office = /^application\/vnd\.openxmlformats-officedocument\.(?:wordprocessingml\.document|spreadsheetml\.sheet|presentationml\.presentation)(?:;|$)/i.test(value.type);
    if (!office && /json|^text\/|xml/i.test(value.type) && value.size) mark.texts.add(value);
    return;
  }
  if (value instanceof Date || ArrayBuffer.isView(value) || value instanceof ArrayBuffer) return;
  if (value instanceof Map || value instanceof Set) {
    for (const v of value) inspect(mark, v, seen);
    return;
  }
  for (const [k, v] of Object.entries(value)) {
    inspect(mark, k, seen);
    inspect(mark, v, seen);
  }
}
// Blob reads resolve outside IndexedDB events. Only resume the cursor from
// an active request, so a slow File read cannot commit a partial detach.
function readTextRefs(store: IDBObjectStore, mark: Mark, resume: () => void, fail: (e: unknown) => void) {
  const files = [...mark.texts];
  mark.texts.clear();
  let ready = false;
  const deadline = Date.now() + 15000;
  void (async () => {
    for (const blob of files) {
      if (ready) return;
      try {
        if (blob.size > 16 * 1024 * 1024) throw Error('large text');
        const bytes = await blob.arrayBuffer();
        if (ready) return;
        const head = new Uint8Array(bytes, 0, Math.min(2, bytes.byteLength));
        const bom = head[0] === 255 && head[1] === 254 ? 'utf-16le'
          : head[0] === 254 && head[1] === 255 ? 'utf-16be' : '';
        const charset = bom || blob.type.match(/charset\s*=\s*["']?([^;"'\s]+)/i)?.[1] || 'utf-8';
        const text = new TextDecoder(charset, { fatal: true }).decode(bytes);
        if (text.includes('\0')) throw Error('unknown encoding');
        inspect(mark, text);
        // Escaped JSON keys/values may contain a token invisible in raw text.
        if (/json/i.test(blob.type) || /^\s*[\[{"]/.test(text)) {
          try {
            inspect(mark, JSON.parse(text));
          } catch (e) {
            if (!(e instanceof SyntaxError)) throw e;
            // Some assets contain plain text or multiple JSON records with a JSON MIME.
            // Inspect escaped tokens even when the container is not one JSON value.
            let decoded = text;
            for (let pass = 0; pass < 4; pass++) {
              const next = decoded.replace(/\\u([\da-f]{4})/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
              if (next === decoded) break;
              inspect(mark, next);
              decoded = next;
            }
            if (/\\u[\da-f]{4}/i.test(decoded)) throw e;
          }
        }
      } catch (e) {
        const reason = blob.size > 16 * 1024 * 1024 ? '超过 16 MiB' :
          e instanceof SyntaxError ? 'JSON 格式异常' : '读取或解码失败';
        mark.issue ??= [store.name, blob.type.split(';')[0], Math.ceil(blob.size / 1024) + ' KiB', reason].join(' · ');
        mark.uncertain = true;
        mark.unreadable++;
      }
    }
  })().finally(() => {
    ready = true;
  });
  const tick = () => {
    try {
      if (!ready && Date.now() >= deadline) {
        ready = true;
        mark.issue ??= store.name + " · 读取超时";
        mark.uncertain = true;
        mark.unreadable++;
      }
      if (ready) {
        resume();
        return;
      }
      const ping = store.getKey('__media_text_read__');
      ping.onsuccess = tick;
      ping.onerror = () => fail(ping.error);
    } catch (e) {
      fail(e);
    }
  };
  tick();
}
function storageRefs(mark: Mark) {
  visitPendingSafetyCharacters((character) => inspect(mark, character));
  // A pending in-memory snapshot has no cursor to keep alive. Defer recovery.
  if (mark.texts.size) {
    mark.uncertain = true;
    mark.issue ??= "角色快照待保存，请稍后重试";
    mark.unreadable += mark.texts.size;
    mark.texts.clear();
  }
  for (const area of [localStorage, ...(typeof sessionStorage === 'undefined' ? [] : [sessionStorage])]) {
    const count = area.length;
    for (let i = 0; i < count; i++) {
      const key = area.key(i),
        value = key === null ? null : area.getItem(key);
      if (value === null) throw Error('本机引用正在变化，请重新扫描');
      inspect(mark, key);
      inspect(mark, value);
    }
    if (count !== area.length) throw Error('本机引用正在变化，请重新扫描');
  }
}
function walk(store: IDBObjectStore, mark: Mark, visit: (row: any, key: IDBValidKey) => void) {
  return new Promise<void>((resolve, reject) => {
    const request = store.openCursor();
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const c = request.result;
      if (!c) return resolve();
      try {
        visit(c.value, c.primaryKey);
        if (mark.texts.size) readTextRefs(store, mark, () => c.continue(), reject);
        else c.continue();
      } catch (e) {
        reject(e);
      }
    };
  });
}
async function scanStores(tx: IDBTransaction, mark: Mark, progress?: Progress, main = false) {
  const names = Array.from(tx.objectStoreNames);
  for (const [i, name] of names.entries()) {
    if (main && name === table) continue;
    progress?.(`核对共享引用（${i + 1}/${names.length}）`);
    await walk(tx.objectStore(name), mark, (row, key) => {
      inspect(mark, key);
      inspect(mark, main && tx.mode==="readonly" && mark.project ? mark.project(name,row) : row);
      if (main && name === 'assets' && key === CONTENT_FAVORITES_INDEX_ASSET_ID) {
        const items = Array.isArray(row.data) ? row.data : row.data?.items;
        if (!Array.isArray(items)) throw Error('收藏索引无法核对');
        for (const f of items)
          if (f.kind === 'image') {
            if (!f.fingerprint) {
              mark.uncertain = true;
              continue;
            }
            mark.favorite.add(f.fingerprint);
          }
      }
    });
  }
}
// Read other SullyOS databases without creating missing stores or upgrading them.
export async function externalMediaRefs(main: IDBDatabase): Promise<Mark> {
  const mark: Mark = { texts: new Set(), unreadable: 0, tokens: new Set(), favorite: new Set() };
  if (!indexedDB.databases) throw Error('浏览器无法枚举引用库，已暂停回收');
  for (const { name } of await indexedDB.databases()) {
    if (
      !name ||
      name === main.name ||
      !/^(SullyOS_|AetherOS_Data__|ActiveMsg|AmsgReproduction|sully[-_])/i.test(name)
    )
      continue;
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const r = indexedDB.open(name);
      let blocked = false;
      r.onblocked = () => {
        blocked = true;
        reject(Error('引用库正在升级，请稍后重试'));
      };
      r.onupgradeneeded = () => r.transaction?.abort();
      r.onerror = () => reject(r.error);
      r.onsuccess = () => {
        if (blocked) r.result.close();
        else resolve(r.result);
      };
    });
    try {
      if (!db.objectStoreNames.length) continue;
      const tx = db.transaction(Array.from(db.objectStoreNames), 'readonly');
      const done = transactionDone(tx);
      void done.catch(() => {});
      await scanStores(tx, mark);
      await done;
    } finally {
      db.close();
    }
  }
  return mark;
}
// v81 minimum, not a scan whitelist. Always enumerate the actual transaction,
// including additional stores created by later builds.
const additionalStores =
  'anniversaries anticipations api_call_log bank_transactions courses diaries digest_reports emoji_categories event_boxes games handbook hotnews_snapshots journal_stickers life_record_settings life_records med_plans memory_batches memory_links memory_nodes memory_vectors novels pixel_home_layouts quizzes room_notes room_plates room_todos scheduled_messages story_theater_presets story_theaters tasks topic_boxes tracker_entries trackers vr_annotations vr_guestbook vr_letters vr_music vr_novels vr_plays vr_presets vr_scripts vr_settings world_episodes worldbooks worlds xhs_activities xhs_owned_posts xhs_stock'.split(
    ' ',
  );
export function mediaTransaction(db: IDBDatabase, mode: IDBTransactionMode) {
  for (const name of [
    ...REF_SOURCE_STORES,
    ...WORKROOM_STORES,
    YIYU_STORE,
    MOMENTS_STORE,
    ...additionalStores,
    table,
  ])
    if (!db.objectStoreNames.contains(name)) throw Error('引用范围读取不完整，未回收文件');
  return db.transaction(Array.from(db.objectStoreNames), mode);
}
// SDK mark/sweep produces a plan only. Never let its best-effort delete swallow
// a transaction failure. Recheck all references inside the actual write transaction.
export async function reviewMedia(
  tx: IDBTransaction,
  mark: Mark,
  plan?: MediaFile[],
  detached = new Set<string>(),
  progress?: Progress,
) {
  const wanted = plan && new Map(plan.map((m) => [m.id, m]));
  let totalBytes=0,totalCount=0;
  const candidates = new Map<string, MediaFile>();
  const blobs = tx.objectStore(table);
  await walk(blobs, mark, (row, key) => {
    const { id, blob, ...extra } = row;
    if (!/^(b_|img_)[a-zA-Z0-9_]+$/.test(id)) inspect(mark, key);
    inspect(mark, extra);
    inspect(mark, blob);
    if (key !== id || typeof id !== 'string') throw Error('文件索引异常');
    const f = file(row);
    if(f){totalBytes+=f.bytes;totalCount++;}
    const direct = detached.has('blobref:' + id);
    if (!direct && (!mature(id) || (wanted && !wanted.has(id)))) return;
    const expected = wanted?.get(id);
    if (!f || (!direct && expected && (expected.bytes !== f.bytes || expected.type !== f.type))) return;
    candidates.set(id, f);
  });
  await scanStores(tx, mark, progress, true);
  storageRefs(mark);
  const eligible: MediaFile[] = [];
  for (const id of candidates.keys())
    if (mark.uncertain || mark.favorite.has(imageFingerprint('blobref:' + id))) mark.tokens.add('blobref:' + id);
  // Explicit detach retains its existing removal contract. Only the extra
  // orphan/gallery path needs the SDK age fence and strict ID check above.
  const orphans: string[] = [];
  const live = [...mark.tokens];
  for (const [id, f] of candidates) {
    const token = 'blobref:' + id;
    if (!detached.has(token)) orphans.push(id);
    else if (!live.some((ref) => ref.startsWith(token) || token.startsWith(ref))) eligible.push(f);
  }
  const planner = createBlobStore({
    prefix: 'blobref:',
    adapter: {
      get: async () => null,
      put: async () => {
        throw Error('只读规划');
      },
      keys: async () => orphans,
      delete: async (id) => {
        eligible.push(candidates.get(id)!);
      },
    },
  });
  const result = await planner.gc({ refSources: mark.tokens });
  if (result.aborted) throw Error('无法确认文件引用，回收已中止');
  let freed = 0,
    recovered = 0;
  if (tx.mode === 'readwrite' && eligible.length) {
    progress?.('正在释放无引用图片与视频…');
    const count = mark.tokens.size;
    storageRefs(mark);
    if (mark.uncertain || mark.tokens.size !== count) throw Error('引用已变化，请重新扫描');
    for (const [index, f] of eligible.entries()) {
      if (index % 25 === 0 || index + 1 === eligible.length)
        progress?.(`正在回收媒体（${index + 1}/${eligible.length}）`);
      const backup=wanted?.get(f.id)?.backup;
      if(backup){
        if(wanted?.has(backup.id))continue;
        const original=(await idbResult<any>(blobs.get(f.id)))?.blob;
        const other=(await idbResult<any>(blobs.get(backup.id)))?.blob;
        if(!(original instanceof Blob)||!(other instanceof Blob)||original.type!==other.type||original.size!==other.size)continue;
        // Keep the write transaction alive until both hashes have been checked.
        let valid:boolean|undefined;
        void Promise.all([hashBlob(original),hashBlob(other)]).then(values=>{valid=values.every(d=>d===backup.digest)},()=>{valid=false});
        while(valid===undefined)await idbResult(blobs.getKey(f.id));
        if(!valid)continue;
      }
      await idbResult(blobs.delete(f.id));
      freed += f.bytes;
      if (!detached.has('blobref:' + f.id)) recovered++;
    }
    storageRefs(mark);
    if (mark.uncertain || mark.tokens.size !== count) throw Error('引用已变化，请重新扫描');
  }
  return {
    eligible,totalBytes,totalCount,
    freed,
    recovered,
    unreadable: mark.unreadable,
    issue: mark.issue,
    protectedCount: candidates.size - eligible.length,
  };
}
async function inspectOrCollect(db: IDBDatabase, plan?: MediaFile[], progress?: Progress, preview?:{refs:Set<string>;project:Projection}) {
  const mark = await externalMediaRefs(db);
  const tx = mediaTransaction(db, plan ? 'readwrite' : 'readonly');
  const done = transactionDone(tx);
  void done.catch(() => {});
  try {
    if(preview && !plan)mark.project=preview.project;
    const result = await reviewMedia(tx, mark, plan, preview?.refs??new Set(), progress);
    await done;
    const orphans=result.eligible.filter(f=>!preview?.refs.has('blobref:'+f.id));
    const history=result.eligible.filter(f=>preview?.refs.has('blobref:'+f.id));
    return { history, protectedBytes:result.totalBytes-result.eligible.reduce((n,f)=>n+f.bytes,0),
      protectedFiles:result.totalCount-result.eligible.length,orphans, issue: result.issue, unreadable: result.unreadable };
  } catch (e) {
    try {
      tx.abort();
    } catch {}
    await done.catch(() => {});
    throw e;
  }
}
export const scanOrphanMedia = (db: IDBDatabase, progress?: Progress, preview?:{refs:Set<string>;project:Projection}) => inspectOrCollect(db, undefined, progress,preview);
export async function reclaimGalleryMedia(db: IDBDatabase, urls: string[]) {
  const ids = new Set(
    urls
      .filter((url) => url.startsWith('blobref:'))
      .map((url) => url.slice(8))
      .filter(mature),
  );
  if (!ids.size || !tryAcquireMaintenanceLock('相册附件回收')) return;
  try {
    await withAssetReferenceLock('exclusive', async () => {
      const tx = db.transaction(table);
      const files = await Promise.all(
        [...ids].map(async (id) => file(await idbResult(tx.objectStore(table).get(id)))),
      );
      const plan = files.filter((f): f is MediaFile => !!f);
      if (plan.length) await inspectOrCollect(db, plan);
    });
  } finally {
    releaseMaintenanceLock();
  }
}
