import type { SocialPost } from '../types';
import { openDB } from './db';
import { withAssetReferenceLock } from './assetReferenceLock';

// No timer or saved policy. Unknown legacy authors stay untouched.
const eligible = (p: SocialPost) => (p.authorType === 'character' || p.authorType === 'stranger')
        && !p.isCollected && !p.id.startsWith('user-post-') && Number.isFinite(p.timestamp) && p.timestamp > 0;

export function sparkCandidates(posts: SocialPost[], days: number, keep: number, now = Date.now()) {
    if (!days && !keep) return [];
    return posts.filter(eligible)
        .sort((a,b) => b.timestamp - a.timestamp)
        .filter((p,i) => keep === -1 || (keep > 0 && i >= keep) || (days > 0 && p.timestamp < now - days * 86400000));
}

export async function deleteReviewedSparkPosts(preview: SocialPost[]) {
    return withAssetReferenceLock('shared', async () => {
        const db = await openDB();
        const expected = new Map(preview.map(p => [p.id, JSON.stringify(p)]));
        return new Promise<string[]>((resolve,reject) => {
            const tx = db.transaction('social_posts','readwrite');
            const removed: string[] = [];
            tx.oncomplete = () => resolve(removed);
            tx.onabort = () => reject(tx.error ?? Error('清理已取消'));
            const req = tx.objectStore('social_posts').openCursor();
            req.onsuccess = () => {
                const cursor = req.result;
                if (!cursor) return;
                const post: SocialPost = cursor.value;
                if (expected.has(post.id) && eligible(post)
                    && expected.get(post.id) === JSON.stringify(post)) {
                    cursor.delete();
                    removed.push(post.id);
                }
                cursor.continue();
            };
        });
    });
}
