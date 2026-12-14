import { DB } from '../../utils/db';
import { imageFingerprint } from '../../utils/contentFavorites';
import { idbResult } from '../workroom/schema';
import { MOMENTS_STORE, validMedia, type Media, type Post, type Seen } from './schema';

export interface MomentTarget {
  id: string;
  revision: number;
  index: number;
  kind: Media['kind'];
  refs: string[];
  signature: string;
}

function targets(post: Post, favorites: any): MomentTarget[] {
  if (post?.kind !== 'post' || post.owner !== 'user' || post.deletedAt || !validMedia(post.media)) return [];
  const items = Array.isArray(favorites) ? favorites : favorites?.items ?? [];
  const images = items.filter((f: any) => f.kind === 'image');
  if (images.some((f: any) => !f.fingerprint)) return [];
  const protectedImages = new Set(images.map((f: any) => f.fingerprint));
  return post.media.flatMap((m, index) => {
    if (m.virtual || m.cleared || !m.description.trim() || !m.ref || !m.frames?.length) return [];
    const refs = [m.ref, ...m.frames.map(f => f.image)];
    if (refs.some(ref => protectedImages.has(imageFingerprint(ref)))) return [];
    return [{ id: post.id, revision: post.revision, index, kind: m.kind, refs, signature: JSON.stringify(m) }];
  });
}

export async function scanMoments(favorites: unknown) {
  const result: MomentTarget[] = [];
  let after: IDBValidKey | null = null;
  for (;;) {
    const page = await DB.getStoreRowsPage(MOMENTS_STORE, after, 100);
    for (const row of page.rows) result.push(...targets(row as Post, favorites));
    if (page.lastKey === null || page.rows.length < 100) return result;
    after = page.lastKey;
  }
}

export async function detachMoments(tx: IDBTransaction, plan: MomentTarget[], favorites: unknown, refs: Set<string>) {
  const store = tx.objectStore(MOMENTS_STORE);
  const grouped = new Map<string, MomentTarget[]>();
  for (const item of plan) {
    if (!grouped.has(item.id)) grouped.set(item.id, []);
    grouped.get(item.id)!.push(item);
  }
  const detached = new Map<string, Set<string>>();
  let count = 0;
  for (const [id, requested] of grouped) {
    const post = await idbResult<Post>(store.get(id));
    for (const current of targets(post, favorites)) {
      if (!requested.some(t => t.index === current.index && t.revision === current.revision && t.signature === current.signature)) continue;
      const media = post.media[current.index];
      // The recognition cache key embeds frame tokens. Remove only a duplicate of the retained description.
      const key = 'moments_media:' + media.frames!.map(f => f.image).join('|');
      const assets = tx.objectStore('assets');
      const cache = await idbResult<any>(assets.get(key));
      if (cache?.data === media.description && Object.keys(cache).length === 2) await idbResult(assets.delete(key));
      if (!detached.has(id)) detached.set(id, new Set());
      detached.get(id)!.add(current.signature);
      current.refs.forEach(ref => refs.add(ref));
      post.media[current.index] = descriptionOnly(media);
      count++;
    }
    if (detached.has(id)) await idbResult(store.put({...post, revision: post.revision + 1}));
  }
  // Keep each reader's own projection, including visibility and comment history.
  if (count) {
    await new Promise<void>((resolve, reject) => {
      const request = store.index('kind_at').openCursor(IDBKeyRange.bound(['seen', 0], ['seen', Infinity]));
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        try {
          const cursor = request.result;
          if (!cursor) return resolve();
          const row = cursor.value as Seen;
          const matches = detached.get(row.postId);
          if (matches && row.projection?.id === row.postId) {
            let changed = false;
            row.projection.media = row.projection.media.map(m => {
              if (!matches.has(JSON.stringify(m))) return m;
              changed = true;
              return descriptionOnly(m);
            });
            if (changed) cursor.update(row);
          }
          cursor.continue();
        } catch (error) { reject(error); }
      };
    });
  }
  return count;
}

function descriptionOnly(m: Media): Media {
  const {ref, frames, ...rest} = m;
  return {...rest, cleared: true};
}
