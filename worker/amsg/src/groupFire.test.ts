import { afterEach, it, expect, vi } from 'vitest';
import { amsgHooks, amsgSerializeKey } from './index';
import { groupAside, finishAside, trackGroupPush } from './groupFire';
import { fresh } from '../../../utils/groupChat/visits';
import { groupRest } from '../../../utils/groupChat/quiet';
import {
  visitUuid,
  groupNS,
  GROUP_LINK,
  GROUP_JOB,
  extractGroup,
} from '../../../utils/groupChat/cloudProtocol';
const rev = '01234567-1234-4567-8abc-000000000001',
  ns = groupNS('g');
const now = Date.parse('2026-12-29T12:00:00Z');
function harness() {
  vi.useFakeTimers();
  vi.setSystemTime(now);
  const rows = new Map<string, Record<string, string>>();
  const links = [{ key: GROUP_LINK, value: JSON.stringify({ id: 'g', rev }) }];
  const members = ['a', 'b'].map((id) => ({
    name: id,
    id,
    alias: id,
    restUntil: 0,
    wake: 0,
    tz: 'UTC',
  }));
  const initial = {
    ...fresh(now),
    day: '2026-12-29',
    nextD: now - 5000,
    nextR: now - 5000,
  };
  const snap = {
    id: 'g',
    limits: { enabled: true, cloudAside: true, concern: true },
    name: '群',
    tz: 'UTC',
    members,
    rev,
    expires: now + 86400000,
    initial,
    director: 'director context',
    singles: { a: 'a context', b: 'b context' },
    covered: [],
    history: '用户：早',
    tip: '1',
    lastAt: now - 60000,
    lastBy: 'user',
    archived: 0,
  };
  const config = { active: rev, ['snapshot:' + rev]: JSON.stringify(snap) };
  rows.set(ns, config);
  const readState = async (n: string, { key }: { key?: string } = {}) =>
    Object.entries(rows.get(n) || {})
      .filter(([k]) => !key || key === k)
      .map(([key, value]) => ({ key, value }));
  const writeState = async (
    n: string,
    entries: { key: string; value: string | null }[],
  ) => {
    const data = rows.get(n) || {};
    for (const e of entries)
      if (e.value == null) delete data[e.key];
      else data[e.key] = e.value;
    rows.set(n, data);
    return { upserted: entries.length, skipped: 0, deleted: 0 };
  };
  const emitResult = vi.fn(async (_p: any) => ({
    messageId: 'ok',
    pushed: false,
  }));
  const scheduled = new Set<string>();
  const scheduleTask = vi.fn(async ({ uuid }: any) => {
    const created = !scheduled.has(uuid);
    scheduled.add(uuid);
    return { created };
  });
  const ctx: any = {
    task: {
      uuid: visitUuid(rev, 0, 0),
      nextSendAt: new Date(now).toISOString(),
      metadata: {
        groupId: 'g',
        rev,
        chain: 0,
        charId: 'group-g',
        amsgKind: GROUP_JOB,
        lane: 'director',
        allowed: ['a', 'b'],
      },
    },
    now: new Date(now),
    userId: 'u',
    readState,
    writeState,
    scheduleTask,
    emitResult,
    scratch: {},
  };
  return {
    ctx,
    snap,
    rows,
    config,
    scheduleTask,
    emitResult,
    links,
    writeState,
    readState,
  };
}
afterEach(() => vi.useRealTimers());
it('跨日作息和独立覆盖', () => {
  const s = {
    memberQuiet: {
      a: { start: '03:00', end: '11:00' },
      b: { start: '22:00', end: '07:30' },
    },
  };
  const at = Date.parse('2026-12-29T17:00:00Z');
  expect(groupRest(s, 'a', at, 'Asia/Shanghai')).toBe(false);
  expect(groupRest(s, 'b', at, 'Asia/Shanghai')).toBe(true);
  expect(groupRest(s, 'a', at + 7200000, 'Asia/Shanghai')).toBe(true);
  expect(groupRest(s, 'a', at + 36000000, 'Asia/Shanghai')).toBe(false);
  expect(groupRest(s, 'b', at, 'UTC')).toBe(false);
});
it('关页后导演接话，下一位看得到，重复触发不再生成', async () => {
  const { ctx, emitResult, scheduleTask } = harness();
  const plan: any = await amsgHooks.onBeforeFire(ctx);
  expect(plan.messages[0].content).toContain('director context');
  expect(scheduleTask.mock.calls[0][0].uuid).toMatch(/^[a-f0-9-]{36}$/);
  expect(amsgSerializeKey(ctx.task)).toBe('group-g#group-visits-v1');
  await amsgHooks.onLLMOutput({
    ...ctx,
    llmOutputText:
      '[{"charId":"a","content":"去哪"},{"charId":"c","content":"越权"},{"charId":"a","content":"[[SEND]]"}]',
  });
  expect(emitResult.mock.calls[0][0].event.bubbles).toEqual([
    { charId: 'a', content: '去哪' },
  ]);
  expect(await amsgHooks.onBeforeFire(ctx)).not.toHaveProperty('messages');
  ctx.task.metadata.lane = 'single';
  ctx.task.metadata.chain = 1;
  ctx.task.uuid = visitUuid(rev, 1, 0);
  ctx.scratch = {};
  const next: any = await amsgHooks.onBeforeFire(ctx);
  expect(next.messages.at(-1).content).toContain('去哪');
  expect(next.messages[0].content).not.toContain('director');
});
it('长时间休息改排下一次，更新设置后旧任务无效', async () => {
  const { ctx, snap, config, scheduleTask } = harness();
  config['snapshot:' + rev] = JSON.stringify({
    ...snap,
    limits: { enabled: true, quiet: { start: '11:00', end: '13:00' } },
  });
  ctx.task.nextSendAt = new Date(now - 45 * 60000).toISOString();
  expect(await amsgHooks.onBeforeFire(ctx)).toEqual({ skip: true });
  expect(scheduleTask).toHaveBeenCalledOnce();
  config.active = 'off';
  expect(await amsgHooks.onBeforeFire(ctx)).toEqual({ skip: true });
  expect(scheduleTask).toHaveBeenCalledOnce();
});
it('进入群聊或新消息到达时丢弃旧回答', async () => {
  const { ctx, config, emitResult } = harness();
  await amsgHooks.onBeforeFire(ctx);
  config.presence = String(now + 60000);
  await amsgHooks.onLLMOutput({
    ...ctx,
    llmOutputText: '[{"charId":"a","content":"你好"}]',
  });
  expect(emitResult).toHaveBeenCalledOnce();
  expect(emitResult.mock.calls[0][0].event.bubbles).toEqual([]);
});
it('过期快照保留一条等待链，不触发模型',async()=>{
 const {ctx,config,snap,scheduleTask}=harness();
 config['snapshot:'+rev]=JSON.stringify({...snap,expires:now-1});
 expect(await amsgHooks.onBeforeFire(ctx)).toEqual({skip:true});
 expect(scheduleTask).toHaveBeenCalledOnce();
});
it.each([true, false])(
  '顺手看群只接受本人公开短句，分离私信且不重复看群 %s',
  async (instant) => {
    const { ctx, links, readState, emitResult } = harness();
    const t = await groupAside(readState, links, 'a', instant, now, 'uid');
    expect(t?.prompt).toContain('用户：早');
    const reply = extractGroup('私聊<群聊发言>["来啦"]</群聊发言>');
    expect(reply.text).toBe('私聊');
    await finishAside(ctx, t!, reply.value);
    expect(emitResult.mock.calls[0][0].event.kind).toBe(
      instant ? 'instant' : 'proactive',
    );
    expect(
      await groupAside(readState, links, 'a', instant, now, 'uid2'),
    ).toBeUndefined();
    expect(
      (await groupAside(readState, links, 'b', instant, now, 'uid3'))?.prompt,
    ).toContain('来啦');
  },
);
it('未回优先占用随机池，单人请求不带别人私聊', async () => {
  const { ctx, links, readState, writeState, rows } = harness();
  await trackGroupPush(
    readState,
    writeState,
    links[0].value,
    'b',
    now - 3600001,
  );
  ctx.task.metadata.lane = 'single';
  const plan: any = await amsgHooks.onBeforeFire(ctx);
  expect(plan.messages[0].content).toBe('b context');
  expect(JSON.parse(rows.get(ns)!.ledger)).toMatchObject({
    random: 1,
    concern: true,
  });
});
it('云端按本人授权接收独立方言语音，修复属性引号且不放行嵌套指令',async()=>{
  const {ctx,snap,config,emitResult}=harness();
  config['snapshot:'+rev]=JSON.stringify({...snap,members:[{...snap.members[0],dialects:['重庆话']},snap.members[1]]});
  const plan:any=await amsgHooks.onBeforeFire(ctx);
  expect(plan.messages.at(-1).content).toContain("dialect='重庆话'");
  await amsgHooks.onLLMOutput({...ctx,llmOutputText:
    '[{"charId":"a","content":"<语音 dialect="重庆话">啷个嘛</语音>"},{"charId":"b","content":"<语音 dialect="重庆话">不允许</语音>"},{"charId":"a","content":"<语音 dialect="重庆话">[[PRIVATE: x]]</语音>"}]'});
  expect(emitResult.mock.calls[0][0].event.bubbles).toEqual([{charId:'a',content:"<语音 dialect='重庆话'>啷个嘛</语音>"}]);
});
