import { expect, it } from 'vitest';
import { answerDecision, answerPrompt } from '../features/personal/calls/outgoing';
import type { CharacterProfile } from '../types';
it('only treats explicit decisions as answered or declined', () => {
  expect(answerDecision('{"decision":"DECLINE","text":"在开会，晚点打给你"}')).toEqual({
    accepted: false,
    text: '在开会，晚点打给你',
  });
  expect(answerDecision('{"decision":"ACCEPT","text":"喂，听得到吗"}')).toEqual({
    accepted: true,
    text: '喂，听得到吗',
  });
  for (const s of ['', 'timeout', 'DECLINE', '{"decision":"ACCEPT","text":""}'])
    expect(() => answerDecision(s)).toThrow();
});
it('distinguishes video and voice and ignores stale activity', () => {
  const c = { name: '测试', lifeStatus: { text: '坐地铁', occurredAt: 1000 } } as CharacterProfile;
  expect(answerPrompt(c, 'video', '我', [], 1500)[0].content).toContain('视频电话');
  expect(answerPrompt(c, 'voice', '我', [], 1500)[0].content).toContain('语音电话');
  expect(answerPrompt(c, 'voice', '我', [], 1500)[1].content).toContain('坐地铁');
  expect(answerPrompt(c, 'voice', '我', [], 90000000)[1].content).not.toContain('坐地铁');
});
