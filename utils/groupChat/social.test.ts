import { describe, it, expect, vi } from 'vitest';
import {
  groupApi,
  groupAlias,
  groupLabel,
  groupBudget,
  privateForGroup,
  recentForPrivate,
  mentions,
} from './social';
import { fresh, pickVisit, reserve } from './visits';
import {
  controlMonitor,
  readMonitor,
  groupCall,
  GROUP_KEY,
  scopedRows,
  MAX_ROWS,
} from '../../features/moments/usage';
const now = Date.now(),
  hour = 3600000;
const rows = (n: number, age: number, type = 'text') =>
  Array.from(
    { length: n },
    (_, id) =>
      ({ timestamp: now - age * hour, id, type, content: '短句' }) as any,
  );
describe('群聊社交范围', () => {
  it('七天原文退出、活动另计、话题盒不循环', () => {
    const list = [
      ...rows(5, 168),
      ...rows(30, 96),
      ...rows(55, 40),
      ...rows(50, 8),
      ...rows(150, 1),
      ...rows(9, 1, 'moments_card'),
      ...rows(7, 1, 'group_topic_card'),
    ];
    expect(privateForGroup(list, {} as any, 'a', false, now)).toHaveLength(75);
    expect(privateForGroup(list, {} as any, 'a', true, now)).toHaveLength(105);
    expect(
      privateForGroup(
        list,
        { social: { privateLimits: { a: 0 } } } as any,
        'a',
        false,
        now,
      ),
    ).toEqual([]);
    expect(recentForPrivate(list.slice(0, 90), 100, now)).toHaveLength(40);
    expect(groupBudget(['过长'.repeat(1000), '刚才'], 10)).toBe('刚才');
  });
  it('备注仅用于显示，网名用于点名', () => {
    const a = {
      id: 'a',
      description: '备注',
      socialName: '网名',
      name: '原名',
    } as any;
    expect(groupLabel(a)).toBe('备注');
    expect(groupAlias(a)).toBe('网名');
    expect(mentions('@网名 你在吗', [a])).toEqual([a]);
    expect(mentions('@网名二', [a])).toEqual([]);
  });
  it('失效预设不继承主凭据', () => {
    const primary = {
      model: '主',
      apiKey: 'secret',
      baseUrl: 'https://main.invalid',
    } as any;
    expect(groupApi(primary, [], { preset: 'deleted' }, 'auto').apiKey).toBe(
      '',
    );
    expect(
      groupApi(
        primary,
        [
          {
            id: 'q',
            name: '独立',
            config: { ...primary, model: '其他', apiKey: 'own' },
          },
        ],
        { preset: 'q' },
        'summary',
      ).apiKey,
    ).toBe('own');
  });
  it('个人额度单列，仅本人能用，不影响随机池或导演', () => {
    const v = fresh(now);
    v.nextR = now;
    v.nextD = now;
    const s = { enabled: true, extra: { a: 2 }, random: 1, director: 0 };
    expect(pickVisit(s, v, ['a', 'b'], now, [], () => 0)).toEqual({
      kind: 'extra',
      id: 'a',
    });
    reserve(v, { kind: 'extra', id: 'a' }, now);
    expect(v.random).toBe(0);
    expect(pickVisit(s, v, ['a', 'b'], now + 2 * hour)).toEqual({
      kind: 'random',
      id: 'b',
    });
    reserve(v, { kind: 'random', id: 'b' }, now + 2 * hour);
    expect(pickVisit(s, v, ['b'], now + 6 * hour)).toBeUndefined();
    reserve(v, { kind: 'extra', id: 'a' }, now + 6 * hour);
    expect(pickVisit(s, v, ['a', 'b'], now + 10 * hour)).toBeUndefined();
    expect(v.extra.a).toBe(2);
    expect(v.director).toBe(0);
  });
  it('完全关闭、无清醒角色、超额均不启动', () => {
    const v = fresh(now);
    v.nextD = now;
    v.nextR = now;
    expect(pickVisit({}, v, ['a'], now)).toBeUndefined();
    expect(pickVisit({ enabled: true }, v, [], now)).toBeUndefined();
    expect(
      pickVisit({ enabled: true, director: 0, random: 0 }, v, ['a'], now),
    ).toBeUndefined();
  });
  it('本地今天与滚动 24 小时不同', () => {
    const t = new Date(2026, 11, 29, 1);
    const r = [{ at: +t - hour * 4 }, { at: +t - 100 }] as any;
    expect(scopedRows(r, 'day', t)).toHaveLength(1);
    expect(scopedRows(r, 'rolling', t)).toHaveLength(2);
  });
  it('截掉旧记录、拒绝清空后迟到的回复并移除提示词标题', () => {
    localStorage.removeItem(GROUP_KEY);
    const e = {
      appId: 'groupchat',
      model: 'qa',
      baseUrl: 'https://api.invalid/?key=PRIVATE',
      promptBreakdown: [{ label: 'PRIVATE', chars: 6 }],
      ok: true,
    };
    for (let i = 0; i <= MAX_ROWS; i++)
      groupCall({ ...e, id: String(i), timestamp: now - 600 + i } as any, true);
    expect(readMonitor(GROUP_KEY)?.entries).toHaveLength(MAX_ROWS);
    expect(localStorage.getItem(GROUP_KEY)).not.toContain('PRIVATE');
    controlMonitor('clear', GROUP_KEY);
    groupCall(
      { ...e, id: 'late', timestamp: Date.now(), durationMs: 5000 } as any,
      false,
    );
    expect(readMonitor(GROUP_KEY)?.entries).toEqual([]);
  });
});
import { unansweredPush } from './visits';
it('主动未回只识别近一天一小时以上仍未回复的主动投递', () => {
  const row: any = {
    role: 'assistant',
    type: 'text',
    timestamp: now - 2 * hour,
    metadata: { source: 'active_msg_2', activeMsg2: { messageType: 'fire' } },
  };
  expect(unansweredPush(row, now, 0)).toBe(true);
  expect(unansweredPush(row, now, now - hour)).toBe(false);
  expect(unansweredPush(row, now + 24 * hour, 0)).toBe(false);
  row.metadata.activeMsg2.messageType = 'instant';
  expect(unansweredPush(row, now, 0)).toBe(false);
});
