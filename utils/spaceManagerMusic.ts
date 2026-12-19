import { DB } from './db';

const MIRROR = 'ls_mirror_v1';
const ALBUM = 'sully_music_local_album_v1';
const QUEUE = 'sully_music_state_v1';

export interface MusicCover {
    key: string;
    title: string;
    charId?: string;
    value: string;
    source: string;
}

interface MusicDocument {
    key: string;
    mirror: boolean;
    original: string;
    body: unknown;
}

interface CoverSlot {
    cover: MusicCover;
    song: { albumPic: string };
    document: MusicDocument;
}

// Use the session's storage facade and DB. In particular, the queue as displayed
// on iOS omits tracks which must survive a round trip back to the web.
function slots(mirrorData?: Record<string, string>): Map<string, CoverSlot[]> {
    const result = new Map<string, CoverSlot[]>();
    for (const mirror of [false, true]) {
        for (const key of [ALBUM, QUEUE]) {
            const original = mirror ? mirrorData?.[key] : localStorage.getItem(key);
            if (typeof original !== 'string') continue;
            let body;
            try { body = JSON.parse(original); } catch { continue; }
            const songs = key === QUEUE ? body?.queue : body;
            if (!Array.isArray(songs)) continue;
            const document = { key, mirror, original, body };
            const label = key === ALBUM ? '一起写的歌' : '播放队列';
            const seen = new Map<string, number>();
            for (const [index, song] of songs.entries()) {
                if (!song || typeof song !== 'object') continue;
                // The same song can occur more than once in the queue. Count
                // even entries without artwork so clearing one never shifts keys.
                const id = Number.isSafeInteger(song.id) ? song.id : 'row-' + index;
                const stem = key + ':' + id;
                const occurrence = seen.get(stem) ?? 0;
                seen.set(stem, occurrence + 1);
                const value = song.albumPic;
                if (typeof value !== 'string' || !/^(?:blobref:|blob:|data:image\/)/i.test(value)) continue;
                const title = typeof song.name === 'string' && song.name.trim() ? song.name : '未命名歌曲';
                const charId = Array.isArray(song.customAuthorCharIds) && typeof song.customAuthorCharIds[0] === 'string'
                    ? song.customAuthorCharIds[0] : undefined;
                let slot = stem + ':' + occurrence;
                const live = result.get(slot)?.[0]?.cover;
                // If the original disappeared or changed, the mirror is a
                // separately selectable reference. Never copy it back into LS.
                const separate = mirror && (!live || live.value !== value || live.title !== title || live.charId !== charId);
                if (separate) slot += ':mirror';
                const cover = { key: slot, title, charId, value, source: separate ? label + '（本地镜像）' : label };
                const entries = result.get(slot) ?? [];
                entries.push({ cover, document, song });
                result.set(slot, entries);
            }
        }
    }
    return result;
}

export async function listMusicCovers(): Promise<MusicCover[]> {
    const mirror = await DB.getAssetRaw(MIRROR);
    return Array.from(slots(mirror?.data).values(), entries => entries[0].cover);
}
