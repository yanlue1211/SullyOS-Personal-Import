// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import ScheduleApp from '../apps/ScheduleApp';

const mocks = vi.hoisted(() => ({
    save: vi.fn(),
    toast: vi.fn(),
    request: vi.fn(),
    entry: { id: 'anniversary', title: '一起去看海', date: '2099-11-28', charId: 'role' },
}));
vi.mock('../context/OSContext', () => ({
    useOS: () => ({
        theme: {}, openApp: vi.fn(),
        characters: [{ id: 'role', name: '小鹿' }],
        apiConfig: { apiKey: 'test', baseUrl: 'https://example.invalid', model: 'test' },
        addToast: mocks.toast,
        userProfile: { name: '用户' },
        characterGroups: [],
    }),
}));
vi.mock('./db', () => ({
    DB: { getAllTasks: async () => [], getAllAnniversaries: async () => [mocks.entry], saveAnniversary: mocks.save },
}));
vi.mock('./context', () => ({
    ContextBuilder: { buildCharacterRequest: async (_: unknown, messages: unknown) => messages },
}));
vi.mock('./memoryPalace/pipeline', () => ({ injectMemoryPalace: async () => {} }));
vi.mock('./analytics', () => ({ trackEvent: vi.fn() }));
vi.mock('../components/os/TokenImg', () => ({ default: () => null }));

it('opens without a generation request and saves a comment only after a click', async () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.stubGlobal('fetch', mocks.request);
    mocks.request.mockResolvedValue(new Response(JSON.stringify({
        choices: [{ message: { content: '下次也一起去' } }],
    })));
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    try {
        await act(async () => root.render(createElement(ScheduleApp)));
        expect(mocks.request).not.toHaveBeenCalled();
        await act(async () => {
            const tab = [...host.querySelectorAll('button')].find(button => ['纪念日', 'SERVER EVENTS', 'Timeline'].includes(button.textContent || ''));
            expect(tab).toBeDefined();
            tab?.click();
        });
        expect(mocks.request).not.toHaveBeenCalled();
        await act(async () => {
            const button = [...host.querySelectorAll('button')].find(item => item.textContent === '生成留言');
            expect(button).toBeDefined();
            button?.click();
        });
        expect(mocks.request).toHaveBeenCalledOnce();
        expect(mocks.save).toHaveBeenCalledWith(expect.objectContaining({ id: 'anniversary', aiThought: '下次也一起去' }));
    } finally {
        await act(async () => root.unmount());
        host.remove();
        vi.unstubAllGlobals();
    }
});
