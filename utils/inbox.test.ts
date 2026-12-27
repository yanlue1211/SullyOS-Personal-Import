import { it, expect } from 'vitest';
import { inboxOrder, groupPreview, preview, inboxTime } from './inbox';
it('keeps pins ahead of newer chats while sorting both sections', () => {
  expect(
    [1, 4, 3, 2]
      .map((time) => ({ time, pinned: time < 3 }))
      .sort(inboxOrder)
      .map((r) => r.time),
  ).toEqual([2, 1, 4, 3]);
});
it('filters hidden entries and prevents leaking media URLs', () => {
  const m = {
    id: 1,
    groupId: 'abc',
    charId: 'a',
    role: 'assistant',
    type: 'image',
    timestamp: 10,
    content: 'blobref:123',
  } as const;
  expect(groupPreview(m)).toBe(true);
  expect(groupPreview({ ...m, role: 'system' })).toBe(false);
  expect(preview(m)).toBe('[图片]');
  expect(inboxTime(+new Date(2025, 11, 31), new Date(2026, 0, 1))).toBe('昨天');
});
