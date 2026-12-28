import { createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import ExtractionReview, { type Decision } from '../../components/chat/ExtractionReview';
import type { MemoryNode } from './types';

export const EXTRACTION_RETRY_BACKOFF_MS = 30 * 60_000;
const failures = new Map<string, number>();
const retryKey = (id: string) => 'mp_extractRetryAfter_' + id;
export function deferExtraction(id: string, failed: boolean) {
    const until = failed ? Date.now() + EXTRACTION_RETRY_BACKOFF_MS : 0;
    if (until) failures.set(id, until);
    else failures.delete(id);
    try {
        if (until) localStorage.setItem(retryKey(id), String(until));
        else localStorage.removeItem(retryKey(id));
    } catch { /* use the in-page timer */ }
}
export function extractionDeferred(id: string) {
    let until = failures.get(id) || 0;
    try { until = Number(localStorage.getItem(retryKey(id))) || 0; } catch {}
    return until > Date.now() && until <= Date.now() + EXTRACTION_RETRY_BACKOFF_MS;
}

let queue = Promise.resolve();
export function reviewExtraction(name: string, count: number, nodes: MemoryNode[], unpins: number, corrections: string[], userName?: string) {
    const pending = queue.then(() => new Promise<Decision>((resolve, reject) => {
        const dialog = document.createElement('dialog');
        dialog.setAttribute('aria-label', '记忆提取审核');
        dialog.className = 'memory-review';
        dialog.style.cssText = 'margin:auto;width:min(90vw,384px);padding:0;overflow:auto;border:1px solid rgba(148,163,184,.18);border-radius:28px;background:linear-gradient(160deg,#fff,#f8fafc);box-shadow:0 20px 50px -20px rgba(15,23,42,.35)';
        const root = createRoot(dialog);
        let finished = false;
        const finish = (value: Decision) => {
            if (finished) return;
            finished = true;
            if (dialog.open) dialog.close();
            root.unmount();
            dialog.remove();
            resolve(value);
        };
        dialog.oncancel = event => { event.preventDefault(); finish('cancel'); };
        dialog.onclose = () => finish('cancel');
        document.body.append(dialog);
        try {
            flushSync(() => root.render(createElement(ExtractionReview, { name, count, nodes, unpins, corrections, userName, finish })));
            dialog.showModal();
        } catch (error) {
            root.unmount();
            dialog.remove();
            reject(error);
        }
    }));
    queue = pending.then(() => {}, () => {});
    return pending;
}
