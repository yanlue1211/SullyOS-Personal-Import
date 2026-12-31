import { it, expect, vi } from 'vitest';
import { takeAside, publicBubbles, prepareAside, commitAside } from './aside';
const mock = vi.hoisted(() => ({
  saveMessage: vi.fn(),
  getGroups: vi.fn(),
  getRecentGroupMessagesWithCount: vi.fn(),
}));
vi.mock('../db', () => ({ DB: mock }));
vi.mock('./visits', () => ({
  noteView: vi.fn(),
  readLedger: () => ({ seen: {} }),
}));
vi.mock('../../features/moments/usage', () => ({ groupUsage: vi.fn() }));
it('仅取公开回答中唯一的群发言，不把控制块写进私聊', () => {
  const raw =
    '<think><群聊发言>["保密"]</群聊发言></think>私聊<群聊发言>["吃饭没"]</群聊发言>';
  expect(takeAside(raw)).toEqual({
    text: '<think></think>私聊',
    reply: ['吃饭没'],
  });
  expect(takeAside(raw + raw).reply).toBeUndefined();
  expect(takeAside('正常<群聊发言>["半句').text).toBe('正常');
  for (const value of [
    ['[[转账]]'],
    ['<script>'],
    ['a', 'b', 'c', 'd'],
    ['x'.repeat(81)],
    {},
  ])
    expect(publicBubbles(value)).toEqual([]);
});
it('同次活动仅本人发言，群被关掉或新增消息就放弃', async () => {
  const g = {
    id: 'g',
    members: ['a'],
    social: { enabled: true, moments: true,quiet:{off:true} },
  };
  mock.getGroups.mockResolvedValue([g]);
  mock.getRecentGroupMessagesWithCount.mockResolvedValue({ messages: [] });
  const t = await prepareAside({ id: 'a',timeAwarenessEnabled:false } as any, 'moments');
  expect(t?.g).toBe(g);
  await commitAside(t, ['嗨']);
  expect(mock.saveMessage).toHaveBeenCalledWith({
    charId: 'a',
    groupId: 'g',
    role: 'assistant',
    type: 'text',
    content: '嗨',
  });
  mock.getRecentGroupMessagesWithCount.mockResolvedValue({
    messages: [{ id: 2 }],
  });
  await commitAside(t, ['晚了']);
  mock.getGroups.mockResolvedValue([]);
  await commitAside(t, ['离开']);
  expect(mock.saveMessage).toHaveBeenCalledTimes(1);
});

it('跳过禁止读取的群，回复前重新核实休息和成员',async()=>{
  const g={id:'next',members:['a'],social:{enabled:true,moments:true,quiet:{off:true}}};
  mock.getRecentGroupMessagesWithCount.mockResolvedValue({messages:[]});
  const t=await prepareAside({id:'a',timeAwarenessEnabled:false} as any,'moments',
    [{...g,id:'first',privateContextCap:0},g] as any);
  expect(t?.g.id).toBe('next');
  mock.saveMessage.mockClear();
  for(const change of [{members:['a','b']},{privateContextCap:0},{social:{...g.social,quiet:{start:'00:00',end:'00:00'}}}]){
    mock.getGroups.mockResolvedValue([{...g,...change}]);
    await commitAside(t,['过期']);
  }
  expect(mock.saveMessage).not.toHaveBeenCalled();
});

it('allows standalone public visuals only for permitted speakers without nested commands', async () => {
  const {parseBubbles} = await import('./cloudProtocol');
  const lines = ['[[虚拟图片:小猫]]','[[虚拟视频：小猫打了个哈欠]]'];
  expect(publicBubbles(lines)).toEqual(lines);
  expect(parseBubbles(lines,['a'],true).map(x=>x.content)).toEqual(lines);
  const bad = ['[[虚拟图片: ]]','[[虚拟视频:[[PRIVATE:别发]]]]','[[虚拟语音:abc]]','[[虚拟图片:图]][[GRAB_PACKET]]','[[虚拟图片:<html>]]'];
  for(const value of bad) expect(publicBubbles([value])).toEqual([]);
  expect(parseBubbles([...bad.map(content=>({charId:'a',content})),{charId:'b',content:lines[0]}],['a'])).toEqual([]);
});
