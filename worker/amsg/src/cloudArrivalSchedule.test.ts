import { describe, it, expect, vi } from 'vitest';
import { CLOUD_ARRIVAL_CREATE, CLOUD_ARRIVAL_MOVE, runCloudArrivalTool, type CloudArrivalContext, type CloudArrivalRow, type CloudArrivalSource } from './cloudArrivalSchedule';
import { arrivalAppointmentHandler } from './arrivalFire';
import { ARRIVAL_APPOINTMENT_NAMESPACE, ARRIVAL_APPOINTMENT_KIND } from '../../../utils/arrivalAppointment';
import { AMSG_FIRE_PACK_KEY, amsgStateNamespace } from '../../../utils/amsgFirePack';
import { AMSG_LIMITS_KEY } from '../../../utils/amsgLimits';

const now = Date.parse('2026-11-28T08:00:00Z');
const dueAt = new Date(now + 600_000).toISOString();
const staleTaskBody = 'stale_arrival_task_body_sentinel';
const args = { dueAt, location: '门口', plan: '送书' };
function setup() {
    const source: CloudArrivalSource = { charId: 'c1', charName: '小鹿', parentUuid: 'parent', occurrenceMs: now, pack: {
        v: 7, template: `【角色系统设定】角色设定\n【最近对话上下文】聊过送书\n【当前时刻补充】旧时刻\n【本次任务】${staleTaskBody}`,
        lastUserMessageAt: null, tzId: 'Asia/Shanghai', userTzId: 'Asia/Shanghai', targetName: '对方', builtAt: now,
        pendingTasks: [], scene: null, selfScheduleEnabled: true, arrivalOpeningGuide: '第三人称开场',
    } as CloudArrivalSource['pack'] };
    const state = new Map<string, string>();
    const rows: CloudArrivalRow[] = [];
    state.set(amsgStateNamespace('c1') + '/' + AMSG_LIMITS_KEY, JSON.stringify({ v: 1, selfScheduleEnabled: true, awaySceneLock: null }));
    const readState: CloudArrivalContext['readState'] = async (ns, opt) => [...state.entries()].filter(([key]) => key.startsWith(ns + '/') && (!opt || key === ns + '/' + opt.key)).map(([key, value]) => ({ key: key.slice(ns.length + 1), value }));
    const writeState = vi.fn<NonNullable<CloudArrivalContext['writeState']>>(async (ns, entries) => {
        entries.forEach(e => state.set(ns + '/' + e.key, e.value));
        return { upserted: entries.length, skipped: 0, deleted: 0 };
    });
    const scheduleTask = vi.fn<NonNullable<CloudArrivalContext['scheduleTask']>>(async p => {
        expect(state.has(ARRIVAL_APPOINTMENT_NAMESPACE + '/' + p.uuid)).toBe(true);
        rows.push({ uuid: p.uuid, charId: 'c1', status: 'pending', createdAt: new Date(now).toISOString(), nextSendAt: p.firstSendTime, messageSubtype: p.messageSubtype, metadata: p.metadata });
        return { created: true, uuid: p.uuid, nextSendAt: p.firstSendTime };
    });
    const renewTask = vi.fn<NonNullable<CloudArrivalContext['renewTask']>>(async (uuid, nextSendAt) => {
        rows.find(r => r.uuid === uuid)!.nextSendAt = nextSendAt;
        return { renewed: true };
    });
    const ctx = { readState, writeState, scheduleTask, renewTask, listTasks: async () => ({ tasks: rows, pagination: { hasMore: false } }) };
    return { ctx, source, state, rows };
}
describe('Worker autonomous arrivals', () => {
    it('persists and creates a real one-shot task before returning success; parent retries reuse it', async () => {
        const { ctx, source, rows } = setup();
        const result = await runCloudArrivalTool(source, ctx, CLOUD_ARRIVAL_CREATE, args, now);
        expect(result.ok).toBe(true);
        expect(rows).toHaveLength(1);
        expect(ctx.scheduleTask).toHaveBeenCalledWith(expect.objectContaining({ recurrenceType: 'none', messageSubtype: ARRIVAL_APPOINTMENT_KIND, firstSendTime: dueAt }));
        const retry = await runCloudArrivalTool({ ...source, done: false }, ctx, CLOUD_ARRIVAL_CREATE, args, now);
        expect(retry).toMatchObject({ ok: true, reused: true, uuid: result.uuid });
        expect(ctx.scheduleTask).toHaveBeenCalledTimes(1);
        const move = await runCloudArrivalTool({ ...source, done: false }, ctx, CLOUD_ARRIVAL_MOVE, { uuid: result.uuid, dueAt: new Date(now + 1200_000).toISOString() }, now);
        expect(move.ok).toBe(true);
        expect(ctx.renewTask).toHaveBeenCalledTimes(1);
        expect(rows).toHaveLength(1);
    });
    it('blocks disabled settings, invalid dates and other characters', async () => {
        const { ctx, source, rows, state } = setup();
        expect((await runCloudArrivalTool(source, ctx, CLOUD_ARRIVAL_CREATE, { ...args, dueAt: 'bad' }, now)).ok).toBe(false);
        rows.push({ uuid: 'foreign', charId: 'c2', status: 'pending', messageSubtype: ARRIVAL_APPOINTMENT_KIND });
        expect((await runCloudArrivalTool(source, ctx, CLOUD_ARRIVAL_MOVE, { ...args, uuid: 'foreign' }, now)).ok).toBe(false);
        state.set(amsgStateNamespace('c1') + '/' + AMSG_LIMITS_KEY, JSON.stringify({ v: 1, selfScheduleEnabled: false }));
        expect((await runCloudArrivalTool(source, ctx, CLOUD_ARRIVAL_CREATE, args, now)).ok).toBe(false);
        expect(ctx.scheduleTask).not.toHaveBeenCalled();
    });
    it('executes the stored task without a client and delivers only a confirmed arrival', async () => {
        const { ctx, source, rows, state } = setup();
        await runCloudArrivalTool(source, ctx, CLOUD_ARRIVAL_CREATE, args, now);
        state.set(amsgStateNamespace('c1') + '/' + AMSG_FIRE_PACK_KEY, JSON.stringify({ ...source.pack, builtAt: now + 1000, itinerary:{members:['c1'],entries:[{id:'event',members:['c1'],title:'联排结束后见面',start:'2026-11-28T15:00',end:'2026-11-28T16:00',notice:'2026-11-24T08:00',state:'确定',kind:'工作',place:'北京'}]}, template: source.pack.template.replace('聊过送书', '最新聊天：已经到楼下') }));
        const prepared = await arrivalAppointmentHandler.beforeFire({ charId: 'c1', taskMeta: rows[0].metadata!, ctx: { readState: ctx.readState, now: new Date(dueAt) } } as Parameters<typeof arrivalAppointmentHandler.beforeFire>[0]);
        expect(prepared).toHaveProperty('messages');
        if (!('messages' in prepared)) throw new Error('Expected arrival messages');
        expect(JSON.stringify(prepared.messages)).toContain('最新聊天：已经到楼下');
        expect(JSON.stringify(prepared.messages)).toContain('联排结束后见面');
        expect(JSON.stringify(prepared.messages)).not.toContain(staleTaskBody);
        const emitResult = vi.fn(async () => {});
        const fire = { state: prepared.state, ctx: { llmOutputText: '[[NOT_ARRIVED]]', emitResult, readState: ctx.readState } } as unknown as Parameters<typeof arrivalAppointmentHandler.llmOutput>[0];
        await arrivalAppointmentHandler.llmOutput(fire);
        expect(emitResult).not.toHaveBeenCalled();
        fire.ctx.llmOutputText = '[[INITIATE_MEETING]]\n[[ARRIVAL_LOCATION:门口]]\n他轻敲门。';
        await arrivalAppointmentHandler.llmOutput(fire);
        expect(emitResult).toHaveBeenCalledWith(expect.objectContaining({ resultKind: ARRIVAL_APPOINTMENT_KIND, charId: 'c1', jobId: rows[0].uuid }));
        expect(ctx.scheduleTask).toHaveBeenCalledTimes(1);
    });
});
