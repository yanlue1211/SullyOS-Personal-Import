import { useEffect, useRef, useSyncExternalStore } from 'react';
import { STOP_TAP_GRACE_MS } from '../utils/groupChat/roundRegistry';

// 攻略本按开场 / 每份存档独立持有请求。切到别的页面不取消用户已经发起的请求。
interface GenerationTurn { signal: AbortSignal; commit: () => void }
interface Run { label: string; controller: AbortController; started: number; saving: boolean }
const runs = new Map<string, Run>();
const failures = new Map<string, string>();
const listeners = new Set<() => void>();
const completed = new Set<(key: string) => Promise<void>>();
let version = 0;
function notify() {
    version++;
    listeners.forEach(fn => fn());
}
function subscribe(listener: () => void) {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
}
const snapshot = () => version;
export function dismissGeneration(key: string) {
    const run = runs.get(key);
    if (run && !run.saving) run.controller.abort();
    if (failures.delete(key)) notify();
}

export function useGuidebookGeneration(key: string) {
    useSyncExternalStore(subscribe, snapshot);
    const current = runs.get(key);
    async function run<T>(label: string, work: (turn: GenerationTurn) => Promise<T>) {
        if (runs.has(key)) return;
        const entry: Run = { label, controller: new AbortController(), started: Date.now(), saving: false };
        const signal = entry.controller.signal;
        runs.set(key, entry);
        failures.delete(key);
        notify();
        try {
            const result = await work({ signal, commit() {
                if (signal.aborted) throw new DOMException('已停止', 'AbortError');
                entry.saving = true;
                notify();
            } });
            if (signal.aborted) return;
            // 读回新进度后再允许提交，避免上一回合的选项短暂恢复可点。
            await Promise.all(Array.from(completed, fn => fn(key)));
            return result;
        } catch (error) {
            if (!signal.aborted) failures.set(key, error instanceof Error ? error.message : '生成失败，请重试');
        } finally {
            runs.delete(key);
            notify();
        }
    }
    return {
        run, running: !!current, label: current?.label, failure: failures.get(key),
        canStop: !!current && !current.saving && !current.controller.signal.aborted,
        stop() {
            if (!current || current.saving || Date.now() - current.started < STOP_TAP_GRACE_MS) return;
            current.controller.abort();
            notify();
        },
    };
}

export function useGuidebookCompleted(onDone: (key: string) => Promise<void>) {
    const latest = useRef(onDone);
    latest.current = onDone;
    useEffect(() => {
        const listener = (key: string) => {
            return latest.current(key).catch(error => console.warn('[攻略本] 重新读取存档失败', error));
        };
        completed.add(listener);
        return () => { completed.delete(listener); };
    }, []);
}
