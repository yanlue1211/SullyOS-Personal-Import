// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import ChatActionPages from '../components/chat/ChatActionPages';
import { loadChatInputPreferences, saveChatInputPreferences, savePanelOrder, CHAT_INPUT_PREFERENCES_KEY } from './chatInputPreferences';

vi.mock('./analytics', () => ({ trackEvent: vi.fn() }));

it('swaps across pages without activating a tile or overwriting group and hidden slots', () => {
    vi.useFakeTimers();
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    const el = document.createElement('div');
    document.body.append(el);
    const root = createRoot(el);
    const run = vi.fn();
    const ids = ['voice-input','virtual-media','image','location','transfer','poke','reroll','meetup','starwish'];
    function Panel() {
        const [page, setPage] = React.useState(0);
        return React.createElement(ChatActionPages, { panel:'private', dark:false, page, setPage, preview:false, htmlSettings:run,
            tiles:ids.map(key => React.createElement('button', {key, onClick:run}, key)) });
    }
    try {
        const stale = loadChatInputPreferences();
        savePanelOrder('group',['video','image']);
        savePanelOrder('private',[ids[0],'settings',...ids.slice(1)]);
        act(() => root.render(React.createElement(Panel)));
        const first = el.querySelector('button')!;
        act(() => { first.dispatchEvent(new MouseEvent('pointerdown',{bubbles:true})); vi.advanceTimersByTime(500); });
        act(() => { first.dispatchEvent(new MouseEvent('pointerup',{bubbles:true})); first.click(); });
        act(() => el.querySelector<HTMLButtonElement>('[aria-label="第 2 页"]')!.click());
        act(() => el.querySelector<HTMLButtonElement>('[data-chat-action="starwish"]')!.click());
        act(() => Array.from(el.querySelectorAll('button')).find(b => b.textContent === '完成')!.click());
        expect(run).not.toHaveBeenCalled();
        saveChatInputPreferences(stale);
        expect(loadChatInputPreferences().actionOrders).toEqual({
            group:['video','image'], private:['starwish','settings',...ids.slice(1,-1),'voice-input']
        });
    } finally {
        act(() => root.unmount());
        el.remove();
        localStorage.removeItem(CHAT_INPUT_PREFERENCES_KEY);
        vi.useRealTimers();
        vi.unstubAllGlobals();
    }
});
