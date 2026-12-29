import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DB } from './db';
import { ActiveMsgClient } from './activeMsgClient';
import { ActiveMsgStore } from './activeMsgStore';
import {
  isAwayCloudRoute, runLocalAwayMessages, syncCloudAwayTask, rearmCloudAwayAfterSceneExit, cancelCloudAwayTasks,
  pauseCloudAwaySyncForSettings, resumeCloudAwaySyncForSettings, waitForCloudAwaySync,
  isLatestCloudAwaySettings, enqueueCloudAwaySettingsUpdate,
} from './awayMessage';
import type { CharacterProfile } from '../types';
import { setAmsgActiveDate, setAmsgActiveCall } from './amsgInteractionGuard';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

vi.mock('./activeMsgClient', () => ({ ActiveMsgClient: {
  probeWorkerVersion: vi.fn(async () => ({ state: 'current' })),
  listRemoteTasksForChar: vi.fn(async () => []),
  scheduleCharacterTask: vi.fn(async (input: { task: { firstSendTime: string } }) => ({
    uuid: 'new-away-uuid', clientTaskId: 'away-new-away-uuid', firstSendAt: input.task.firstSendTime,
  })),
  updatePendingTasksRemote: vi.fn(async () => ({ updated: 1, failed: [] })),
  cancelTask: vi.fn(async () => {}),
} }));
vi.mock('./activeMsgStore', () => ({ ActiveMsgStore: {
  getGlobalConfig: vi.fn(async () => ({ workerUrl: 'https://worker.example', userId: 'test-user' })),
} }));
vi.mock('./amsg2ToolBridge', () => ({ isAmsg2GlobalReady: vi.fn(async () => true) }));
vi.mock('../context/MusicContext', () => ({ loadMusicPlaybackSnapshot: () => null }));

const HOUR = 3600_000;
const NOW = Date.parse('2026-11-08T08:40:00Z');
let serial = 0;
const makeChar = () => ({
  id: 'away-cloud-seed-' + serial++, name: '朋友',
  activeMsg2Config: { enabled: true, tasks: [] },
  awayMessage: { enabled: true, delayMinutes: 240 },
}) as unknown as CharacterProfile;

const createDeps = (char: CharacterProfile) => ({
  char, lastCharAt: NOW - 12 * HOUR,
  userProfile: { name: '用户' } as any,
  groups: [], realtimeConfig: {} as any, apiConfig: {} as any,
  updateCharacter: vi.fn(),
});

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(Date, 'now').mockReturnValue(NOW);
  vi.mocked(ActiveMsgStore.getGlobalConfig).mockResolvedValue({ workerUrl: 'https://worker.example', userId: 'test-user' } as any);
  vi.mocked(ActiveMsgClient.probeWorkerVersion).mockResolvedValue({ state: 'current' } as any);
  vi.mocked(ActiveMsgClient.listRemoteTasksForChar).mockResolvedValue([]);
});
afterEach(() => vi.restoreAllMocks());

describe('cloud away first-task creation and passive repair', () => {
  it('resume during Worker generation leaves the due row and its successor intact',async()=>{
    const deps=createDeps(makeChar());
    vi.mocked(ActiveMsgClient.listRemoteTasksForChar).mockResolvedValue([-1,240].map(minutes=>({
      lastError:null,uuid:String(minutes),clientTaskId:'away-'+minutes,status:'pending',nextSendAt:new Date(NOW+minutes*60000).toISOString(),
    })));
    await syncCloudAwayTask(deps,{seedOnly:true});
    await syncCloudAwayTask(deps);
    expect(ActiveMsgClient.cancelTask).not.toHaveBeenCalled();
    expect(ActiveMsgClient.scheduleCharacterTask).not.toHaveBeenCalled();
    expect(ActiveMsgClient.updatePendingTasksRemote).not.toHaveBeenCalled();
  });

  it('two tabs derive the same seed across reload, separate owners and new activity stay independent',async()=>{
    const {awaySeedUuid}=await import('./awayRound');
    const seed=await awaySeedUuid('a','role',NOW,90);
    expect(await awaySeedUuid('a','role',NOW,90)).toBe(seed);
    expect(await awaySeedUuid('b','role',NOW,90)).not.toBe(seed);
    expect(await awaySeedUuid('a','role',NOW+1,90)).not.toBe(seed);
  });

  it('离开后云端模式独立于预约开关：没有 2.0 config 也建立空闲任务，且不偷偷打开预约', async () => {
    const char = makeChar();
    delete (char as any).activeMsg2Config;
    expect(await isAwayCloudRoute(char)).toBe(true);
    const deps = createDeps(char);
    expect(await syncCloudAwayTask(deps, { seedOnly: true })).toBe(true);
    expect(ActiveMsgClient.scheduleCharacterTask).toHaveBeenCalledWith(expect.objectContaining({
      config: expect.objectContaining({ enabled: false }),
      task: expect.objectContaining({ away: { delayMinutes: 240 } }),
    }));
    const updater = deps.updateCharacter.mock.calls[0][1];
    const update = updater({ id: char.id } as any);
    expect(update.activeMsg2Config.enabled).toBe(false);
    expect(update.activeMsg2Config.tasks[0].away).toBe(true);
  });
  it('saving or opening without a pending loop seeds only a future opportunity, never an immediate paid catch-up', async () => {
    const deps = createDeps(makeChar());
    const result = await syncCloudAwayTask(deps, { seedOnly: true });
    expect(result).toBe(true);
    expect(ActiveMsgClient.scheduleCharacterTask).toHaveBeenCalledOnce();
    const task = vi.mocked(ActiveMsgClient.scheduleCharacterTask).mock.calls[0][0].task;
    expect(Date.parse(task.firstSendTime)).toBe(NOW + 4 * HOUR);
    expect(task.mode).toBe('auto');
    expect(task.away).toEqual({ delayMinutes: 240 });
  });

  it.each([false, true])('夜间补链或重新同步都排在08:00，不从07:58再等90分钟（seedOnly=%s）', async seedOnly => {
    const now = Date.parse('2026-11-11T07:58:34Z');
    vi.mocked(Date.now).mockReturnValue(now);
    vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockReturnValue({ timeZone: 'UTC' } as any);
    const char = makeChar();
    char.awayMessage = { enabled: true, delayMinutes: 90,
      quietHours: { enabled: true, startTime: '01:00', endTime: '08:00' } };
    const deps = { ...createDeps(char), lastCharAt: Date.parse('2026-11-11T00:38:50Z') };
    expect(await syncCloudAwayTask(deps, { seedOnly })).toBe(true);
    const task = vi.mocked(ActiveMsgClient.scheduleCharacterTask).mock.calls[0][0].task;
    expect(task.firstSendTime).toBe('2026-11-11T08:00:00.000Z');
  });

  it('夜间已有错误的09:28排程也改回08:00，保留原任务不另建链', async () => {
    vi.mocked(Date.now).mockReturnValue(Date.parse('2026-11-11T07:58:34Z'));
    vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockReturnValue({ timeZone: 'UTC' } as any);
    const char = makeChar();
    char.awayMessage = { enabled: true, delayMinutes: 90,
      quietHours: { enabled: true, startTime: '01:00', endTime: '08:00' } };
    vi.mocked(ActiveMsgClient.listRemoteTasksForChar).mockResolvedValue([{
      uuid: 'old-away-uuid', clientTaskId: 'away-old-away-uuid', status: 'pending',
      nextSendAt: '2026-11-11T09:28:34.000Z',
    }] as any);
    await syncCloudAwayTask({ ...createDeps(char), lastCharAt: Date.parse('2026-11-11T00:38:50Z') }, { seedOnly: true });
    expect(ActiveMsgClient.scheduleCharacterTask).not.toHaveBeenCalled();
    expect(ActiveMsgClient.updatePendingTasksRemote).toHaveBeenCalledWith(['old-away-uuid'], { nextSendAt: '2026-11-11T08:00:00.000Z' });
  });

  it('夜里刚有角色回复、完整间隔在08:00之后时，不提前联系', async () => {
    vi.mocked(Date.now).mockReturnValue(Date.parse('2026-11-11T07:58:34Z'));
    vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockReturnValue({ timeZone: 'UTC' } as any);
    const char = makeChar();
    char.awayMessage = { enabled: true, delayMinutes: 90,
      quietHours: { enabled: true, startTime: '01:00', endTime: '08:00' } };
    await syncCloudAwayTask({ ...createDeps(char), lastCharAt: Date.parse('2026-11-11T07:50:00Z') });
    expect(vi.mocked(ActiveMsgClient.scheduleCharacterTask).mock.calls[0][0].task.firstSendTime)
      .toBe('2026-11-11T09:20:00.000Z');
  });

  it('keeps an existing live future task without postponing it on app open', async () => {
    const deps = createDeps(makeChar());
    vi.mocked(ActiveMsgClient.listRemoteTasksForChar).mockResolvedValue([{
      uuid: 'old-away-uuid', clientTaskId: 'away-old-away-uuid', status: 'pending',
      nextSendAt: new Date(NOW + HOUR).toISOString(),
    }] as any);
    const result = await syncCloudAwayTask(deps, { seedOnly: true });
    expect(result).toBe(true);
    expect(ActiveMsgClient.scheduleCharacterTask).not.toHaveBeenCalled();
    expect(ActiveMsgClient.updatePendingTasksRemote).not.toHaveBeenCalled();
  });

  it('foreground one-shot check builds a missing cloud loop from last Char reply', async () => {
    const char = makeChar();
    vi.spyOn(DB, 'getRecentMessagesByCharId').mockResolvedValue([{
      id: 1, charId: char.id, role: 'assistant', type: 'text', content: '早安', timestamp: NOW - 5 * HOUR,
    }] as any);
    const updateCharacter = vi.fn();
    const deps = {
      getCharacters: () => [char], updateCharacter,
      getApiConfig: () => ({} as any), getUserProfile: () => ({ name: '用户' } as any),
      getGroups: () => [], getRealtimeConfig: () => ({} as any), isBusyWith: () => false,
    };
    await runLocalAwayMessages(deps);
    expect(ActiveMsgClient.scheduleCharacterTask).toHaveBeenCalledOnce();
    const first = vi.mocked(ActiveMsgClient.scheduleCharacterTask).mock.calls[0][0].task;
    expect(Date.parse(first.firstSendTime)).toBe(NOW + 4 * HOUR);
    await runLocalAwayMessages(deps);
    expect(ActiveMsgClient.listRemoteTasksForChar).toHaveBeenCalledOnce();
    expect(ActiveMsgClient.scheduleCharacterTask).toHaveBeenCalledOnce();
  });

  it('later foreground resumes recheck and repair a cloud chain missing after initial success', async () => {
    const char = makeChar();
    vi.spyOn(DB, 'getRecentMessagesByCharId').mockResolvedValue([{
      id: 1, charId: char.id, role: 'assistant', type: 'text', content: '在吗', timestamp: NOW - 5 * HOUR,
    }] as any);
    const deps = {
      getCharacters: () => [char], updateCharacter: vi.fn(),
      getApiConfig: () => ({} as any), getUserProfile: () => ({ name: '用户' } as any),
      getGroups: () => [], getRealtimeConfig: () => ({} as any), isBusyWith: () => false,
    };
    await runLocalAwayMessages(deps);
    await runLocalAwayMessages(deps);
    expect(ActiveMsgClient.listRemoteTasksForChar).toHaveBeenCalledOnce();
    expect(ActiveMsgClient.scheduleCharacterTask).toHaveBeenCalledOnce();

    // 同一 PWA 页面未重启，超过短暂冷却后再切回前台仍可修复失联任务。
    // 模拟 Worker 丢了第一条任务；补建的是未来节拍，不追补过去的旧机会。
    vi.mocked(Date.now).mockReturnValue(NOW + 16 * 60_000);
    await runLocalAwayMessages(deps);
    expect(ActiveMsgClient.listRemoteTasksForChar).toHaveBeenCalledTimes(2);
    expect(ActiveMsgClient.scheduleCharacterTask).toHaveBeenCalledTimes(2);
    const repaired = vi.mocked(ActiveMsgClient.scheduleCharacterTask).mock.calls[1][0].task;
    expect(Date.parse(repaired.firstSendTime)).toBe(NOW + 16 * 60_000 + 4 * HOUR);
  });

  it('later foreground inspection keeps the existing future Worker task, without rearming or paying for AI', async () => {
    const char = makeChar();
    vi.spyOn(DB, 'getRecentMessagesByCharId').mockResolvedValue([{
      id: 1, charId: char.id, role: 'assistant', type: 'text', content: '晚安', timestamp: NOW - 5 * HOUR,
    }] as any);
    vi.mocked(ActiveMsgClient.listRemoteTasksForChar)
      .mockResolvedValueOnce([] as any)
      .mockResolvedValueOnce([{
        uuid: 'existing-away', clientTaskId: 'away-existing-away', status: 'pending',
        nextSendAt: new Date(NOW + HOUR).toISOString(),
      }] as any);
    const deps = {
      getCharacters: () => [char], updateCharacter: vi.fn(),
      getApiConfig: () => ({} as any), getUserProfile: () => ({ name: '用户' } as any),
      getGroups: () => [], getRealtimeConfig: () => ({} as any), isBusyWith: () => false,
    };
    await runLocalAwayMessages(deps);
    vi.mocked(Date.now).mockReturnValue(NOW + 16 * 60_000);
    await runLocalAwayMessages(deps);
    expect(ActiveMsgClient.listRemoteTasksForChar).toHaveBeenCalledTimes(2);
    expect(ActiveMsgClient.scheduleCharacterTask).toHaveBeenCalledOnce();
    expect(ActiveMsgClient.updatePendingTasksRemote).not.toHaveBeenCalled();
  });

  it('concurrent first-task bootstrap holds the lock before async Worker probes', async () => {
    const deps = createDeps(makeChar());
    const first = syncCloudAwayTask(deps, { seedOnly: true });
    const second = syncCloudAwayTask(deps, { seedOnly: true });
    expect(await Promise.all([first, second])).toEqual([true, false]);
    expect(ActiveMsgClient.listRemoteTasksForChar).toHaveBeenCalledOnce();
    expect(ActiveMsgClient.scheduleCharacterTask).toHaveBeenCalledOnce();
  });

  it('Char 12:00 回复、用户 13:00 单独留言时下一次仍是 14:00', async () => {
    const char = makeChar();
    char.awayMessage!.delayMinutes = 120;
    const deps = { ...createDeps(char), lastCharAt: NOW - 40 * 60_000 };
    vi.mocked(ActiveMsgClient.listRemoteTasksForChar).mockResolvedValue([{
      uuid: 'away-keep', clientTaskId: 'away-away-keep', status: 'pending',
      nextSendAt: new Date(NOW + 80 * 60_000).toISOString(),
    }] as any);
    await syncCloudAwayTask(deps);
    expect(ActiveMsgClient.updatePendingTasksRemote).not.toHaveBeenCalled();
    expect(ActiveMsgClient.scheduleCharacterTask).not.toHaveBeenCalled();
  });

  it('rapid Char reply anchors coalesce to latest activity instead of losing the rearm', async () => {
    const deps = createDeps(makeChar());
    // 第一次只会创建一条，随后最新的用户消息会重新读取那条并推迟。
    vi.mocked(ActiveMsgClient.listRemoteTasksForChar)
      .mockResolvedValueOnce([] as any)
      .mockResolvedValueOnce([{
        uuid: 'new-away-uuid', clientTaskId: 'away-new-away-uuid', status: 'pending',
        nextSendAt: new Date(NOW + 60_000).toISOString(),
      }] as any);
    const first = syncCloudAwayTask({ ...deps, lastCharAt: NOW - 5 * HOUR });
    const latest = syncCloudAwayTask({ ...deps, lastCharAt: NOW });
    expect(await latest).toBe(false); // 在前一轮网络读写中，先登记最新发言。
    expect(await first).toBe(true);
    await vi.waitFor(() => expect(ActiveMsgClient.updatePendingTasksRemote).toHaveBeenCalledOnce());
    expect(ActiveMsgClient.scheduleCharacterTask).toHaveBeenCalledOnce();
    expect(ActiveMsgClient.listRemoteTasksForChar).toHaveBeenCalledTimes(2);
    expect(ActiveMsgClient.updatePendingTasksRemote).toHaveBeenCalledWith(
      ['new-away-uuid'], { nextSendAt: new Date(NOW + 4 * HOUR).toISOString() },
    );
  });

  it('closing while remote scheduling is in flight waits and cancels the actual new UUID', async () => {
    const char = makeChar();
    const deps = createDeps(char);
    let finishSchedule!: (result: any) => void;
    vi.mocked(ActiveMsgClient.scheduleCharacterTask).mockImplementationOnce(
      () => new Promise(resolve => { finishSchedule = resolve; }),
    );
    vi.mocked(ActiveMsgClient.listRemoteTasksForChar)
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{
        uuid: 'late-away', clientTaskId: 'away-late-away', status: 'pending',
        nextSendAt: new Date(NOW + 4 * HOUR).toISOString(),
      }] as any);
    const start = syncCloudAwayTask(deps);
    await vi.waitFor(() => expect(ActiveMsgClient.scheduleCharacterTask).toHaveBeenCalledOnce());
    const epoch = pauseCloudAwaySyncForSettings(char.id);
    const cancelling = cancelCloudAwayTasks(char, deps.updateCharacter);
    await Promise.resolve();
    // 取消任务不能只看建链前的空清单；须等刚才的排程请求完成。
    expect(ActiveMsgClient.listRemoteTasksForChar).toHaveBeenCalledOnce();
    finishSchedule({ uuid: 'late-away', clientTaskId: 'away-late-away', firstSendAt: new Date(NOW + 4 * HOUR).toISOString() });
    expect(await start).toBe(false);
    await cancelling;
    expect(ActiveMsgClient.cancelTask).toHaveBeenCalledOnce();
    expect(ActiveMsgClient.cancelTask).toHaveBeenCalledWith('late-away');
    // 已经关掉的角色不能被旧的成功回执写回一条本地幽灵任务。
    expect(deps.updateCharacter).toHaveBeenCalledOnce();
    const filtered = deps.updateCharacter.mock.calls[0][1];
    expect(filtered({ activeMsg2Config: { enabled: false, tasks: [] } } as any)
      .activeMsg2Config.tasks).toEqual([]);
    resumeCloudAwaySyncForSettings(char.id, epoch);
  });

  it('old pending user rearm is discarded after settings change, never creates another old-interval chain', async () => {
    const char = makeChar();
    const deps = createDeps(char);
    let finishSchedule!: (result: any) => void;
    vi.mocked(ActiveMsgClient.scheduleCharacterTask).mockImplementationOnce(
      () => new Promise(resolve => { finishSchedule = resolve; }),
    );
    const start = syncCloudAwayTask({ ...deps, lastCharAt: NOW - 5 * HOUR });
    await vi.waitFor(() => expect(ActiveMsgClient.scheduleCharacterTask).toHaveBeenCalledOnce());
    await syncCloudAwayTask({ ...deps, lastCharAt: NOW });
    const epoch = pauseCloudAwaySyncForSettings(char.id);
    finishSchedule({ uuid: 'old-away', clientTaskId: 'away-old-away', firstSendAt: new Date(NOW + 4 * HOUR).toISOString() });
    expect(await start).toBe(false);
    await waitForCloudAwaySync(char.id);
    await Promise.resolve();
    expect(ActiveMsgClient.listRemoteTasksForChar).toHaveBeenCalledOnce();
    expect(ActiveMsgClient.scheduleCharacterTask).toHaveBeenCalledOnce();
    resumeCloudAwaySyncForSettings(char.id, epoch);
  });

  it('rapid settings changes remain serialized and only the latest can resume cloud activity', async () => {
    const char = makeChar();
    const order: string[] = [];
    let finishFirst!: () => void;
    const firstEpoch = pauseCloudAwaySyncForSettings(char.id);
    const first = enqueueCloudAwaySettingsUpdate(char.id, async () => {
      order.push('first-start');
      await new Promise<void>(resolve => { finishFirst = resolve; });
      order.push('first-end');
    });
    await vi.waitFor(() => expect(order).toEqual(['first-start']));
    const secondEpoch = pauseCloudAwaySyncForSettings(char.id);
    const second = enqueueCloudAwaySettingsUpdate(char.id, async () => {
      order.push('second-start');
      expect(isLatestCloudAwaySettings(char.id, firstEpoch)).toBe(false);
      expect(isLatestCloudAwaySettings(char.id, secondEpoch)).toBe(true);
    });
    resumeCloudAwaySyncForSettings(char.id, firstEpoch);
    expect(await syncCloudAwayTask(createDeps(char))).toBe(false);
    finishFirst();
    await Promise.all([first, second]);
    expect(order).toEqual(['first-start', 'first-end', 'second-start']);
    resumeCloudAwaySyncForSettings(char.id, secondEpoch);
    expect(await syncCloudAwayTask(createDeps(char), { seedOnly: true })).toBe(true);
    expect(ActiveMsgClient.scheduleCharacterTask).toHaveBeenCalledOnce();
  });

  it('can retry cancellation of a remote away chain even when local away toggle is already off', async () => {
    const char = makeChar();
    char.awayMessage!.enabled = false;
    vi.mocked(ActiveMsgClient.listRemoteTasksForChar).mockResolvedValue([{
      uuid: 'orphan-away', clientTaskId: 'away-orphan-away', status: 'pending',
      nextSendAt: new Date(NOW + HOUR).toISOString(),
    }, {
      uuid: 'keep-appointment', clientTaskId: 'user-appointment', status: 'pending',
      nextSendAt: new Date(NOW + HOUR).toISOString(),
    }] as any);
    const updated = vi.fn();
    await cancelCloudAwayTasks(char, updated);
    expect(ActiveMsgClient.cancelTask).toHaveBeenCalledOnce();
    expect(ActiveMsgClient.cancelTask).toHaveBeenCalledWith('orphan-away');
  });

  it('does not create paid activity for a character with no prior real user message', async () => {
    const char = makeChar();
    vi.spyOn(DB, 'getRecentMessagesByCharId').mockResolvedValue([] as any);
    await runLocalAwayMessages({
      getCharacters: () => [char], updateCharacter: vi.fn(),
      getApiConfig: () => ({} as any), getUserProfile: () => ({ name: '用户' } as any),
      getGroups: () => [], getRealtimeConfig: () => ({} as any), isBusyWith: () => false,
    });
    expect(ActiveMsgClient.scheduleCharacterTask).not.toHaveBeenCalled();
  });
});


// apps/Chat.tsx has heavy browser dependencies, so guard this save-button wiring
// directly. The cloud scheduling behavior itself is exercised above with mocked D1/Worker.
describe('away settings save wiring', () => {
  it('uses the last real Char reply, not the last user message, when seeding the cloud loop', () => {
    const source = readFileSync(fileURLToPath(new URL('../apps/Chat.tsx', import.meta.url)), 'utf8');
    const start = source.indexOf('<AwayMessageSettingsModal');
    const end = source.indexOf('{/* 思考链设置 Modal', start);
    expect(start).toBeGreaterThanOrEqual(0);
    expect(end).toBeGreaterThan(start);
    const settings = source.slice(start, end);
    expect(settings).toContain('const lastCharAt = getLastRealCharMessageAt(recent)');
    expect(settings).toContain('if (lastCharAt == null) return');
    expect(settings).toMatch(/syncCloudAwayTask\(\{\s*char: updatedChar, lastCharAt,/);
    expect(settings).not.toMatch(/lastUserAt|getLastRealUserMessageAt/);
  });
});


describe('reply-complete cloud away rearm wiring', () => {
  const readSource = (path: string) => readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8');

  it('does not rearm using stale pre-reply messages at request start', () => {
    const hook = readSource('../hooks/useChatAI.ts');
    expect(hook).not.toContain('void syncCloudAwayTask(');
    expect(hook).toContain('announceChatGen(CHAT_GEN_EVENTS.replyArrived');
  });

  it('rearms only for successfully persisted local replies or complete instant-chat replies', () => {
    const os = readSource('../context/OSContext.tsx');
    expect(os).toContain('rearmAwayAfterReply(charId);');
    expect(os).toMatch(/if \(instantReplyFinished\) rearmAwayAfterReply\(charId\)/);
    expect(os).toContain('const lastCharAt = getLastRealCharMessageAt(recent)');
    expect(os).toMatch(/char, lastCharAt, userProfile: profile/);
    expect(os).toContain('if (!char?.awayMessage?.enabled || !profile) return');
    expect(os).not.toMatch(/const handler = \(e: Event\) => \{[\s\S]{0,550}rearmAwayAfterReply\(charId\);\s*\n\s*if \(!instantReplyFinished\)/);
  });

  it('does not rearm from automatic schedules or each streamed reply bubble', () => {
    const runtime = readSource('../utils/activeMsgRuntime.ts');
    expect(runtime).toContain('instantReplyFinished: isInstantReply && isFinalInstantSegment && looksLikeAssistantText');
    expect(runtime).toContain('if (isFinalInstantSegment && clearInstantChatPending(message.charId))');
    expect(runtime).toMatch(/const isInstantReply = message.source === 'instant'/);
  });
});

describe('author meet/call presence with personal B-mode cloud rearm', () => {
  const makeLocalStore = () => {
    const db = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => db.get(key) ?? null,
      setItem: (key: string, value: string) => { db.set(key, value); },
      removeItem: (key: string) => { db.delete(key); },
    });
  };
  afterEach(() => vi.unstubAllGlobals());

  it('date exit changes only idle due time, not the user-only or self-scheduled tasks', async () => {
    makeLocalStore();
    const char = makeChar();
    const endAt = NOW - 10 * 60_000;
    setAmsgActiveDate(char.id, true, 'date-1');
    setAmsgActiveDate(char.id, false, undefined, endAt);
    vi.spyOn(DB, 'getRecentMessagesByCharId').mockResolvedValue([
      {role:'assistant', timestamp: NOW - 8 * HOUR},
      {role:'user',timestamp: NOW - 12 * 60_000, metadata:{ source: 'date' }},
    ] as any);
    vi.mocked(ActiveMsgClient.listRemoteTasksForChar).mockResolvedValue([
      {uuid:'appointment-keep', clientTaskId:'user-appointment', status:'pending',
        nextSendAt:new Date(NOW + HOUR).toISOString()},
      {uuid:'away-keep', clientTaskId:'away-keep', status:'pending',
        nextSendAt:new Date(NOW + HOUR).toISOString()},
    ] as any);
    const { lastCharAt: _unused, ...deps } = createDeps(char);
    expect(await rearmCloudAwayAfterSceneExit(deps)).toBe(true);
    const expectedDue = new Date(endAt + 4 * HOUR).toISOString();
    expect(ActiveMsgClient.updatePendingTasksRemote).toHaveBeenCalledWith(['away-keep'],
      {nextSendAt:expectedDue});
    expect(ActiveMsgClient.cancelTask).not.toHaveBeenCalled();
    expect(ActiveMsgClient.scheduleCharacterTask).not.toHaveBeenCalled();
  });

  it('explicit hangup defers idle chain even if call-end system record failed to save', async () => {
    makeLocalStore();
    const char = makeChar();
    const endAt = NOW - 25 * 60_000;
    setAmsgActiveCall(char.id, true);
    setAmsgActiveCall(char.id, false, endAt);
    vi.spyOn(DB, 'getRecentMessagesByCharId').mockResolvedValue([
      { role: 'assistant', timestamp: NOW - 6 * HOUR },
      { role: 'user', timestamp: NOW - HOUR, metadata: { source: 'call' } },
    ] as any);
    const { lastCharAt: _unused, ...deps } = createDeps(char);
    expect(await rearmCloudAwayAfterSceneExit(deps)).toBe(true);
    const task=vi.mocked(ActiveMsgClient.scheduleCharacterTask).mock.calls[0][0].task;
    expect(task.firstSendTime).toBe(new Date(endAt + 4 * HOUR).toISOString());
    expect(task.away).toEqual({delayMinutes: 240});
  });

  it('no existing genuine Char reply means no new paid/remote idle task', async () => {
    makeLocalStore();
    const char = makeChar();
    setAmsgActiveDate(char.id, false, undefined, NOW - 20 * 60_000);
    vi.spyOn(DB, 'getRecentMessagesByCharId').mockResolvedValue([
      {role:'user',timestamp:NOW - 30 * 60_000,metadata:{source:'date'}},
    ] as any);
    const {lastCharAt:_unused,...deps} = createDeps(char);
    expect(await rearmCloudAwayAfterSceneExit(deps)).toBe(false);
    expect(ActiveMsgClient.listRemoteTasksForChar).not.toHaveBeenCalled();
    expect(ActiveMsgClient.scheduleCharacterTask).not.toHaveBeenCalled();
  });
});

it("晚睡后首个云端机会晚于解禁时间，避免把 08:00 当成闹钟",async()=>{
 const now=Date.parse('2026-11-11T04:01:00Z')
 vi.mocked(Date.now).mockReturnValue(now);
 vi.spyOn(Intl.DateTimeFormat.prototype,'resolvedOptions').mockReturnValue({timeZone:"UTC"} as any);
 const char=makeChar()
 Object.assign(char,{name:"丁程鑫",customTimezoneEnabled:true,customTimezone:"UTC",awayMessage:{enabled:true,delayMinutes:90,quietHours:{enabled:true,startTime:"01:00",endTime:"08:00"}}})
 await syncCloudAwayTask({...createDeps(char),lastCharAt:now-60000})
 const [call]=vi.mocked(ActiveMsgClient.scheduleCharacterTask).mock.calls[0]
 expect(Date.parse(call.task.firstSendTime)).toBeGreaterThanOrEqual(Date.parse("2026-11-11T11:45:00Z"))
 expect(char.awayMessage?.quietHours?.endTime).toBe("08:00")
})

it('22:10回前台不把22:48的任务替换为跨午夜的推测睡眠',async()=>{
  const ts=(t:string)=>Date.parse('2026-12-29T'+t+':00+08:00');
  vi.mocked(Date.now).mockReturnValue(ts('22:10'));
  vi.spyOn(Intl.DateTimeFormat.prototype,'resolvedOptions').mockReturnValue({timeZone:'Asia/Shanghai'} as any);
  const char={...makeChar(),systemPrompt:'晚睡晚起',customTimezoneEnabled:true,customTimezone:'Asia/Shanghai',awayMessage:{enabled:true,delayMinutes:120,quietHours:{enabled:true,startTime:'02:00',endTime:'11:00'}}};
  vi.mocked(ActiveMsgClient.listRemoteTasksForChar).mockResolvedValue([{uuid:'existing',clientTaskId:'away-evening',status:'pending',nextSendAt:new Date(ts('22:48')).toISOString()}] as any);
  await syncCloudAwayTask({...createDeps(char),lastCharAt:ts('20:48')},{seedOnly:true});
  expect(ActiveMsgClient.updatePendingTasksRemote).not.toHaveBeenCalled();
  expect(ActiveMsgClient.scheduleCharacterTask).not.toHaveBeenCalled();
});
