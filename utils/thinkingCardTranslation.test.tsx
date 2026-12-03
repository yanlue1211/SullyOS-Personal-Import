// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { ThinkingChainBlock } from '../components/chat/MessageItem';
it('shows original, translation and exact paired view without another request', async () => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    const host = document.createElement('div'); document.body.append(host);
    const root = createRoot(host), translate = vi.fn();
    try {
        await act(async () => root.render(<ThinkingChainBlock chain="I am here." initiallyExpanded onTranslate={translate}
            translation={{source:'I am here.',text:'我在这里。',segments:[{source:'I am here.',text:'我在这里。'}]}}/>));
        const click = async (name:string) => {const button=[...host.querySelectorAll('button')].find(el=>el.textContent===name);expect(button).toBeDefined();await act(async()=>button!.click());};
        expect(host.textContent).toContain('我在这里。');
        await click('原文');expect(host.textContent).toContain('I am here.');
        await click('中英对照');
        expect(host.querySelector('.sully-psyche-parallel-original')?.textContent).toBe('I am here.');
        expect(host.querySelector('.sully-psyche-parallel-translation')?.textContent).toBe('我在这里。');
        expect(translate).not.toHaveBeenCalled();
    } finally {await act(async()=>root.unmount());host.remove();}
});
