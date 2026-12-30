import { afterEach, expect, it, vi } from 'vitest';
import { groupBubblePace, remainingPreview } from './bubblePace';
import { directorPreviewBubbles } from './streamPreview';

afterEach(() => { vi.useRealTimers(); });
const lines = ['甲','乙','丙'].map((text,i) => ({charId:String(i),text}));
it('paces batched stream deltas and cancels the pending tail at handover', async () => {
    vi.useFakeTimers();
    const lengths: number[] = [];
    const pace = groupBubblePace(new AbortController().signal, rows => lengths.push(rows.length));
    pace.preview(lines);
    pace.preview(lines);
    expect(lengths).toEqual([1]);
    await vi.advanceTimersByTimeAsync(600);
    expect(lengths).toEqual([1,2]);
    const shown = pace.finish();
    const saved = {id:10,charId:'0',role:'assistant',type:'text',content:'甲'};
    expect(remainingPreview(shown,[saved],9)).toEqual([lines[1]]);
    expect(remainingPreview(shown,[{...saved,role:'user'}],9)).toEqual(shown);
    expect(remainingPreview(shown,[{...saved,content:'不同'}],9)).toEqual([]);
    await pace.beforeBubble('0','甲');
    await pace.beforeBubble('1','乙');
    pace.refreshed();
    let released = false;
    const waiting = pace.beforeBubble('2','丙').then(()=>{released=true;});
    await vi.advanceTimersByTimeAsync(500);
    expect(released).toBe(false);
    await vi.advanceTimersByTimeAsync(1000);
    await waiting;
    expect(lengths).toEqual([1,2]);
});
it('stops a pending wait on cancellation', async () => {
    vi.useFakeTimers();
    const abort = new AbortController();
    const pace = groupBubblePace(abort.signal, () => {});
    await pace.beforeBubble('a','第一条');
    const pending = pace.beforeBubble('b');
    abort.abort();
    await pending;
    expect(vi.getTimerCount()).toBe(0);
});
it('does not preview a later reply ahead of voice or command actions', () => {
    for (const content of ['<语音>你好</语音>', '[[PRIVATE:秘密]]']) {
        const raw=JSON.stringify(['你好啊',content,'收到啦'].map(content=>({charId:'a',content})));
        expect(directorPreviewBubbles(raw,['a'],true)).toEqual([{charId:'a',text:'你好啊'}]);
    }
});
