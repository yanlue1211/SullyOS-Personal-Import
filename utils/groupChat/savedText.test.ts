import { expect, it } from 'vitest';
import type { Message } from '../../types';
import { appendSavedGroupText, reconcileGroupWindow } from './renderWindow';

it('keeps committed text ordered, bounded and stable across late refreshes', () => {
    const row = (id: number) => ({ id, content: String(id) } as Message);
    const older = [row(1), row(3)];
    const next = appendSavedGroupText(older, row(2), 2);
    expect(next.map(m => m.id)).toEqual([2,3]);
    expect(next[1]).toBe(older[1]);
    expect(appendSavedGroupText(next, row(3), 2)).toBe(next);
    expect(reconcileGroupWindow(next, next.map(m => ({...m})))).toBe(next);
    expect(appendSavedGroupText(next, row(4), 2).map(m => m.id)).toEqual([3,4]);
});
