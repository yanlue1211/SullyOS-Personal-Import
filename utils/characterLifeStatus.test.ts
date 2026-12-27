import { describe, expect, it } from 'vitest';
import { buildLifeStatusContext, newestLifeStatus, takeLifeStatus } from './characterLifeStatus';
import { computeStreamPreviewBubbles } from './streamPreview';
import { extractResponseStatus } from '../features/personal/responseStatus/protocol';

describe('character life status', () => {
  it('keeps silent output, response cards and private thought separate', () => {
    const tag = '<生活状态>{"text":"赶去录制"}</生活状态>';
    const statusCard = '<回应状态>{"kind":"unread","reason":"没有听见提示","footer":"睡眠中"}</回应状态>';
    expect(takeLifeStatus('[[SILENT]]\n' + tag)).toEqual({ body: '[[SILENT]]\n', text: '赶去录制' });
    expect(extractResponseStatus(takeLifeStatus(statusCard + tag).body)?.kind).toBe('unread');
    expect(takeLifeStatus('<心声>' + tag + '</心声>').text).toBe('');
    expect(computeStreamPreviewBubbles('醒啦\n<生活状态>\n{"text":"刚醒"}')).toEqual(['醒啦']);
  });

  it('orders delayed and duplicate results by event time and treats stale sleep as historical', () => {
    const state = { text: '录制中', occurredAt: 200, updatedAt: 200, source: 'scheduled' };
    const old = { text: '睡觉中', occurredAt: 100, updatedAt: 900, source: 'away' };
    expect(newestLifeStatus(state, old)).toEqual(state);
    expect(newestLifeStatus(old, state)).toEqual(state);
    expect(newestLifeStatus(state, { ...state, updatedAt: 900 })).toEqual(state);
    expect(buildLifeStatusContext(old, 100 + 13 * 3600_000)).not.toContain('睡觉中');
    expect(buildLifeStatusContext(old, 200)).toContain('被提醒吵醒');
  });
});
it('keeps a single emoji and a short label through persistence without exposing metadata',()=>{
 const {body,...data}=takeLifeStatus('你好<生活状态>{"emoji":"👩‍🎤🎵","label":"练声中呀","text":"在排练室练声"}</生活状态>');
 expect(body).toBe('你好');
 expect(newestLifeStatus(undefined,{...data,occurredAt:1,updatedAt:2,source:'chat'})).toMatchObject({emoji:'👩‍🎤',label:'练声中',text:'在排练室练声'});
});
