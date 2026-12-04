// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { aggregateRuntimeError, buildRuntimeErrorLog } from './runtimeErrors';
import { serializeSystemLogsExport } from './networkRequestSource';
import type { SystemLog } from '../types';
beforeEach(() => { document.head.innerHTML = ''; });
const opaque = () => new ErrorEvent('error', { message: 'Script error.' });
describe('runtime error evidence and aggregation', () => {
    it('keeps masked errors alertable and marks source unknown, with bounded safe script evidence', () => {
        const script = document.createElement('script');
        script.src = 'https://user:password@cdn.example.test/runtime.js?key=secret#secret-fragment';
        document.head.append(script);
        const inline = document.createElement('script'); inline.type = 'application/json'; inline.textContent = 'PRIVATE_CHAT'; document.head.append(inline);
        const log = buildRuntimeErrorLog(opaque(), 'error', { appName: '聊天' });
        expect(log.silent).toBeUndefined(); expect(log.source).toContain('未知');
        expect(log.context?.attributionMode).toBe('ambient');
        expect(log.context?.runtime).toMatchObject({ opaque: true, errorObject: false, kind: 'error', visibility: 'visible' });
        const exported = serializeSystemLogsExport([log]);
        expect(exported).not.toMatch(/password|secret|PRIVATE_CHAT/);
        expect(log.context?.runtime?.scripts).toEqual([{ url: 'https://<redacted>@cdn.example.test/runtime.js', cors: 'unspecified', type: 'classic' }]);
    });
    it('retains error class, filename, stack and line/column without credentials', () => {
        const error = new TypeError('Broken call sk-1234567890abcdefghijklm');
        error.stack = 'TypeError: Broken call\n at tick (https://same.test/assets/build/module.js?api_key=private:8:9)';
        const log = buildRuntimeErrorLog(new ErrorEvent('error', { message: error.message, error,
            filename: 'https://same.test/assets/build/module.js?token=private#fragment', lineno: 8, colno: 9 }), 'error');
        expect(log.context?.runtime).toMatchObject({ filename: 'https://same.test/assets/build/module.js', line: 8, column: 9, errorName: 'TypeError', opaque: false });
        expect(serializeSystemLogsExport([log])).not.toContain('private');
        expect(log.detail).toContain('module.js');
    });
    it('20 cross-page occurrences occupy one stable slot and retain other errors', () => {
        let logs: SystemLog[] = [];
        const other = { id: 'other', timestamp: 2, type: 'error', source: 'DB', message: 'Real database error' } as SystemLog;
        for (let i = 0; i < 20; i++) {
            const incoming = buildRuntimeErrorLog(opaque(), 'error', { appName: i % 2 ? '设置' : '聊天' });
            incoming.timestamp = 1000 + i * 10_000;
            logs = aggregateRuntimeError(logs, incoming);
            if (i === 0) logs = [other, ...logs];
        }
        expect(logs).toHaveLength(2); expect(logs[0]).toBe(other);
        expect(logs[1]).toMatchObject({ occurrences: 20, firstOccurredAt: 1000, lastOccurredAt: 191000 });
        expect(logs[1].alertRevision || 0).toBe(0);
    });
    it('does not merge the same message at different stacks or merge different long messages', () => {
        const make = (file: string, text = 'boom') => buildRuntimeErrorLog(new ErrorEvent('error', { message: text, filename: file, lineno: 1 }), 'error');
        let logs = aggregateRuntimeError([], make('https://site.test/a.js'));
        logs = aggregateRuntimeError(logs, make('https://site.test/b.js'));
        logs = aggregateRuntimeError(logs, make('https://site.test/a.js', 'x'.repeat(180) + 'one'));
        logs = aggregateRuntimeError(logs, make('https://site.test/a.js', 'x'.repeat(180) + 'two'));
        expect(logs).toHaveLength(4);
    });
    it('renews serious unresolved error alert after five minutes and keeps the count', () => {
        const first = buildRuntimeErrorLog(opaque(), 'error'); first.timestamp = 1000;
        const next = buildRuntimeErrorLog(opaque(), 'error'); next.timestamp = 301001;
        const logs = aggregateRuntimeError(aggregateRuntimeError([], first), next);
        expect(logs[0]).toMatchObject({ id: first.id, occurrences: 2, alertRevision: 1, lastAlertAt: next.timestamp });
    });
});
