/** Runtime-only routing information. Keep the personal preset snapshots,
 * credential serialization and chat's inherited maxTokens unchanged. */
type Source = {maxTokens?: number};
const taskSources = new WeakMap<object, {value?: number; own: boolean}>();

function valid(source: object | null | undefined) {
    const n = (source as Source | undefined)?.maxTokens;
    return typeof n === 'number' && Number.isSafeInteger(n) && n > 0 ? n : undefined;
}

export function recordTaskSource<T extends object>(resolved: T, slot: object, own: boolean): T {
    taskSources.set(resolved, {value:valid(slot), own});
    return resolved;
}

/** Pass an explicit raw slot only when a feature selects it without the dialogue resolver. */
export function taskMaxTokens(api: object, fallback: number, slot?: object | null): number {
    if (slot) return valid(slot) ?? fallback;
    const route = taskSources.get(api);
    if (route?.own) return route.value ?? fallback;
    return Math.max(fallback, (route ? route.value : valid(api)) ?? fallback);
}

/** Endpoints previously left unbounded should only honor a dedicated setting. */
export function ownOutputLimit(slot?: object | null): {max_tokens?: number} {
    const value = valid(slot);
    return value ? {max_tokens:value} : {};
}
