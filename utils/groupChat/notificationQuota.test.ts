import { expect, it } from 'vitest';
import type { Message } from '../../types';
import { mentionFor } from '../inboxHints';
import { fresh, remainingVisits } from './visits';

it('recognizes a later explicit address without matching email or longer names', () => {
  const hint = (content: string) => mentionFor({ role: 'assistant', type: 'text', groupId: 'g', content } as Message, '小一');
  expect(hint('@小二 ＠小一 早')).toBe('有人@我');
  expect(hint('早啊，@小一！')).toBe('有人@我');
  expect(hint('@全体成员 @小一')).toBe('有人@我');
  expect(hint('@全体成员')).toBe('@全体成员');
  expect(hint('abc@小一 @小一一')).toBe('');
});

it('keeps remaining pools independent after a limit change or member removal', () => {
  const ledger = fresh(Date.now());
  const s = { enabled: true, extra: { a: 2, b: 1, c: 1, d: 1 } };
  expect(remainingVisits(s, ledger, ['a','b','c','d'])).toBe(13);
  ledger.director = 4;
  ledger.random = 2;
  ledger.extra = { a: 2, b: 1 };
  expect(remainingVisits({ ...s, director: 1 }, ledger, ['a','b','c'])).toBe(2);
});
