import { expect, it, vi } from 'vitest';
import { cachedPreview, changedConversation, readPreview, watchInbox } from './inboxCache';

it('reuses previews across mounts and refreshes only the changed conversation', async () => {
  const keys = ['a','group:b'];
  const read = vi.fn(async () => ({time: 1, body: '旧消息'}));
  const load = () => Promise.all(keys.map(key => readPreview(key,read)));
  const stop = watchInbox(keys, vi.fn());
  await Promise.all([load(),load()]);
  stop();
  await load();
  expect(read).toHaveBeenCalledTimes(2);
  changedConversation({charId:'a',groupId:'b'});
  expect(cachedPreview('group:b')?.body).toBe('旧消息');
  read.mockResolvedValue({time:2, body:'新消息'});
  await load();
  expect(read).toHaveBeenCalledTimes(3);
  expect(cachedPreview('a')?.body).toBe('旧消息');
  expect(cachedPreview('group:b')?.body).toBe('新消息');
  watchInbox([],vi.fn())();
  expect(cachedPreview('a')).toBeUndefined();
});

it('rechecks a preview when a message arrives during its first read', async () => {
  const pending = readPreview('x',vi.fn().mockResolvedValueOnce({time:1,body:'a'}).mockResolvedValue({time:2,body:'b'}));
  changedConversation({charId:'x'});
  await pending;
  expect(cachedPreview('x')?.body).toBe('b');
});
