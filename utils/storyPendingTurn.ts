import { MeetingGeneration } from './meetingGeneration';

// A screen is temporary. Keep the lock through reply persistence, even if nobody is watching.
const pending = new Map<string, { generation: MeetingGeneration; rerollingId: number | null }>();
const listeners = new Set<() => void>();
export function watchStoryTurns(listener: () => void) {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
}
export const pendingStoryTurn = (entryId: string) => pending.get(entryId);

export function beginStoryTurn(entryId: string, rerollingId: number | null) {
    if (pending.has(entryId)) return;
    const generation = new MeetingGeneration('剧情见面');
    pending.set(entryId, { generation, rerollingId });
    listeners.forEach(listener => listener());
    return generation;
}

export function releaseStoryTurn(entryId: string, generation: MeetingGeneration) {
    if (pending.get(entryId)?.generation !== generation) return;
    pending.delete(entryId);
    listeners.forEach(listener => listener());
}
