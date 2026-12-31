import { it, expect, vi } from 'vitest';
import { noteComposerInput, snapshotInputGate } from './amsgInputPriority';

it('私聊和群聊输入顺延快照，切后台立刻解除，持续输入也能按预算推进', async () => {
  vi.useFakeTimers({toFake:['setTimeout','clearTimeout','performance']});
  const doc = Object.assign(new EventTarget(), {hidden:false});
  vi.stubGlobal('document', doc);
  try {
    const gate = snapshotInputGate();
    noteComposerInput();
    const done = vi.fn();
    const first = gate()!.then(done);
    await vi.advanceTimersByTimeAsync(3000);
    noteComposerInput();
    await vi.advanceTimersByTimeAsync(3499);
    expect(done).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    await first;
    noteComposerInput();
    const second = gate()!.then(done);
    await vi.advanceTimersByTimeAsync(3000);
    noteComposerInput();
    await vi.advanceTimersByTimeAsync(2500);
    await second;
    const last = snapshotInputGate()();
    doc.hidden=true;
    doc.dispatchEvent(new Event('visibilitychange'));
    await last;
    expect(gate()).toBeUndefined();
    expect(vi.getTimerCount()).toBe(0);
  } finally { vi.unstubAllGlobals(); vi.useRealTimers(); }
});
