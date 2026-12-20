// @vitest-environment jsdom
import { act, createElement as h, useSyncExternalStore } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { useChatDraft, useChatDraftText, type ChatDraft } from '../hooks/useChatDraft';

it('切群保留各自草稿，延迟发送不会清掉另一群同文，打字不反复更新列表', () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    const host = document.createElement('div'), root = createRoot(host);
    let current!: ChatDraft, renders = 0;
    function Input({ draft }: { draft: ChatDraft }) {
        return h('span', null, useChatDraftText(draft));
    }
    function Group({ id }: { id: string }) {
        renders++;
        current = useChatDraft(id);
        const blocked = useSyncExternalStore(current.subscribe, current.hasText);
        return h('div', { 'data-blocked': blocked }, h(Input, { draft: current }));
    }
    const open = (id: string) => act(() => root.render(h(Group, { id })));
    try {
        open('a');
        const a = current;
        act(() => a.set('同'));
        const before = renders;
        act(() => a.set('同文'));
        expect(renders).toBe(before);
        open('b');
        expect(host.textContent).toBe('');
        act(() => current.set('同文'));
        act(() => a.set(text => text === '同文' ? '' : text));
        expect(host.textContent).toBe('同文');
        open('a');
        expect(host.firstElementChild?.getAttribute('data-blocked')).toBe('false');
        open('b');
        expect(host.textContent).toBe('同文');
    } finally {
        act(() => root.unmount());
        vi.unstubAllGlobals();
    }
});
