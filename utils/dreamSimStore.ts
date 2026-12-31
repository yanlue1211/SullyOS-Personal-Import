// 全局「梦境」生成状态。
// 放在模块作用域而非 DreamTheater 内部，这样：
//   1. 生成中即使离开小屋 App（甚至切到别的 OS App），状态/提示依旧存在；
//   2. PhoneShell 里的全局指示条可以随处显示进度，点一下深链回到那场梦。
import { useSyncExternalStore } from 'react';
import type { DreamScript } from '../types';

export type DreamGenState =
    | { status: 'idle' }
    | { status: 'loading'; charId: string; charName: string }
    | { status: 'ready'; charId: string; charName: string; script: DreamScript }
    | { status: 'error'; charId: string; charName: string };

export type GlobalDreamState = DreamGenState & {
    deepLink?: boolean; // 用户点了全局指示条，请求小屋直接进入那场梦
};

type Entry = Exclude<DreamGenState, { status: 'idle' }>;
const idle = { status: 'idle' } as const;
const entries = new Map<string, Entry>();
const watching = new Set<string>();
const listeners = new Set<() => void>();
let featured: GlobalDreamState = idle;
let target: string | undefined;

function emit(keepCurrent = false) {
    const linked = target && entries.get(target);
    const visible = [...entries.values()].filter(e => !watching.has(e.charId));
    const current = featured;
    if (linked) featured = { ...linked, deepLink: true };
    else if (!(keepCurrent && current.status !== 'idle' && visible.includes(current))) {
        featured = visible.find(e => e.status === 'ready') ?? visible.find(e => e.status === 'loading') ?? idle;
    }
    listeners.forEach(l => l());
}

export const dreamSimStore = {
    get: (): GlobalDreamState => featured,
    getFor: (id: string): DreamGenState => entries.get(id) ?? idle,
    set(entry: Entry) {
        entries.set(entry.charId, entry);
        emit();
    },
    restore(entry: Entry) {
        if (entries.has(entry.charId)) return;
        entries.set(entry.charId, entry);
        emit(true);
    },
    // 播放只隐藏指示条。中途离开可从头再看，醒来才消费该角色的结果。
    watch(id: string) {
        watching.add(id);
        emit();
        return () => { watching.delete(id); emit(); };
    },
    reset(id?: string) {
        if (id === undefined) { entries.clear(); watching.clear(); }
        else { entries.delete(id); watching.delete(id); }
        if (id === undefined || id === target) target = undefined;
        emit();
    },
    requestOpen(id = featured.status === 'idle' ? undefined : featured.charId) {
        if (!id || !entries.has(id)) return;
        target = id;
        emit();
    },
    clearDeepLink() {
        if (target) { target = undefined; emit(); }
    },
    subscribe: (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; },
};

export function useDreamSim(charId?: string): GlobalDreamState {
    const read = charId === undefined ? dreamSimStore.get : () => dreamSimStore.getFor(charId);
    return useSyncExternalStore(dreamSimStore.subscribe, read, read);
}
