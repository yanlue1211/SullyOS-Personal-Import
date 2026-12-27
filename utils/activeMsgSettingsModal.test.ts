import { editApiText, readApiSecret } from '../test/helpers/apiField';
// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ActiveMsg2GlobalConfig, RealtimeConfig } from '../types';

const client = vi.hoisted(() => ({
  getGlobalConfig: vi.fn(),
  getPushStatus: vi.fn(),
  getCapabilities: vi.fn().mockResolvedValue(null),
  probeWorkerVersion: vi.fn().mockResolvedValue({ state: 'unknown', deployed: null, expected: 'test', autoUpdate: null }),
  probeInstantChatSupport: vi.fn().mockResolvedValue(false),
  getCronTriggerState: vi.fn().mockResolvedValue(null),
}));
vi.mock('./activeMsgClient', () => ({
  ActiveMsgClient: client,
  fetchWorkerDiagnostics: vi.fn().mockResolvedValue({ reachable: false, reason: '测试未连接' }),
  fetchWorkerTickReport: vi.fn().mockResolvedValue({ ok: false, reason: '测试未连接' }),
}));
// Opening the form must not contact a deployment service or save fake test credentials.
vi.mock('./cfProvision', () => ({}));
vi.mock('./amsgStateSync', () => ({ isWorkerUrlCleared: (prev: string, next: string) => !!prev && !next }));
vi.mock('./activeMsgStore', () => ({
  ActiveMsgStore: { saveGlobalConfig: vi.fn().mockResolvedValue(undefined) },
  maskActiveMsgUserId: (value: string) => value,
}));
vi.mock('./analytics', () => ({ trackEvent: vi.fn() }));

import { ActiveMsgStore } from './activeMsgStore';
import ActiveMsgGlobalSettingsModal from '../components/settings/ActiveMsgGlobalSettingsModal';
import { fetchWorkerDiagnostics } from './activeMsgClient';

const initialConfig: ActiveMsg2GlobalConfig = { userId: 'test-user', workerUrl: '' };
const subscribedPush = {
  supported: true,
  permission: 'granted',
  hasSubscription: true,
  vapidConfigured: false,
  transport: 'web-push',
};

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}

let host: HTMLDivElement;
let root: Root;
const onClose = vi.fn();

async function render(open = true) {
  await act(async () => {
    root.render(React.createElement(ActiveMsgGlobalSettingsModal, {
      isOpen: open,
      onClose,
      addToast: vi.fn(),
      realtimeConfig: {} as RealtimeConfig,
    }));
  });
}

async function click(label: string) {
  const button = Array.from(host.querySelectorAll('button')).find((item) => item.textContent === label);
  expect(button, `Missing button: ${label}`).toBeTruthy();
  await act(async () => { button!.click(); });
}

beforeEach(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  vi.useFakeTimers();
  client.getGlobalConfig.mockReset().mockResolvedValue(initialConfig);
  client.getPushStatus.mockReset().mockResolvedValue(subscribedPush);
  vi.mocked(fetchWorkerDiagnostics).mockReset().mockResolvedValue({ reachable: false, reason: '测试未连接' });
  onClose.mockClear();
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => { root.unmount(); });
  host.remove();
  vi.useRealTimers();
});

describe('主动消息 2.0 配置入口', () => {
  it('本地配置还没返回时先显示可关闭的加载面板', async () => {
    client.getGlobalConfig.mockReturnValue(new Promise(() => {}));
    await render();
    expect(host.textContent).toContain('主动消息 2.0');
    expect(host.textContent).toContain('正在读取本地配置');
    expect(host.querySelector('input')).toBeNull();
    await act(async () => { host.querySelector<HTMLButtonElement>('.amsg-back')!.click(); });
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('推送检查一直没返回也能编辑配置', async () => {
    client.getGlobalConfig.mockResolvedValue({ ...initialConfig, workerUrl: 'https://worker.invalid' });
    client.getPushStatus.mockReturnValue(new Promise(() => {}));
    await render();
    expect(host.querySelector('input[placeholder="https://amsg.你的账号.workers.dev"]')).not.toBeNull();
    expect(host.textContent).toContain('检查中');
  });

  it('推送尚未查明时不把已连接的设备说成没有推送权限', async () => {
    client.getGlobalConfig.mockResolvedValue({ ...initialConfig, workerUrl: 'https://worker.invalid', initializedAt: 1 });
    client.getPushStatus.mockReturnValue(new Promise(() => {}));
    vi.mocked(fetchWorkerDiagnostics).mockResolvedValue({
      reachable: true,
      report: {
        config: { ok: true, missing: [], message: '配置齐全', warnings: [] },
        storage: {
          reachable: true, schemaReady: true, missingTables: [], missingColumns: [],
          pushSubscriptionRegistered: true,
          pushDelivery: { probed: true, gone: null, registeredAtMs: 1 },
          pendingTasks: 0, overdueTasks: 0, oldestOverdueMinutes: null,
        },
        tick: 'healthy',
        server: { version: '2.6.0-next.36', featureCount: 27 },
        vapidPublicKey: 'test-public-key',
      },
    });
    await render();
    expect(host.textContent).not.toContain('先开启通知与推送：');
    expect(host.textContent).not.toContain('有问题');
    expect(host.textContent).toContain('正在检查推送状态');
  });

  it('共享密钥默认折叠且不会自动修改；只有手动展开时才能触碰「随机」', async () => {
    client.getGlobalConfig.mockResolvedValue({ ...initialConfig, serverToken: 'deployed-token' });
    await render();
    expect(host.querySelector('input[placeholder="worker 配了 AMSG_SERVER_TOKEN 才需要填"]')).toBeNull();
    expect(Array.from(host.querySelectorAll('button')).some((item) => item.textContent === '随机')).toBe(false);
    expect(host.textContent).toContain('共享密钥 · 已填好');
    const expand = Array.from(host.querySelectorAll('button')).find((item) => item.textContent?.includes('共享密钥'));
    expect(expand).toBeTruthy();
    await act(async () => { expand!.click(); });
    expect(readApiSecret(host.querySelector('[data-api-secret][aria-label="worker 配了 AMSG_SERVER_TOKEN 才需要填"]')!)).toBe('deployed-token');
    expect(Array.from(host.querySelectorAll('button')).some((item) => item.textContent === '随机')).toBe(true);
  });

  it('推送检查失败后保留配置，并能单独重试', async () => {
    client.getGlobalConfig.mockResolvedValue({ ...initialConfig, workerUrl: 'https://worker.invalid' });
    client.getPushStatus.mockRejectedValueOnce(new Error('Push service failed'));
    await render();
    expect(host.textContent).toContain('推送状态读取失败');
    expect(host.querySelector('input')).not.toBeNull();
    await click('重试推送检查');
    expect(host.textContent).not.toContain('推送状态读取失败');
    expect(host.textContent).toContain('已开启');
  });

  it('推送检查超时后可重试，迟到的旧结果不覆盖新状态', async () => {
    client.getGlobalConfig.mockResolvedValue({ ...initialConfig, workerUrl: 'https://worker.invalid' });
    const pending = deferred<typeof subscribedPush>();
    client.getPushStatus.mockReturnValueOnce(pending.promise);
    await render();
    await act(async () => { await vi.advanceTimersByTimeAsync(10_000); });
    expect(host.textContent).toContain('推送状态检查超时');
    await click('重试推送检查');
    await act(async () => { pending.resolve({ ...subscribedPush, hasSubscription: false }); });
    expect(host.textContent).toContain('已开启');
    expect(host.textContent).not.toContain('推送状态检查超时');
  });

  it('本地配置读取失败时显示重试，不把空配置当成存档', async () => {
    client.getGlobalConfig.mockRejectedValueOnce(new Error('IndexedDB unavailable'));
    await render();
    expect(host.textContent).toContain('本地配置读取失败');
    expect(host.querySelector('input')).toBeNull();
    await click('重试读取配置');
    expect(host.querySelector('input')).not.toBeNull();
    expect(host.textContent).not.toContain('本地配置读取失败');
  });

  it('本地配置读取超时后可重试，迟到的旧配置不会替换新配置', async () => {
    const pending = deferred<ActiveMsg2GlobalConfig>();
    client.getGlobalConfig.mockReturnValueOnce(pending.promise);
    await render();
    await act(async () => { await vi.advanceTimersByTimeAsync(10_000); });
    expect(host.textContent).toContain('本地配置读取超时');
    await click('重试读取配置');
    await act(async () => { pending.resolve({ userId: 'old', workerUrl: 'https://old.invalid' }); });
    const input = host.querySelector<HTMLInputElement>('input[placeholder="https://amsg.你的账号.workers.dev"]');
    expect(input?.value).toBe('');
  });

  it('关闭再打开时不会接收上次打开的迟到配置', async () => {
    const pending = deferred<ActiveMsg2GlobalConfig>();
    client.getGlobalConfig.mockReturnValueOnce(pending.promise);
    await render();
    await render(false);
    await render();
    await act(async () => { pending.resolve({ userId: 'old', workerUrl: 'https://old.invalid' }); });
    const input = host.querySelector<HTMLInputElement>('input[placeholder="https://amsg.你的账号.workers.dev"]');
    expect(input?.value).toBe('');
  });

  it('关闭再打开时不会接收上次打开的迟到推送状态', async () => {
    client.getGlobalConfig.mockResolvedValue({ ...initialConfig, workerUrl: 'https://worker.invalid' });
    const pending = deferred<typeof subscribedPush>();
    client.getPushStatus.mockReturnValueOnce(pending.promise);
    await render();
    await render(false);
    await render();
    await act(async () => { pending.resolve({ ...subscribedPush, hasSubscription: false }); });
    expect(host.textContent).toContain('已开启');
  });

  it('重试推送检查不会重新载入并替换当前表单', async () => {
    client.getGlobalConfig.mockResolvedValue({ ...initialConfig, workerUrl: 'https://worker.invalid' });
    client.getPushStatus.mockRejectedValueOnce(new Error('Push service failed'));
    await render();
    client.getGlobalConfig.mockResolvedValue({ userId: 'other', workerUrl: 'https://other.invalid' });
    await click('重试推送检查');
    const input = host.querySelector<HTMLInputElement>('input[placeholder="https://amsg.你的账号.workers.dev"]');
    expect(input?.value).toBe('https://worker.invalid');
    expect(host.textContent).toContain('已开启');
  });

  it('总开关暂停时打开面板不向 Worker 发探测请求，并保留连接和密钥', async () => {
    client.getCapabilities.mockClear();
    client.probeWorkerVersion.mockClear();
    client.probeInstantChatSupport.mockClear();
    client.getCronTriggerState.mockClear();
    client.getGlobalConfig.mockResolvedValue({
      ...initialConfig, workerUrl: 'https://worker.invalid', initializedAt: 1,
      enabled: false, serverToken: 'saved-token',
    });
    await render();
    expect(host.textContent).toContain('主动消息 2.0 总开关 · 已暂停');
    expect(host.querySelector('[aria-label=功能总览]')?.textContent).not.toContain('不可用');
    expect(client.getCapabilities).not.toHaveBeenCalled();
    expect(client.probeWorkerVersion).not.toHaveBeenCalled();
    expect(client.probeInstantChatSupport).not.toHaveBeenCalled();
    expect(client.getCronTriggerState).not.toHaveBeenCalled();
    expect(fetchWorkerDiagnostics).not.toHaveBeenCalled();
    expect(host.querySelector<HTMLInputElement>('input[placeholder="https://amsg.你的账号.workers.dev"]')?.value)
      .toBe('https://worker.invalid');
    expect(host.textContent).toContain('共享密钥 · 已填好');
    expect(host.textContent).toContain('总开关已暂停');
  });
});

it('opens the saved backend first, keeps one visible panel and resets to overview on return',async()=>{
 client.getGlobalConfig.mockClear();
 client.getGlobalConfig.mockResolvedValue({...initialConfig,workerUrl:'https://worker.invalid/secret',initializedAt:1});
 await render();
 const page=host.querySelector('.amsg-detail-page')!;
 expect(page.querySelector('.amsg-endpoint')?.textContent).toBe('worker.invalid');
 expect(page.querySelector('.amsg-connection-state')?.textContent).toBe('后台暂不可达');
 expect(page.textContent).not.toContain('一键部署');
 for(const label of ['概览','连接','推送','对话与管理']){
   await click(label);
   const visible=page.querySelectorAll('[role=tabpanel]:not([hidden])');
   expect(visible).toHaveLength(1);
   expect(page.querySelector('[aria-selected=true]')?.getAttribute('aria-controls')).toBe(visible[0].id);
 }
 await render(false);
 await render();
 expect(host.querySelector('[aria-selected=true]')?.textContent).toBe('概览');
 expect(client.getGlobalConfig).toHaveBeenCalledTimes(2);
});

it.each(['保留地址', '仍然清空', '关闭设置'])('清空后台地址需确认，%s', async action => {
  const workerUrl = 'https://worker.invalid';
  client.getGlobalConfig.mockResolvedValue({ ...initialConfig, workerUrl });
  await render();
  const input = host.querySelector<HTMLInputElement>('input[placeholder="https://amsg.你的账号.workers.dev"]')!;
  const save = vi.mocked(ActiveMsgStore.saveGlobalConfig);
  save.mockClear();
  editApiText(input, '');
  await act(async () => { await vi.advanceTimersByTimeAsync(1050); });
  const dialog = [...document.querySelectorAll('[role="dialog"]')].find(el => el.textContent?.includes('清空 Worker 地址？'))!;
  expect(dialog.textContent).toContain('定时任务不会被取消');
  expect(save).not.toHaveBeenCalled();
  if (action === '关闭设置') await render(false);
  else await act(async () => {
    [...dialog.querySelectorAll('button')].find(b => b.textContent === action)!.click();
  });
  expect(dialog.isConnected).toBe(false);
  if (action === '仍然清空') expect(save).toHaveBeenCalledWith(expect.objectContaining({workerUrl: ''}));
  else {
    expect(save).not.toHaveBeenCalled();
    if (action === '保留地址') expect(input.value).toBe(workerUrl);
  }
});
