// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import Settings from '../apps/Settings';
import { XhsMcpClient } from './xhsMcpClient';

vi.mock('../context/OSContext', () => ({ useOS: () => context }));
vi.mock('../components/os/Modal', () => ({ default: ({isOpen, children}: any) => isOpen ? children : null }));
vi.mock('../components/settings/WebCacheControl', () => ({ default: () => '检查网页更新' }));
vi.mock('../components/settings/VersionInfo', () => ({ default: () => null }));
vi.mock('../components/settings/StorageUsagePanel', () => ({ default: () => null }));
vi.mock('../components/settings/ActiveMsgGlobalSettingsModal', () => ({ default: () => null }));
vi.mock('../components/settings/PushVapidSettingsModal', () => ({ PushVapidSettingsModal: () => null }));
vi.mock('../components/settings/ApiCallLogModal', () => ({ default: () => null }));
vi.mock('./avatarModelBackup', () => ({ getAvatarModelBackupInventory: async () => ({ models: [], totalBytes: 0 }) }));
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;


const context = {
    apiConfig: { baseUrl:'', apiKey:'', model:'' }, theme: {}, cloudBackupConfig: {},
    realtimeConfig: { xhsMcpConfig: { mode:'lite', enabled:true, cookie:'a1=old' } },
    characters: [], groups: [], userProfile: {}, apiPresets: [], availableModels: [],
    sysOperation: { status:'idle' }, updateRealtimeConfig:vi.fn(), addToast:vi.fn(), systemLogs:[],
};
const container = document.createElement('div');
document.body.append(container);
const root = createRoot(container);
afterEach(async () => {
    await act(async () => root.render(null));
    vi.restoreAllMocks();
    vi.clearAllMocks();
});

it('登录失败和修改测试链接前的旧结果均不能写回配置', async () => {
    await act(async () => root.render(createElement(Settings)));
    const section = Array.from(container.querySelectorAll('section')).find(s => s.querySelector('h2')?.textContent === '实时感知')!;
    await act(async () => section.querySelector('button')!.click());
    await act(async () => Array.from(section.querySelectorAll('button')).find(b => b.textContent?.trim() === '配置')!.click());
    const field = container.querySelector<HTMLInputElement>('[placeholder="粘贴小红书链接或分享文案"]')!;
    const button = field.closest('label')!.nextElementSibling!.nextElementSibling as HTMLButtonElement;
    const probe = vi.spyOn(XhsMcpClient,'testConnection').mockResolvedValue({connected:true, loggedIn:false});
    const setCookie = vi.spyOn(XhsMcpClient,'setCookie');
    await act(async () => button.click());
    expect(container.textContent).toContain('账号 · 校验失败');
    expect(context.updateRealtimeConfig).not.toHaveBeenCalled();
    let finish!: (response: {connected:boolean; loggedIn:boolean}) => void;
    probe.mockImplementationOnce(() => new Promise(resolve => { finish=resolve; }));
    await act(async () => button.click());
    expect(button.disabled).toBe(true);
    await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(field,'新链接');
        field.dispatchEvent(new Event('input',{bubbles:true}));
    });
    await act(async () => finish({connected:true,loggedIn:true}));
    expect(button.disabled).toBe(false);
    expect(container.textContent).not.toContain('账号 · 已登录');
    expect(context.updateRealtimeConfig).not.toHaveBeenCalled();
    expect(setCookie).not.toHaveBeenCalled();
});
