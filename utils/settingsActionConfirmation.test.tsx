// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { PushVapidSettingsModal } from '../components/settings/PushVapidSettingsModal';
import TrackerEntrySheet from '../components/handbook/TrackerEntrySheet';
import { loadPushVapid, savePushVapid } from './pushVapid';
import { generateVapidKeyPair } from './vapidGen';

vi.mock('./analytics', () => ({ trackEvent: vi.fn() }));
vi.mock('../context/OSContext', () => ({ useOS: () => ({ addToast: vi.fn() }) }));
vi.mock('./vapidGen', () => ({ generateVapidKeyPair: vi.fn(async () => ({ publicKey: 'new-pub', privateKey: 'new-priv' })) }));

let root: ReturnType<typeof createRoot>;
let host: HTMLDivElement;
beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
    localStorage.clear();
});
afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
    vi.clearAllMocks();
    vi.unstubAllGlobals();
});
const click = async (label: string) => {
    const button = [...document.querySelectorAll('button')].reverse().find(b => b.textContent?.trim() === label);
    expect(button, label).toBeTruthy();
    await act(async () => button!.click());
};
const mountPush = () => act(async () => root.render(<PushVapidSettingsModal open onClose={()=>{}}/>));
it('首次生成无需覆盖提示，重生成与清空均可取消', async () => {
    await mountPush();
    await click('生成新密钥对');
    expect(loadPushVapid().vapidPublicKey).toBe('new-pub');
    await click('🔄 重新生成密钥对');
    await click('取消');
    expect(generateVapidKeyPair).toHaveBeenCalledTimes(1);
    await click('🔄 重新生成密钥对');
    await click('确认重新生成');
    expect(generateVapidKeyPair).toHaveBeenCalledTimes(2);
    const clear = '清空 VAPID（重新部署后推送订阅要重建）';
    await click(clear);
    await click('取消');
    expect(loadPushVapid().vapidPublicKey).toBe('new-pub');
    await click(clear);
    await click('确认清空');
    expect(loadPushVapid().vapidPublicKey).toBe('');
});
it('复制清单遇到不完整凭据，取消后不覆盖也不复制', async () => {
    savePushVapid({ vapidPublicKey: 'partial', vapidPrivateKey: '' });
    const writeText = vi.fn();
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    await mountPush();
    await click('复制 env 清单');
    await click('取消');
    expect(generateVapidKeyPair).not.toHaveBeenCalled();
    expect(writeText).not.toHaveBeenCalled();
    expect(loadPushVapid().vapidPublicKey).toBe('partial');
});
it('打卡删除明确日期和项目，取消不关闭原表单', async () => {
    const close = vi.fn(), remove = vi.fn();
    await act(async () => root.render(<TrackerEntrySheet visible date="2026-12-27"
        tracker={{ name:'散步', schema:[], color:'#123456' } as any} existingEntry={{ values:{} } as any}
        onSave={vi.fn()} onCancel={close} onDelete={remove}/>));
    const ask = () => act(async () => host.querySelector<HTMLButtonElement>('[aria-label="删除"]')!.click());
    await ask();
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain('2026-12-27「散步」');
    await click('取消');
    expect(close).not.toHaveBeenCalled();
    expect(remove).not.toHaveBeenCalled();
    await ask();
    await click('删除');
    expect(remove).toHaveBeenCalledTimes(1);
    expect(close).not.toHaveBeenCalled();
});
