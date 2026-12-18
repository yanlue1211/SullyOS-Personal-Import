/** Coordination only: leaves extraction, recall and watermarks unchanged. */
const KEY = 'sully:memory-overwrite-maintenance:v1';
let active = 0;
let exclusive = false;
const busy = () => new Error('记忆正在处理或校准，请待本次完成后再试');

/** Shared leases span the entire async operation, including its model request. */
export async function withMemoryActivity<T>(work: () => Promise<T>): Promise<T> {
    if (exclusive) throw busy();
    active++;
    try {
        if (typeof navigator !== 'undefined' && navigator.locks?.request) {
            return await navigator.locks.request(KEY, { mode: 'shared', ifAvailable: true }, lock => {
                if (!lock) throw busy();
                return work();
            });
        }
        return await work();
    } finally { active--; }
}

/** No queued exclusive lease: nested shared operations cannot deadlock. */
export async function withMemoryOverwrite<T>(work: () => Promise<T>): Promise<T> {
    if (exclusive || active) throw busy();
    exclusive = true;
    try {
        // A local Set cannot coordinate tabs. Refuse an actual import without Web Locks.
        if (typeof navigator === 'undefined' || !navigator.locks?.request) {
            throw new Error('当前浏览器不支持跨页面记忆校准锁，请使用支持 Web Locks 的浏览器');
        }
        return await navigator.locks.request(KEY, { mode: 'exclusive', ifAvailable: true }, lock => {
            if (!lock) throw busy();
            return work();
        });
    } finally { exclusive = false; }
}
