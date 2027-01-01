import type { CharacterProfile, Message, StoryTheaterEntry } from '../types';

export type StoryMirrorScope = Pick<StoryTheaterEntry, 'writesToCharacterMemory' | 'branch'>;

/** 旧楼层可能残留镜像编号。只有明确处于真实时间陪伴模式时才能读写角色侧消息。 */
export const usesStoryMirrors = (entry: StoryMirrorScope): boolean =>
    !entry.branch && entry.writesToCharacterMemory === true;

type StoryRecipient = Pick<CharacterProfile, 'id' | 'memoryPalaceEnabled' | 'hideBeforeMessageId' | 'refinedMemories' | 'activeMemoryMonths'>;

/** 仅决定是否携带这一层正文，不写入角色记忆或修改原始记录。 */
export function storyFloorArchived(message: Message, entry: StoryMirrorScope, actors: StoryRecipient[],
    highWater: (id: string) => number): boolean {
    if (!usesStoryMirrors(entry)) return message.metadata?.theaterArchived === true;
    const mirrors = (message.metadata?.theaterMirrorIds || {}) as Record<string, number>;
    const recipients = actors.filter(actor => Number(mirrors[actor.id]) > 0);
    const remembered = (actor: StoryRecipient) => {
        const id = Number(mirrors[actor.id]);
        if (id <= highWater(actor.id)) return true;
        if (id >= (actor.hideBeforeMessageId || 0)) return false;
        const date = new Date(message.timestamp);
        const month = date.getFullYear() + '-' + String(date.getMonth() + 1).padStart(2, '0');
        return Boolean(actor.refinedMemories?.[month]) || !!actor.activeMemoryMonths?.includes(month);
    };
    const enabled = recipients.filter(actor => actor.memoryPalaceEnabled);
    return enabled.length ? enabled.every(remembered) : recipients.some(remembered);
}

export function collectStoryRelatedMessageIds(messages: Message[], entry: StoryMirrorScope): number[] {
    const ids = new Set<number>();
    const includeMirrors = usesStoryMirrors(entry);
    for (const message of messages) {
        if (Number.isFinite(message.id) && message.id > 0) ids.add(message.id);
        if (!includeMirrors) continue;
        const mirrorIds = Object.values((message.metadata?.theaterMirrorIds || {}) as Record<string, number>);
        for (const rawId of mirrorIds) {
            const numericId = Number(rawId);
            if (Number.isFinite(numericId) && numericId > 0) ids.add(numericId);
        }
    }
    return [...ids];
}
