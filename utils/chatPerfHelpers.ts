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
