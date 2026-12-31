// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, createElement, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { FloatingSettingsContext } from './settingsNavigation';
import Settings from '../apps/Settings';
import type { APIConfig } from '../types';

vi.mock('../context/OSContext', () => ({ useOS: () => context }));
vi.mock('../components/os/Modal', () => ({ default: () => null }));
vi.mock('../components/settings/WebCacheControl', () => ({ default: () => '检查网页更新' }));
vi.mock('../components/settings/VersionInfo', () => ({ default: () => null }));
vi.mock('../components/settings/StorageUsagePanel', () => ({ default: () => null }));
vi.mock('../components/settings/ActiveMsgGlobalSettingsModal', () => ({ default: () => null }));
vi.mock('../components/settings/PushVapidSettingsModal', () => ({ PushVapidSettingsModal: () => null }));
vi.mock('../components/settings/ApiCallLogModal', () => ({ default: () => null }));
vi.mock('./avatarModelBackup', () => ({ getAvatarModelBackupInventory: async () => ({ models: [], totalBytes: 0 }) }));
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

let context: any;
let saved: APIConfig;
const container = document.createElement('div');
document.body.append(container);
const root = createRoot(container);
function Harness({ entry }: { entry?: 'api' | 'vision' | 'audio' | 'backup' | 'appearance' }) {
    const [apiConfig, setApiConfig] = useState(saved);
    context = {
        apiConfig, updateApiConfig: (patch: Partial<APIConfig>) => {
            saved = { ...saved, ...patch };
            localStorage.setItem('os_api_config', JSON.stringify(saved));
            setApiConfig(saved);
        },
        theme: {}, realtimeConfig: {}, cloudBackupConfig: {}, characters: [], groups: [],
        userProfile: {}, apiPresets: [], availableModels: [], sysOperation: { status: 'idle' },
        updateTheme: vi.fn(), updateCharacter: vi.fn(), addToast: vi.fn(), systemLogs: [], clearLogs: vi.fn(),
    };
    return entry ? createElement(FloatingSettingsContext.Provider, { value: { entry, close: vi.fn(), open: vi.fn() } }, createElement(Settings)) : createElement(Settings);
}
function apiSection() {
    return Array.from(container.querySelectorAll('section')).find(section => section.querySelector('h2')?.textContent === 'API 配置')!;
}
function visionTab() {
    return Array.from(apiSection().querySelectorAll<HTMLButtonElement>('[role="tab"]')).find(tab => tab.textContent?.startsWith('识图'))!;
}
function visionSection() {
    return Array.from(apiSection().querySelectorAll('[role="tabpanel"]')).find(panel => panel.id === visionTab().getAttribute('aria-controls'))!;
}
async function openVision() {
    await act(async () => {
        if (!apiSection().querySelector('[role="tab"]')) apiSection().querySelector('button')!.click();
    });
    await act(async () => { visionTab().click(); });
}
afterEach(async () => { await act(async () => { root.render(null); }); vi.restoreAllMocks(); });

describe('识图设置开关', () => {
    it('首次配置未填完整时不接入，关闭也保留尚未保存的输入', async () => {
        saved = { baseUrl: 'https://main.test/v1', apiKey: 'main-key', model: 'main' };
        await act(async () => { root.render(createElement(Harness)); });
        await openVision();
        await act(async () => { visionSection().querySelector<HTMLButtonElement>('[role="switch"]')!.click(); });
        expect(saved.visionApi?.enabled).not.toBe(true);
        expect(visionTab().textContent).toContain('未接入');
        const urlInput = visionSection().querySelector<HTMLInputElement>('input[type="text"]')!;
        await act(async () => {
            urlInput.focus();
            Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(urlInput, 'https://draft.test/v1');
            urlInput.dispatchEvent(new Event('input', { bubbles: true }));
        });
        await act(async () => { visionSection().querySelector<HTMLButtonElement>('[role="switch"]')!.click(); });
        expect(saved.visionApi?.enabled).toBe(false);
        expect(urlInput.value).toBe('https://draft.test/v1');
    });

    it('关掉立即改变徽标并落盘，重新打开设置保持关闭，凭据保留', async () => {
        saved = { baseUrl: 'https://main.test/v1', apiKey: 'main-key', model: 'main',
            visionApi: { enabled: true, baseUrl: 'https://vision.test/v1', apiKey: 'vision-key', model: 'vision' } };
        await act(async () => { root.render(createElement(Harness)); });
        await openVision();
        expect(visionTab().textContent).toContain('已接入');
        await act(async () => { visionSection().querySelector<HTMLButtonElement>('[role="switch"]')!.click(); });
        expect(visionSection().querySelector('[role="switch"]')!.getAttribute('aria-checked')).toBe('false');
        expect(visionTab().textContent).toContain('未接入');
        expect(JSON.parse(localStorage.getItem('os_api_config')!).visionApi).toEqual({
            enabled: false, baseUrl: 'https://vision.test/v1', apiKey: 'vision-key', model: 'vision',
        });
        await act(async () => { root.render(null); });
        await act(async () => { root.render(createElement(Harness)); });
        await openVision();
        expect(visionSection().querySelector('[role="switch"]')!.getAttribute('aria-checked')).toBe('false');
        await act(async () => { visionSection().querySelector<HTMLButtonElement>('[role="switch"]')!.click(); });
        expect(saved.visionApi?.enabled).toBe(true);
        expect(visionTab().textContent).toContain('已接入');
        expect(saved.model).toBe('main');
    });
});

for (const entry of ['api', 'vision', 'audio', 'backup'] as const) {
    it(`floating ${entry} mounts only the selected existing section and keeps saved credentials`, async () => {
        saved = { baseUrl: 'https://main.test/v1', apiKey: 'saved-key', model: 'saved-model' } as APIConfig;
        await act(async () => root.render(createElement(Harness, { entry })));
        expect(container.textContent?.includes('检查网页更新')).toBe(entry === 'backup');
        expect(container.textContent).not.toContain('系统设置');
        expect(container.textContent).not.toContain('悬浮球复位抢救');
        if (entry === 'api' || entry === 'vision') {
            const selected = container.querySelector('[role=tab][aria-selected=true]')!;
            expect(selected.textContent).toContain(entry === 'vision' ? '识图' : '对话');
            expect(container.textContent).not.toContain('语音转文字 · 通话麦克风');
        } else if (entry === 'audio') {
            expect(container.textContent).toContain('语音转文字 · 通话麦克风');
            expect(container.textContent).not.toContain('新建预设');
        } else {
            expect(container.textContent).toContain('导出');
            expect(container.textContent).not.toContain('新建预设');
        }
        expect(saved.apiKey).toBe('saved-key'); expect(saved.model).toBe('saved-model');
    });
}

it('主 API 免密测试不发送占位凭据，换地址后忽略旧模型列表', async () => {
    saved = { baseUrl: 'https://own.test/v1', apiKey: '', model: 'demo', apiType: 'openai' } as APIConfig;
    await act(async () => root.render(createElement(Harness)));
    await act(async () => { if (!apiSection().querySelector('[role=tab]')) apiSection().querySelector('button')!.click(); });
    const find = (name: string) => [...apiSection().querySelectorAll('button')].find(b => b.textContent?.trim() === name)!;
    const test = find('🧪 测试连接');
    expect(test.disabled).toBe(false);
    const fetcher = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(Response.json({ choices: [{ message: { content: 'ok' } }] }));
    await act(async () => test.click());
    expect(new Headers(fetcher.mock.calls[0][1]?.headers).has('Authorization')).toBe(false);
    expect(apiSection().textContent).toContain('连接成功');
    const apply = vi.fn();
    context.setAvailableModels = apply;
    let finish!: (res: Response) => void;
    fetcher.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    await act(async () => find('刷新模型列表').click());
    const input = [...apiSection().querySelectorAll('input')].find(el => el.value === saved.baseUrl)!;
    await act(async () => {
        input.focus();
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, 'https://next.test/v1');
        input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(fetcher.mock.calls[1][1]?.signal?.aborted).toBe(true);
    await act(async () => finish(Response.json({data:[{id:'stale'}]})));
    expect(apply).not.toHaveBeenCalled();
    expect(apiSection().textContent).not.toContain('连接成功');
    expect(saved.baseUrl).toBe('https://own.test/v1');
});

it('外观急救取消不动样式，确认只还原全局和角色聊天白框', async () => {
    saved = { baseUrl: 'https://main.test/v1', apiKey: '', model: 'main' };
    await act(async () => { root.render(createElement(Harness, { entry: 'appearance' })); });
    context.theme.chatChromeCustomCss = 'global';
    context.characters.push({ id: 'one', chromeCustomCss: 'local' });
    const click = async (label: string) => {
        const button = [...container.querySelectorAll('button')].find(b => b.textContent?.trim() === label);
        expect(button, label).toBeTruthy();
        await act(async () => button!.click());
    };
    await click('一键还原全部聊天白框美化（救援）');
    await click('取消');
    expect(context.updateTheme).not.toHaveBeenCalled();
    expect(context.updateCharacter).not.toHaveBeenCalled();
    await click('一键还原全部聊天白框美化（救援）');
    await click('还原');
    expect(context.updateTheme).toHaveBeenCalledWith({ chatChromeCustomCss: '' });
    expect(context.updateCharacter).toHaveBeenCalledWith('one', { chromeCustomCss: '' });
});

it('本地免密识图允许测试，保存流式开关后重进仍生效且主 API 不变', async () => {
    saved = {baseUrl:'https://main.test/v1', apiKey:'main', model:'main', stream:false, reasoningEffort:'low',
        visionApi:{enabled:true,baseUrl:'http://localhost:8080/v1', apiKey:'',model:'vision'}};
    const toggle = () => visionSection().querySelector<HTMLInputElement>('[aria-label="识图流式响应"]')!;
    await act(async () => { root.render(createElement(Harness)); });
    await openVision();
    expect(toggle().checked).toBe(false);
    const effort = () => visionSection().querySelector<HTMLSelectElement>('select[aria-label="推理强度"]')!;
    expect(effort().value).toBe('auto');
    await act(async () => {
        effort().value = 'high';
        effort().dispatchEvent(new Event('change', {bubbles:true}));
    });
    const buttons = Array.from(visionSection().querySelectorAll('button'));
    expect(buttons.find(b=>b.textContent?.includes('测试识图'))!.disabled).toBe(false);
    await act(async () => { toggle().click(); });
    await act(async () => { buttons.find(b=>b.textContent?.includes('保存识图 API'))!.click(); });
    expect(saved.stream).toBe(false);
    expect(saved.visionApi?.stream).toBe(true);
    expect(saved.visionApi?.reasoningEffort).toBe('high');
    expect(saved.reasoningEffort).toBe('low');
    await act(async () => { root.render(null); });
    await act(async () => { root.render(createElement(Harness)); });
    await openVision();
    expect(toggle().checked).toBe(true);
    expect(effort().value).toBe('high');
});
