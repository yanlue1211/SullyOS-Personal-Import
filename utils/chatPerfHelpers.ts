import type { Message } from "../types";

/** 作者 fd7e762（随 #925 转正）的流式预览合并器。 */
export const STREAM_PREVIEW_INTERVAL_MS = 60;

/**
 * 把高频触发合并成固定节奏：schedule 只登记「有新内容」，每 intervalMs 至多跑一次 run。
 * 用 setTimeout 而不是 requestAnimationFrame：页面在后台时后者不触发。
 */
export function createCoalescedRunner(run: () => void, intervalMs: number) {
    let timer: ReturnType<typeof setTimeout> | null = null;
    let dirty = false;
    let stopped = false;
    const clear = () => { if (timer !== null) { clearTimeout(timer); timer = null; } };
    /** 立刻同步补跑挂起的那一次。 */
    const flush = () => {
        clear();
        if (!dirty) return;
        dirty = false;
        run();
    };
    return {
        schedule: () => {
            dirty = true;
            if (!stopped && timer === null) timer = setTimeout(flush, intervalMs);
        },
        flush,
        /** 撤掉定时器且不再定时；挂起的内容留着，之后 flush 仍能补上。 */
        stop: () => { stopped = true; clear(); },
    };
}

/** Author fd7e762: read the renderable tail, retaining the existing 200-row fallback. */
export const CHAT_REFRESH_FULL_LIMIT = 200;
export async function readChatRefreshTail(
    read: (limit: number) => Promise<Message[]>, wanted: number,
    isVisible: (message: Message) => boolean,
): Promise<Message[]> {
    if (wanted >= 100000) return read(CHAT_REFRESH_FULL_LIMIT);
    const limit = wanted + 16;
    const tail = await read(limit);
    if (limit >= CHAT_REFRESH_FULL_LIMIT || tail.length < limit) return tail;
    return tail.filter(isVisible).length >= wanted ? tail : read(CHAT_REFRESH_FULL_LIMIT);
}

export function pickVoiceHydrationTargets(
    messages: Message[], hasVoice: (id: number) => boolean, checkedEmpty: ReadonlySet<number>,
): Message[] {
    return messages.filter(m => m.id && m.type === 'text' && m.role !== 'user' && !hasVoice(m.id) && !checkedEmpty.has(m.id));
}
