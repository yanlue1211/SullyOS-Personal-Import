import type { GameSession, GameLog, GameActionOption } from '../types';

// 使用存档的最新字段，只接到本轮开始时看到的那一段剧情后面。
export function sameGameProgress(current: GameSession, base: GameSession) {
    return current.id === base.id && current.createdAt === base.createdAt &&
        current.logs.length === base.logs.length &&
        current.logs.every((log, i) => log.id === base.logs[i].id && log.content === base.logs[i].content);
}

interface TurnChanges {
    newLocation?: string;
    hpChange?: number;
    sanityChange?: number;
    goldChange?: number;
    newItem?: string;
    suggested_actions?: GameActionOption[];
}

export function applyGameTurn(current: GameSession, base: GameSession, keep: number, logs: GameLog[], changes: TurnChanges | null) {
    if (!sameGameProgress(current, base) || !logs.length || keep < 0 || keep > current.logs.length) return null;
    const status = { ...current.status };
    if (changes?.newLocation) status.location = changes.newLocation;
    if (changes?.hpChange && Number.isFinite(Number(changes.hpChange))) status.health = Math.max(0, Math.min(100, (status.health ?? 100) + Number(changes.hpChange)));
    if (changes?.sanityChange && Number.isFinite(Number(changes.sanityChange)) && !current.sanityLocked) status.sanity = Math.max(0, Math.min(100, (status.sanity ?? 100) + Number(changes.sanityChange)));
    if (changes?.goldChange && Number.isFinite(Number(changes.goldChange))) status.gold = Math.max(0, (status.gold ?? 0) + Number(changes.goldChange));
    if (changes?.newItem) status.inventory = [...status.inventory, changes.newItem];
    return { ...current, logs: [...current.logs.slice(0, keep), ...logs], status,
        suggestedActions: changes?.suggested_actions || [], lastPlayedAt: Date.now() };
}
