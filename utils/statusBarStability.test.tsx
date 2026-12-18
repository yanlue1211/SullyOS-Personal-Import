// @vitest-environment jsdom
import React, { act, StrictMode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import StatusBar from '../components/os/StatusBar';
import type { SystemLog } from '../types';
let logs: SystemLog[] = [];
vi.mock('../context/OSContext', () => ({ useOS: () => ({ virtualTime: { hours: 8, minutes: 0 }, theme: {}, systemLogs: logs, clearLogs: vi.fn() }) }));
let root: Root, host: HTMLDivElement;
const render = async () => { await act(async () => root.render(<StrictMode><StatusBar/></StrictMode>)); };
const click = async (text: string) => { await act(async () => { const button = Array.from(host.querySelectorAll('button')).find(b => b.textContent?.includes(text)); expect(button).toBeTruthy(); button!.click(); }); };
const log = (id: string) => ({ id, timestamp: 100, type: 'error', source: 'unknown', message: id } as SystemLog);
beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    logs = [log('first-error')]; host = document.createElement('div'); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.restoreAllMocks(); vi.useRealTimers(); });
it('new errors cannot cancel clipboard fallback or mutate a selected manual snapshot', async () => {
    let reject!: (error: Error) => void;
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: vi.fn(() => new Promise((_, fail) => { reject = fail; })) } });
    Object.defineProperty(document, 'execCommand', { configurable: true, value: vi.fn(() => false) });
    await render(); await click('查看报错'); await click('复制全部');
    logs = [log('second-error'), ...logs]; await render();
    await act(async () => reject(new Error('denied')));
    const field = host.querySelector<HTMLTextAreaElement>('textarea[aria-label="手动复制全部日志"]')!;
    expect(field).toBeTruthy(); expect(JSON.parse(field.value).logs.map((x: any) => x.id)).toEqual(['first-error']);
    field.focus(); field.setSelectionRange(0, 20);
    logs = [log('third-error'), ...logs]; await render();
    expect(field.selectionEnd).toBe(20); expect(field.value).not.toContain('second-error');
    expect(host.textContent).toContain('自动复制失败');
    await click('复制全部');
    expect(vi.mocked(navigator.clipboard.writeText).mock.calls[1][0]).toContain('third-error');
    await act(async () => reject(new Error('denied')));
});
it('a clipboard promise that never settles still exposes manual copy after two seconds', async () => {
    vi.useFakeTimers();
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: () => new Promise(() => {}) } });
    Object.defineProperty(document, 'execCommand', { configurable: true, value: () => false });
    await render(); await click('查看报错'); await click('复制全部');
    await act(async () => { await vi.advanceTimersByTimeAsync(2100); });
    expect(host.querySelector('textarea')).toBeTruthy(); expect(host.textContent).toContain('自动复制失败');
});
it('removes battery listeners on unmount and does not install late subscriptions', async () => {
    const battery = new EventTarget() as any; battery.level = .5; battery.charging = true;
    const add = vi.spyOn(battery, 'addEventListener'), remove = vi.spyOn(battery, 'removeEventListener');
    Object.defineProperty(navigator, 'getBattery', { configurable: true, value: () => Promise.resolve(battery) });
    await render(); expect(add).toHaveBeenCalledTimes(2);
    await act(async () => root.render(<></>)); expect(remove).toHaveBeenCalledTimes(2);
    let resolve!: (value: any) => void;
    Object.defineProperty(navigator, 'getBattery', { configurable: true, value: () => new Promise(done => { resolve = done; }) });
    await render(); await act(async () => root.render(<></>));
    await act(async () => resolve(battery)); expect(add).toHaveBeenCalledTimes(2);
});
