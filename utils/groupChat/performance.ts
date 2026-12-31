// Foreground only. Never store event objects, text, participant IDs or URLs.
type Stage = '输入排队' | '输入到下一帧' | '主线程长任务' | '读取消息' | '保存文字' | '气泡提交' |
    '表情库' | '回复读库' | '云端同步' | '单人快照' | '输入避让' | '快照历史' | '快照召回' | '快照提示词' | '快照转写' | '快照打包' | '云端读取表情' | '发送到下一帧';
type Sample = { stage: Stage; at: number; ms: number; count?: number };
const now = () => performance.now();
const visible = () => typeof document !== 'undefined' && !document.hidden;
let session: ReturnType<typeof fresh> | undefined;
function fresh() {
    return { start: now(), samples: [] as Sample[], editing: -Infinity, pending: false };
}

export function startGroupTiming() {
    const current = session = fresh();
    let observer: PerformanceObserver | undefined;
    try {
        if (typeof PerformanceObserver !== 'undefined' && PerformanceObserver.supportedEntryTypes?.includes('longtask')) {
            observer = new PerformanceObserver(list => {
                if (session !== current) return;
                for (const item of list.getEntries()) recordGroupTime('主线程长任务', item.startTime, undefined, item.duration);
            });
            observer.observe({entryTypes:['longtask']});
        }
    } catch { observer = undefined; }
    return () => {
        observer?.disconnect();
        if (session === current) session = undefined;
    };
}

export function recordGroupTime(stage: Stage, start: number, count?: number, ms = now() - start) {
    if (!session || !visible() || start < session.start || ms < 0 || !Number.isFinite(ms)) return;
    const samples = session.samples;
    samples.push({ stage, at: Math.round(start - session.start), ms: Math.round(ms), count });
    if (samples.length > 400) samples.shift();
}

export async function timedGroup<T>(stage: Stage, task: () => Promise<T>, count?: number): Promise<T> {
    if (!session || !visible()) return task();
    const start = now();
    try { return await task(); }
    finally { recordGroupTime(stage, start, count); }
}

export function groupFrame(stage: '输入到下一帧' | '发送到下一帧', start: number) {
    const current = session;
    if (!current || !visible() || typeof requestAnimationFrame !== 'function') return;
    const input = stage === '输入到下一帧';
    if (input && current.pending) return;
    if (input) current.pending = true;
    const hide = () => {
        document.removeEventListener('visibilitychange', hide);
        cancelAnimationFrame(frame);
        if (input) current.pending = false;
    };
    const frame = requestAnimationFrame(() => {
        document.removeEventListener('visibilitychange', hide);
        if (input) current.pending = false;
        if (session === current) recordGroupTime(stage, start);
    });
    document.addEventListener('visibilitychange', hide);
}

export function groupInputTiming(stamp: number) {
    if (!session || !visible()) return;
    const t = session.editing = now();
    const start = stamp >= session.start && stamp <= t ? stamp : t;
    recordGroupTime('输入排队', start, undefined, t - start);
    groupFrame('输入到下一帧', start);
}

// Give a foreground editor a task boundary between heavy member builds.
// A background flush must never depend on animation frames.
export function yieldForGroupInput(): Promise<void> | undefined {
    if (!session || !visible() || now() - session.editing > 1200) return;
    return new Promise(resolve => {
        const finish = () => {
            clearTimeout(timer);
            document.removeEventListener('visibilitychange', finish);
            resolve();
        };
        const timer = setTimeout(finish, 32);
        document.addEventListener('visibilitychange', finish);
    });
}

export function groupReport() {
    const rows = session?.samples ?? [];
    const lines = ['群聊耗时 · 毫秒 · 最近 ' + rows.length + ' 项', '输入和发送以帧回调估算，云端包含网络等待。'];
    for (const stage of new Set(rows.map(r => r.stage))) {
        const times = rows.filter(r => r.stage === stage).map(r => r.ms).sort((a,b) => a-b);
        lines.push(stage + ' ×' + times.length + '  P95 ' + times[Math.ceil(times.length * .95)-1] + '  最大 ' + times[times.length-1]);
    }
    lines.push('较慢记录（+开始时间 / 耗时 / 数量）');
    const slow = rows.filter(r => r.ms >= 40).sort((a,b) => b.ms-a.ms).slice(0,24).sort((a,b) => a.at-b.at);
    for (const r of slow) lines.push('+' + r.at + ' ' + r.stage + ' / ' + r.ms + (r.count == null ? '' : ' / ' + r.count));
    return lines.join('\n');
}

export function clearGroupTiming() {
    if (session) { session.samples.length = 0; session.start = now(); }
}

// Share one request across the picker, suggestions and concurrent generation.
export function lazyLibrary<T>(load: () => Promise<T>) {
    let pending: Promise<T> | undefined;
    return () => pending ??= load().catch(error => { pending = undefined; throw error; });
}
