import type { SystemLog, SystemLogContext } from '../types';
import type { ApiCallMeta } from './apiCallLog';
import { buildConsoleErrorSystemLog } from './networkFailureDiagnosis';
import { redactRelayTokensInText, extractCallerHint, sanitizeUrlForLog } from './networkRequestSource';
import { formatUnknownError } from './errorSelfCheck';

/** No query, fragment, inline source, DOM content or resource timing URL is retained. */
function scriptUrl(raw: string): string {
    try {
        const url = new URL(raw, location.href);
        if (!['https:', 'http:'].includes(url.protocol)) return `${url.protocol}[omitted]`;
        url.search = ''; url.hash = '';
        return sanitizeUrlForLog(url.href);
    } catch { return '[unavailable]'; }
}
export function runtimeEvidence(event: ErrorEvent | PromiseRejectionEvent | Event, kind: 'error' | 'rejection' | 'script-load'): NonNullable<SystemLogContext['runtime']> {
    const error = kind === 'rejection' ? (event as PromiseRejectionEvent).reason : (event as ErrorEvent).error;
    const ev = event as ErrorEvent;
    const filename = kind === 'script-load' ? (event.target as HTMLScriptElement)?.src : ev.filename;
    const opaque = kind === 'error' && /^script error\.?$/i.test(ev.message?.trim() || '') && !filename && !error;
    return {
        kind, opaque, errorObject: error != null, trusted: event.isTrusted === true,
        ...(filename ? { filename: scriptUrl(filename) } : {}),
        ...(ev.lineno ? { line: ev.lineno } : {}), ...(ev.colno ? { column: ev.colno } : {}),
        ...(typeof error?.name === 'string' ? { errorName: redactRelayTokensInText(error.name).slice(0, 80) } : {}),
        online: navigator.onLine, visibility: document.visibilityState,
        uptimeMs: Math.round(performance.now()),
        scripts: Array.from(document.scripts).filter(script => !!script.src).slice(-24).map(script => ({
            url: scriptUrl(script.src), type: script.type || 'classic', cors: script.crossOrigin || 'unspecified',
        })),
    };
}
export function buildRuntimeErrorLog(event: ErrorEvent | PromiseRejectionEvent | Event, kind: 'error' | 'rejection' | 'script-load', ambientMeta?: ApiCallMeta): SystemLog {
    const runtime = runtimeEvidence(event, kind);
    const error = kind === 'rejection' ? (event as PromiseRejectionEvent).reason : (event as ErrorEvent).error;
    const raw = kind === 'script-load' ? `脚本资源加载失败: ${runtime.filename}` : formatUnknownError(error ?? (event as ErrorEvent).message, '未知运行异常');
    const stacks = typeof error?.stack === 'string' ? error.stack : runtime.filename ? `${runtime.filename}:${runtime.line || 0}:${runtime.column || 0}` : undefined;
    const tag = kind === 'error' ? 'UncaughtError' : kind === 'rejection' ? 'UnhandledRejection' : 'ScriptLoad';
    const log = buildConsoleErrorSystemLog({ message: `[${tag}] ${raw}`, stacks,
        caller: extractCallerHint(stacks, { skipTopFrames: 0 }), ambientMeta });
    log.context = { ...log.context, failureKind: runtime.opaque ? 'opaque-script-error' : `runtime-${kind}`, runtime };
    if (runtime.opaque) {
        log.source = '运行异常（来源未知）';
        log.advice = { title: '脚本发生异常，来源尚未确定', action: '浏览器未提供脚本位置或调用栈。请复制技术详情排查；前台界面和脚本清单只是线索，不能认定为出错模块。' };
        log.detail += '\n诊断限制：浏览器未暴露异常来源；相同无来源事件合并计数，不代表已确认同一根因。脚本清单仅说明页面加载情况。';
    }
    return log;
}

// Signatures use full bounded message and actual stack/location, never ambient page/role names.
// A stable slot/id prevents a noisy background error evicting unrelated history or flashing per tick.
const REMIND_MS = 5 * 60_000;
export function aggregateRuntimeError(logs: SystemLog[], incoming: SystemLog): SystemLog[] {
    const stack = incoming.detail?.split('调用入口:')[1]?.split('\n').slice(0, 12).join('\n')
        || incoming.detail?.replace(/^当时前台状态:[^\n]*\n?/, '') || '';
    const signature = JSON.stringify([incoming.context?.runtime?.kind, incoming.message, incoming.context?.runtime?.filename,
        incoming.context?.runtime?.line, incoming.context?.runtime?.column, stack]);
    const index = logs.findIndex(log => log.signature === signature);
    const now = incoming.timestamp;
    if (index < 0) return [{ ...incoming, signature, occurrences: 1, firstOccurredAt: now, lastOccurredAt: now, lastAlertAt: now }, ...logs].slice(0, 50);
    const old = logs[index];
    const remind = now - (old.lastAlertAt ?? old.timestamp) >= REMIND_MS;
    const merged = { ...old, occurrences: (old.occurrences ?? 1) + 1, lastOccurredAt: now,
        context: incoming.context, lastAlertAt: remind ? now : old.lastAlertAt,
        alertRevision: (old.alertRevision ?? 0) + (remind ? 1 : 0) };
    const next = [...logs]; next[index] = merged;
    // Only the occasional reminder moves the row; every occurrence remains counted.
    return remind ? [merged, ...next.filter((_, i) => i !== index)] : next;
}
