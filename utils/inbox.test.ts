import { it, expect } from 'vitest';
import type { Message } from '../types';
import { inboxCursor, inboxOrder, groupPreview, preview, inboxTime } from './inbox';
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

const base: Message = { id: 55, role: 'assistant', charId: 'a', type: 'text', content: '文字', timestamp: 1 };
it.each(['图片','视频','语音'])('虚拟%s不显示描述', kind => {
  expect(preview({...base, content:'[[虚拟'+kind+'：'+ '很长'.repeat(200)+']]'})).toBe('['+kind+']');
});
it('真实媒体、清理后的媒体、外语语音只显示短标签', () => {
  for (const metadata of [{realMedia:{kind:'video'}},{mediaCleared:{kind:'video'}},{archivedVideoUnderstanding:{visual:'保密'}}])
    expect(preview({...base, metadata})).toBe('[视频]');
  expect(preview({...base, metadata:{realMedia:{kind:'image'}}})).toBe('[图片]');
  expect(preview({...base, content:'<语音 emotion="happy">Hi</语音><字幕>你好</字幕>'})).toBe('[语音]');
  for (const type of ['voice','audio'] as const) expect(preview({...base,type})).toBe('[语音]');
  expect(preview({...base, role:'user',content:'[重要] 下班啦'})).toBe('[重要] 下班啦');
});
it.each(['read','unread'])('状态 %s 回看最近可见用户消息，保留会话时间', kind => {
  const status = {type:'response_status',kind,reason:'内心话'};
  const card: Message = {...base, timestamp:7, type:'score_card', content:JSON.stringify(status)};
  const user: Message = {...base, role:'user', content:'[[虚拟视频:海边]]'};
  for (const group of [true,false]) {
    const cursor = inboxCursor(group);
    const rows = [card, {...base, metadata:{responseStatus:status}}, base, {...user, metadata:{source:'call'}}, user];
    const found = rows.map(m=>group?{...m,groupId:'g'}:m).find(cursor.accept);
    expect(preview(found)).toBe('[视频]');
    expect(cursor.time).toBe(7);
    expect(inboxCursor(group).accept(base)).toBe(true);
  }
  expect(preview([card, base].find(inboxCursor(false).accept))).toBe('暂无消息');
});

it('倒序只取一条，连续状态、隐藏记录和同一角色的群消息不越界', async () => {
  const { DB } = await import('./db');
  const charId = 'inbox-status-history';
  const row = {charId, role:'user' as const, type:'text' as const};
  await DB.saveMessage({...row,content:'更早的消息'});
  await DB.saveMessage({...row,content:'晚安'});
  await DB.saveMessage({...row,content:'不该显示', metadata:{source:'date'}});
  await DB.saveMessage({...row,content:'另一会话',groupId:'inbox-test-group'});
  for (const kind of ['read','unread']) {
    const status = {type:'response_status',kind,reason:'不会显示在列表'};
    await DB.saveMessage({...row,role:'assistant',type:'score_card',content:JSON.stringify(status),metadata:{responseStatus:status}});
  }
  const read = async () => preview((await DB.getRecentMessagesWithCount(charId,1,inboxCursor(false).accept)).messages[0]);
  expect(await read()).toBe('晚安');
  await DB.saveMessage({...row,role:'assistant',content:'<语音>早上好</语音>'});
  expect(await read()).toBe('[语音]');
});
