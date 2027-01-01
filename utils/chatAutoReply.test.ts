// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useChatDraft, type ChatDraft } from '../hooks/useChatDraft';
import { useChatAutoReply } from '../hooks/useChatAutoReply';

let root: Root;
let container: HTMLDivElement;
let options: Parameters<typeof useChatAutoReply>[0];
let controls: ReturnType<typeof useChatAutoReply>;
let draft: ChatDraft;
let renderCount = 0;
function Harness() {
    renderCount++;
    draft = useChatDraft(options.conversationId);
    controls = useChatAutoReply({ ...options, draft });
    return React.createElement('span', null, controls.seconds);
}
const render = (patch: Partial<typeof options> = {}) => {
    options = { ...options, ...patch };
    act(() => root.render(React.createElement(Harness)));
};
const advance = (ms: number) => act(() => vi.advanceTimersByTime(ms));
const send = (success = true) => act(() => controls.beginSend(options.conversationId)(success));

beforeEach(() => {
    vi.useFakeTimers();
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
    options = { enabled: true, conversationId: 'a', active: true, blocked: false, generating: false, onGenerate: vi.fn() };
    render();
});
afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.useRealTimers();
    vi.restoreAllMocks();
});

describe('two-second automatic reply', () => {
    it('only generates after a successful new send and exactly two ready seconds', () => {
        advance(5000);
        expect(options.onGenerate).not.toHaveBeenCalled();
        send(false);
        advance(5000);
        expect(options.onGenerate).not.toHaveBeenCalled();
        send();
        expect(controls.seconds).toBe(2);
        advance(1000);
        expect(controls.seconds).toBe(1);
        advance(999);
        expect(options.onGenerate).not.toHaveBeenCalled();
        advance(1);
        expect(options.onGenerate).toHaveBeenCalledTimes(1);
        advance(5000);
        expect(options.onGenerate).toHaveBeenCalledTimes(1);
    });

    it('waits through editing, drafts and any open panel, then starts a fresh two seconds', () => {
        render({ blocked: true });
        send();
        advance(5000);
        expect(controls.seconds).toBeNull();
        render({ blocked: false });
        advance(1500);
        render({ blocked: true });
        advance(5000);
        render({ blocked: false });
        advance(1999);
        expect(options.onGenerate).not.toHaveBeenCalled();
        advance(1);
        expect(options.onGenerate).toHaveBeenCalledTimes(1);
    });

    it('waits for every overlapping text, image or emoji save and resets on the latest completion', () => {
        send();
        advance(1500);
        let finishImage!: (sent: boolean) => void;
        let finishEmoji!: (sent: boolean) => void;
        act(() => { finishImage = controls.beginSend('a'); finishEmoji = controls.beginSend('a'); });
        advance(5000);
        act(() => finishEmoji(true));
        advance(5000);
        expect(options.onGenerate).not.toHaveBeenCalled();
        act(() => finishImage(true));
        advance(1999);
        expect(options.onGenerate).not.toHaveBeenCalled();
        advance(1);
        expect(options.onGenerate).toHaveBeenCalledTimes(1);
    });

    it('cancel stays cancelled through a late save and input changes, but a new send can re-arm', () => {
        send();
        let finish!: (sent: boolean) => void;
        act(() => { finish = controls.beginSend('a'); controls.cancel(); });
        act(() => finish(true));
        render({ blocked: true });
        render({ blocked: false });
        advance(5000);
        expect(options.onGenerate).not.toHaveBeenCalled();
        send();
        advance(2000);
        expect(options.onGenerate).toHaveBeenCalledTimes(1);
    });

    it.each([{ conversationId: 'b' }, { active: false }, { enabled: false }])('discards pending work and late completions after %o', patch => {
        send();
        let finish!: (sent: boolean) => void;
        act(() => { finish = controls.beginSend('a'); });
        render(patch);
        act(() => finish(true));
        render({ conversationId: 'a', active: true, enabled: true });
        advance(5000);
        expect(options.onGenerate).not.toHaveBeenCalled();
    });

    it('ignores a send callback captured by a different character', () => {
        render({ conversationId: 'b' });
        act(() => controls.beginSend('a')(true));
        advance(5000);
        expect(options.onGenerate).not.toHaveBeenCalled();
    });

    it('manual or external generation consumes the wait; fresh sends during generation can queue', () => {
        send();
        advance(1000);
        render({ generating: true });
        render({ generating: false });
        advance(5000);
        expect(options.onGenerate).not.toHaveBeenCalled();
        render({ generating: true });
        send();
        advance(5000);
        render({ generating: false });
        advance(2000);
        expect(options.onGenerate).toHaveBeenCalledTimes(1);
    });

    it('does not generate while the page is hidden and restarts the delay on return', () => {
        send();
        advance(1000);
        vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
        act(() => document.dispatchEvent(new Event('visibilitychange')));
        advance(5000);
        expect(options.onGenerate).not.toHaveBeenCalled();
        vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
        act(() => document.dispatchEvent(new Event('visibilitychange')));
        advance(1999);
        expect(options.onGenerate).not.toHaveBeenCalled();
        advance(1);
        expect(options.onGenerate).toHaveBeenCalledTimes(1);
    });
});

it.each(['真实录音','虚拟语音','虚拟图片','虚拟视频'])('waits while the %s composer is open and restarts two seconds after close', () => {
    send(); advance(1500);
    render({ mediaComposerOpen: true });
    advance(8000);
    expect(options.onGenerate).not.toHaveBeenCalled();
    expect(controls.seconds).toBeNull();
    // A new send inside the sheet still cannot start the clock.
    send(); advance(5000);
    expect(options.onGenerate).not.toHaveBeenCalled();
    render({ mediaComposerOpen: false });
    advance(1999); expect(options.onGenerate).not.toHaveBeenCalled();
    advance(1); expect(options.onGenerate).toHaveBeenCalledTimes(1);
});

// The composer subscribes to the text, the parent only needs a pending timer's readiness edges.
it('keeps the private-chat parent idle through Chinese input, then resumes a pending timer only when unfocused and empty', () => {
    act(() => controls.onInputFocusChange(true));
    const idle = renderCount;
    for (const val of ['n','ni','你','你好']) act(() => draft.set(val));
    expect(renderCount).toBe(idle);
    send(); advance(4500);
    expect(options.onGenerate).not.toHaveBeenCalled();
    act(() => controls.onInputFocusChange(false));
    advance(4000);
    expect(options.onGenerate).not.toHaveBeenCalled();
    const withText = renderCount;
    act(() => draft.set('你好呀'));
    expect(renderCount).toBe(withText);
    act(() => draft.set(''));
    advance(1300);
    act(() => draft.set('桌宠带话'));
    advance(4000);
    expect(options.onGenerate).not.toHaveBeenCalled();
    act(() => draft.set('  '));
    advance(1999); expect(options.onGenerate).not.toHaveBeenCalled();
    advance(1); expect(options.onGenerate).toHaveBeenCalledTimes(1);
});

it('photo return drops the old countdown, tolerates a late save and waits for follow-up text',()=>{
  send();advance(1900);
  let late!: (ok:boolean)=>void, photo!:()=>void;
  act(()=>{late=controls.beginSend('a');photo=controls.beginPhoto('a');});
  render({blocked:true});act(()=>{late(true);photo();});
  advance(5000);render({blocked:false});advance(5000);
  expect(options.onGenerate).not.toHaveBeenCalled();
  expect(controls.seconds).toBeNull();
  send();advance(2000);expect(options.onGenerate).toHaveBeenCalledTimes(1);
});
it('typing while the photo saves holds a new reply until the image is ready',()=>{
  let photo!:()=>void;
  act(()=>{photo=controls.beginPhoto('a');});
  send();advance(5000);expect(options.onGenerate).not.toHaveBeenCalled();
  act(()=>photo());advance(1999);expect(options.onGenerate).not.toHaveBeenCalled();
  advance(1);expect(options.onGenerate).toHaveBeenCalledTimes(1);
});

it('after a photo and follow-up text, a missed focus event cannot start a countdown over the composer', () => {
    const field = document.createElement('textarea');
    field.className = 'sully-chat-textarea';
    document.body.append(field);
    try {
        act(() => controls.beginPhoto('a')());
        act(() => field.focus());
        send(); advance(3000);
        expect(controls.seconds).toBeNull();
        expect(options.onGenerate).not.toHaveBeenCalled();
        act(() => field.blur());
        advance(1999); expect(options.onGenerate).not.toHaveBeenCalled();
        advance(1); expect(options.onGenerate).toHaveBeenCalledTimes(1);
    } finally { field.remove(); }
});
it('waits for keyboard dismissal after picker blur and resets on reopening', () => {
    const viewport = Object.assign(new EventTarget(), {scale:1, height:window.innerHeight-300});
    vi.stubGlobal('visualViewport',viewport);
    const resize = (delta:number) => act(() => {
        viewport.height=window.innerHeight-delta;
        viewport.dispatchEvent(new Event('resize'));
    });
    try {
        act(() => controls.beginPhoto('a')());
        send(); advance(4000); expect(controls.seconds).toBeNull();
        resize(0); advance(1500); resize(300); advance(3000);
        expect(options.onGenerate).not.toHaveBeenCalled();
        resize(0); advance(2000); expect(options.onGenerate).toHaveBeenCalledTimes(1);
    } finally { vi.unstubAllGlobals(); }
});
