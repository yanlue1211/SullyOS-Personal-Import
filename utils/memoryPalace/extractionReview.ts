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

type Decision = 'accept' | 'retry' | 'cancel';
let queue = Promise.resolve();
export function reviewExtraction(name: string, count: number, nodes: MemoryNode[], unpins: number, corrections: string[]) {
    const pending = queue.then(() => new Promise<Decision>((resolve, reject) => {
        const dialog = document.createElement('dialog');
        dialog.setAttribute('aria-label', '记忆提取审核');
        dialog.style.cssText = 'margin:auto;width:min(90vw,420px);max-height:80dvh;padding:0;border:none;border-radius:20px;color:#223a34;background:#fff;box-shadow:0 12px 48px #122b2540';
        const content = document.createElement('div');
        content.style.cssText = 'padding:20px;overflow:auto;max-height:53dvh;overflow-wrap:anywhere;white-space:pre-wrap;font-size:14px;line-height:1.6';
        dialog.append(content);
        const line = (text: string, style: string) => {
            const el = document.createElement('div');
            el.style.cssText = style;
            el.textContent = text;
            content.append(el);
        };
        line(name + ' · ' + count + ' 条聊天', 'font-size:12px;color:#53766b');
        line(nodes.length ? '请核对这 ' + nodes.length + ' 条记忆' : '这批聊天没有提取到新记忆', 'font-size:17px;font-weight:600;margin:6px 0');
        for (const node of nodes) line(node.content, 'padding:12px;background:#eff8f4;border-radius:12px;margin:8px 0');
        if (unpins) line('将摘下 ' + unpins + ' 张便利贴', 'padding:6px 0');
        for (const correction of corrections) line('纠正建议 · ' + correction, 'padding:6px 0');
        line('确认后推进整理进度。重新提取只检查这批聊天，会再次调用模型。取消后保留原文，自动整理暂停 30 分钟。', 'font-size:12px;color:#53766b;margin-top:12px');
        const actions = document.createElement('div');
        actions.style.cssText = 'display:flex;gap:6px;padding:12px;flex-wrap:wrap';
        dialog.append(actions);
        const finish = (value: Decision) => {
            dialog.close();
            dialog.remove();
            resolve(value);
        };
        for (const [key, label] of [['cancel','取消'],['retry','重新提取'],['accept',nodes.length ? '确认存入' : '确认完成']] as const) {
            const button = document.createElement('button');
            button.type = 'button';
            button.style.cssText = 'min-height:44px;flex:1 0 auto;padding:0 9px;font-size:13px;border:none;border-radius:12px;background:' + (key === 'accept' ? '#265c50;color:white' : '#eff5f2;color:#265c50');
            button.textContent = label;
            button.onclick = () => finish(key);
            actions.append(button);
        }
        dialog.oncancel = event => { event.preventDefault(); finish('cancel'); };
        document.body.append(dialog);
        try { dialog.showModal(); } catch (error) { dialog.remove(); reject(error); }
    }));
    queue = pending.then(() => {}, () => {});
    return pending;
}
