import type { CharacterProfile } from '../../types';

/** Older async character snapshots must not resurrect calibrated archive text. */
export function preserveMemoryOverwrite(previous: CharacterProfile | undefined, incoming: CharacterProfile): CharacterProfile {
    const fence = previous?.memoryOverwriteFence;
    if (!fence || (incoming.memoryOverwriteFence?.revision ?? 0) >= fence.revision) return incoming;
    const protectedIds = new Set(fence.archiveIds);
    const stored = new Map(previous.memories.filter(m => protectedIds.has(m.id)).map(m => [m.id, m]));
    const memories = incoming.memories.map(m => stored.get(m.id) ?? m);
    const present = new Set(memories.map(m => m.id));
    for (const memory of stored.values()) if (!present.has(memory.id)) memories.push(memory);
    const result = { ...incoming, memories, memoryOverwriteFence: fence,
        memoryPalaceInjection: undefined, roomPlatesInjection: undefined };
    for (const key of fence.monthlyKeys ?? []) {
        const text = previous.refinedMemories?.[key];
        if (typeof text === 'string') result.refinedMemories = { ...result.refinedMemories, [key]: text };
    }
    for (const key of fence.profileKeys ?? []) {
        const text = readCalibrationField(previous, key);
        if (typeof text === 'string') writeCalibrationField(result, key, text);
    }
    return result;
}

/** Explicit profile field pointers, never fuzzy text matching. */
export function readCalibrationField(character: CharacterProfile, key: string): string | undefined {
    if (key === 'writerPersona') return character.writerPersona;
    const match = /^selfInsights:(\d+)$/.exec(key);
    return match ? character.selfInsights?.[Number(match[1])] : undefined;
}
export function writeCalibrationField(character: CharacterProfile, key: string, text: string): void {
    if (key === 'writerPersona') character.writerPersona = text;
    else {
        const index = Number(key.split(':')[1]);
        character.selfInsights = [...(character.selfInsights ?? [])];
        character.selfInsights[index] = text;
    }
}
