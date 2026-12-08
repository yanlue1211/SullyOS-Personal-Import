import { afterEach, describe, expect, it, vi } from 'vitest';
import { withMemoryActivity, withMemoryOverwrite } from './overwriteGate';
afterEach(() => vi.unstubAllGlobals());
const locks = () => vi.stubGlobal('navigator', { locks: { request: async (_key: string, _options: unknown, callback: (lock: object) => unknown) => callback({}) } });
describe('memory overwrite leases', () => {
    it('refuses overwrite during a long operation and releases after failure', async () => {
        locks();
        let finish!: () => void;
        const pending = withMemoryActivity(() => new Promise<void>(resolve => { finish = resolve; }));
        await expect(withMemoryOverwrite(async () => 1)).rejects.toThrow('正在处理');
        finish(); await pending;
        await expect(withMemoryOverwrite(async () => { throw Error('failure'); })).rejects.toThrow('failure');
        expect(await withMemoryActivity(async () => 'released')).toBe('released');
    });
    it('blocks new work while exclusive import is awaiting embedding', async () => {
        locks(); let finish!: () => void;
        const pending = withMemoryOverwrite(() => new Promise<void>(resolve => { finish = resolve; }));
        await expect(withMemoryActivity(async () => 1)).rejects.toThrow('正在处理');
        await expect(withMemoryOverwrite(async () => 1)).rejects.toThrow('正在处理');
        finish(); await pending;
        expect(await withMemoryOverwrite(async () => 'released')).toBe('released');
    });
    it('allows existing nested tasks, fails closed without a browser-wide lock', async () => {
        vi.stubGlobal('navigator', {});
        expect(await withMemoryActivity(() => withMemoryActivity(async () => 2))).toBe(2);
        await expect(withMemoryOverwrite(async () => 1)).rejects.toThrow('Web Locks');
    });
    it('respects another tab holding the browser lock', async () => {
        vi.stubGlobal('navigator', { locks: { request: async (_key: string, _options: unknown, callback: (lock: null) => unknown) => callback(null) } });
        await expect(withMemoryOverwrite(async () => 1)).rejects.toThrow('正在处理');
    });
});
