import type { WorldEpisode, WorldProfile } from '../../types';

export type PhoneEntry = {
    episodeId: string;
    round: number;
    charId: string;
    idx: number;
    original: readonly string[];
} & ({ type: 'post' | 'memo' } | {
    type: 'comment';
    commentIndex: number;
    comments: readonly { from: string; text: string }[];
});

// 动态和备忘没有独立 ID。下标的内容或顺序已变化时，不能把旧编辑写到另一条上。
export function editPhoneEntry(world: WorldProfile, episode: WorldEpisode | undefined, target: PhoneEntry,
    newText: string | null): WorldEpisode | null {
    if (!episode || episode.worldId !== world.id || episode.id !== target.episodeId || episode.round !== target.round) return null;
    const { charId, idx, original } = target;
    const beat = episode.beats.find(b => b.charId === charId);
    if (!beat) return null;
    const list = [...((target.type === 'memo' ? beat.memo : beat.phone?.posts) || [])];
    if (!Number.isInteger(idx) || idx < 0 || idx >= list.length ||
        list.length !== original.length || list.some((s, i) => s !== original[i])) return null;
    const key = (i: number) => `${episode.round}_${charId}_${i}`;
    const reactions = world.feedReactions;
    if (target.type === 'comment') {
        const rx = reactions?.[key(idx)];
        if (!reactions || !rx || newText !== null || !rx.comments[target.commentIndex] ||
            rx.comments.length !== target.comments.length || rx.comments.some((c, i) =>
                c.from !== target.comments[i].from || c.text !== target.comments[i].text)) return null;
        rx.comments = rx.comments.filter((_, i) => i !== target.commentIndex);
        if (!rx.comments.length && !rx.likes) delete reactions[key(idx)];
    } else {
        if (newText === null) {
            list.splice(idx, 1);
            if (target.type === 'post' && reactions) {
                for (let i = idx; i < list.length; i++) {
                    if (reactions[key(i + 1)]) reactions[key(i)] = reactions[key(i + 1)];
                    else delete reactions[key(i)];
                }
                delete reactions[key(list.length)];
            }
        } else list[idx] = newText;
        if (target.type === 'memo') beat.memo = list;
        else beat.phone = { ...beat.phone, posts: list };
    }
    world.updatedAt = Date.now();
    return episode;
}
