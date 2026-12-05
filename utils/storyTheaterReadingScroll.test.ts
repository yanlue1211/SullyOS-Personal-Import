// @vitest-environment jsdom
import React, { act, useRef } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { beforeEach, afterEach, expect, it, vi } from 'vitest';
import { useStoryReadingScroll } from '../components/date/story/useStoryReadingScroll';

let root: Root, host: HTMLDivElement, scroller: HTMLDivElement;
let resize: ResizeObserverCallback, height: number, width: number, top: number;
let threadId: string, latest: () => void;
const disconnect = vi.fn();
function Harness() {
    const ref = useRef<HTMLDivElement>(null);
    latest = useStoryReadingScroll(ref, threadId);
    return React.createElement('div', { ref: (node: HTMLDivElement | null) => {
        Object.assign(ref, { current: node });
        if (!node) return;
        scroller = node;
        Object.defineProperties(node, {
            clientHeight: { configurable: true, get: () => height },
            clientWidth: { configurable: true, get: () => width },
            scrollHeight: { configurable: true, get: () => 2000 },
            scrollTop: { configurable: true, get: () => top, set: value => { top = Math.max(0, Math.min(value, 2000 - height)); } },
        });
    } });
}
const render = () => act(async () => root.render(React.createElement(Harness)));
const scroll = (value: number) => { scroller.scrollTop = value; scroller.dispatchEvent(new Event('scroll')); };
function resizeTo(nextHeight: number, browserAdjustedTop = top) {
    height = nextHeight;
    scroll(browserAdjustedTop);
    resize([], {} as ResizeObserver);
}
beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.stubGlobal('ResizeObserver', class {
        constructor(callback: ResizeObserverCallback) { resize = callback; }
        observe() {}
        disconnect = disconnect;
    });
    height = 700; width = 390; top = 1300; threadId = 'a'; disconnect.mockClear();
    host = document.createElement('div'); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
it('holds the same reading offset even at the end while the keyboard animates and closes', async () => {
    await render();
    for (const h of [600, 420, 350, 300, 350, 700]) {
        resizeTo(h, 2000-h);
        expect(top).toBe(1300);
    }
});
it('accepts intentional scrolling and only clamps when the expanded viewport requires it', async () => {
    await render(); scroll(450); resizeTo(350, 700); expect(top).toBe(450);
    scroll(1600); resizeTo(700, 1300); expect(top).toBe(1300);
    scroll(850); resizeTo(400, 1100); expect(top).toBe(850);
});
it('explicit new-turn navigation follows the newest message and updates the resize anchor', async () => {
    await render(); scroll(400); resizeTo(350); latest(); expect(top).toBe(1650);
    resizeTo(700); expect(top).toBe(1300);
    resizeTo(400); expect(top).toBe(1300);
});
it('ignores hidden zero-size frames and resets the anchor on rotation or switching stories', async () => {
    await render(); height=0; resize([], {} as ResizeObserver);
    resizeTo(350, 1500); expect(top).toBe(1300);
    width=700; resizeTo(380, 450); expect(top).toBe(450);
    threadId='b'; top=250; await render(); expect(disconnect).toHaveBeenCalledTimes(1);
    resizeTo(650, 400); expect(top).toBe(250);
});
