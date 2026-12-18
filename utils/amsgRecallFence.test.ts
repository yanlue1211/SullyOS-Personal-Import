import { expect, it } from 'vitest';
import { isRecallFenceCurrent } from './amsgRecallFence';

it('allows old snapshots until an unread recall is synchronized', () => {
    expect(isRecallFenceCurrent(undefined, undefined)).toBe(true);
    expect(isRecallFenceCurrent('42', undefined)).toBe(false);
    expect(isRecallFenceCurrent('42', 41)).toBe(false);
    expect(isRecallFenceCurrent('42', 42)).toBe(true);
    expect(isRecallFenceCurrent('42', 43)).toBe(true);
});
