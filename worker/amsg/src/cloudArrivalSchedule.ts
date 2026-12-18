import { ARRIVAL_APPOINTMENT_KIND, ARRIVAL_APPOINTMENT_NAMESPACE, isArrivalAppointmentTime, type ArrivalAppointment } from '../../../utils/arrivalAppointment';
import { amsgStateNamespace, packStateValue, unpackStateValue, type AmsgFirePack } from '../../../utils/amsgFirePack';
import { AMSG_LIMITS_KEY, parseAmsgLimitsRecord } from '../../../utils/amsgLimits';
import { AMSG_CHAT_PRESENCE_KEY, isFreshChatPresence, parseAmsgChatPresence } from '../../../utils/amsgChatPresence';
import { AMSG_JOB_ID_KEY, AMSG_TASK_KIND_KEY } from '../../../utils/amsgTaskKinds';
import { MIN_SCHEDULE_LEAD_MS } from '../../../utils/amsgFireSchedule';

export const CLOUD_ARRIVAL_CREATE = 'schedule_arrival';
export const CLOUD_ARRIVAL_MOVE = 'move_arrival';
export interface CloudArrivalRow {
    uuid: string; charId?: string; status?: string; nextSendAt?: string; createdAt?: string;
    messageSubtype?: string; metadata?: Record<string, unknown>;
}
type ReadState = (namespace: string, options?: { key: string }) => Promise<Array<{ key: string; value: string }>>;
type ListTasks = (options: { status: 'pending'; limit: number; offset: number; includeMetadata: true }) => Promise<{ tasks: CloudArrivalRow[]; pagination: { hasMore: boolean } }>;
export interface CloudArrivalContext {
    readState: ReadState;
    listTasks?: ListTasks;
    writeState?: (namespace: string, entries: Array<{ key: string; value: string; owner?: { type: string; id: string }; kind?: string }>) => Promise<{ upserted: number; skipped: number; deleted: number }>;
    scheduleTask?: (options: { firstSendTime: string; recurrenceType: string; messageType: string; messageSubtype: string; uuid: string; tzId: string; metadata: Record<string, unknown> }) => Promise<{ created: boolean; uuid: string; nextSendAt?: string }>;
    renewTask?: (uuid: string, nextSendAt: string) => Promise<{ renewed: boolean }>;
    throwIfCancelled?: () => void;
}
export interface CloudArrivalSource {
    charId: string; charName: string; parentUuid: string; occurrenceMs: number; pack: AmsgFirePack;
    done?: boolean;
}

export const isPendingCloudArrival = (row: CloudArrivalRow, charId: string) =>
    (row.charId ?? row.metadata?.charId) === charId && row.status === 'pending'
    && (row.messageSubtype === ARRIVAL_APPOINTMENT_KIND || row.metadata?.[AMSG_TASK_KIND_KEY] === ARRIVAL_APPOINTMENT_KIND);

export async function readPendingCloudArrivals(list: ListTasks, charId: string) {
    const rows: CloudArrivalRow[] = [];
    for (let offset = 0; ; offset += 100) {
        const page = await list({ status: 'pending', limit: 100, offset, includeMetadata: true });
        rows.push(...page.tasks.filter(row => isPendingCloudArrival(row, charId)));
        if (!page.pagination.hasMore) return rows;
        if (!page.tasks.length) throw new Error('Incomplete arrival task list');
    }
}

export function cloudArrivalGuide(rows: CloudArrivalRow[], now: number, native: boolean, canMove: boolean) {
    const example = new Date(now + 30 * 60_000).toISOString();
    return [
        '【主动见面预约】你已决定来见对方且有明确或可合理推算的未来抵达时间时，请在这轮真正创建见面预约；不是预约发消息。只是想见、尚未决定、没有合理时间或已经抵达时不要预约。',
        '到点只判断实际是否抵达，未抵达不发来访卡，也不自动续约。不要把计划当成已抵达。同一安排沿用已有任务，时间变了才改期；每轮最多一个成功的预约操作。确认工具成功后再向对方说已约好。',
        '待执行见面预约（不是主动消息）：' + (rows.length ? '\n' + rows.map(row => row.uuid + ' · ' + (row.nextSendAt ?? '时间未知')).join('\n') : '无'),
        native ? '使用 schedule_arrival 工具' + (canMove ? '，改期用 move_arrival 工具' : '') + '。'
            : '另起一行输出 [[SCHEDULE_ARRIVAL {"dueAt":"' + example + '","location":"对方家门口","plan":"下班后去见面"}]]。' + (canMove && rows.length ? ' 改期用 [[MOVE_ARRIVAL {"uuid":"清单中的完整编号","dueAt":"' + example + '"}]]。' : ''),
        '时间必须带时区，未来至少一分钟且不超过30天；例如 ' + example + '（UTC）。先调用再自然收尾，不在聊天里复述工具格式。',
    ].join('\n');
}
export const cloudArrivalTools = (canMove: boolean) => [
    { type: 'function' as const, function: { name: CLOUD_ARRIVAL_CREATE, description: '为已经决定的未来线下见面建立一次性抵达判断预约。不是预约线上消息，不代表已经抵达。', parameters: {
        type: 'object', properties: { dueAt: { type: 'string', description: '带时区的未来 ISO 8601 抵达时间' }, location: { type: 'string' }, plan: { type: 'string' } }, required: ['dueAt','location','plan'],
    }}},
    ...(canMove ? [{ type: 'function' as const, function: { name: CLOUD_ARRIVAL_MOVE, description: '只修改已存在的待执行见面预约时间。', parameters: {
        type: 'object', properties: { uuid: { type: 'string' }, dueAt: { type: 'string' } }, required: ['uuid','dueAt'],
    }}}] : []),
];

const failure = (reason: string, message: string) => ({ ok: false, reason, message: '本次没有确认预约：' + message });
async function stableUuid(source: CloudArrivalSource) {
    const data = new TextEncoder().encode(JSON.stringify(['arrival', source.charId, source.parentUuid, source.occurrenceMs]));
    const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', data)).slice(0, 16);
    bytes[6] = (bytes[6] & 15) | 64; bytes[8] = (bytes[8] & 63) | 128;
    const hex = Array.from(bytes, b => b.toString(16).padStart(2,'0')).join('');
    return [hex.slice(0,8),hex.slice(8,12),hex.slice(12,16),hex.slice(16,20),hex.slice(20)].join('-');
}

export async function runCloudArrivalTool(source: CloudArrivalSource, ctx: CloudArrivalContext, name: string, args: Record<string, unknown>, now = Date.now()): Promise<Record<string, unknown>> {
    if (source.done) return failure('already_done','本轮已经处理过一次见面预约，不要重复。');
    if (!ctx.listTasks || !ctx.scheduleTask || !ctx.writeState || !source.pack.selfScheduleEnabled) return failure('not_supported','当前没有后台预约权限。');
    const dueAt = args.dueAt;
    if (typeof dueAt !== 'string' || !isArrivalAppointmentTime(dueAt, now) || Date.parse(dueAt) < now + MIN_SCHEDULE_LEAD_MS) return failure('parse_error','请选择至少一分钟后的未来30天内带时区时间。');
    const rows = await ctx.readState(amsgStateNamespace(source.charId));
    const limits = parseAmsgLimitsRecord(rows.find(row => row.key === AMSG_LIMITS_KEY)?.value);
    const presence = parseAmsgChatPresence(rows.find(row => row.key === AMSG_CHAT_PRESENCE_KEY)?.value);
    if (!limits || limits.selfScheduleEnabled === false || (limits.awaySceneLock !== undefined ? limits.awaySceneLock : source.pack.awaySceneLock)
        || isFreshChatPresence(presence, source.charId, now)) return failure('not_enabled','当前场景或用户设置不允许后台预约。');
    const pending = await readPendingCloudArrivals(ctx.listTasks, source.charId);
    ctx.throwIfCancelled?.();
    if (name === CLOUD_ARRIVAL_MOVE) {
        const row = pending.find(task => task.uuid === args.uuid);
        if (!ctx.renewTask || !row) return failure('task_not_found','找不到待执行的本角色见面预约。');
        const createdAt = Date.parse(row.createdAt ?? '');
        if (!Number.isFinite(createdAt) || !isArrivalAppointmentTime(dueAt, createdAt)) return failure('parse_error','不能超出原预约创建后30天。');
        const result = await ctx.renewTask(row.uuid, dueAt);
        if (!result.renewed) return failure('not_supported','改期未确认。');
        source.done = true;
        return { ok: true, uuid: row.uuid, dueAt };
    }
    if (name !== CLOUD_ARRIVAL_CREATE || typeof args.location !== 'string' || !args.location.trim() || args.location.length > 100
        || typeof args.plan !== 'string' || args.plan.length > 500) return failure('parse_error','请提供有效地点和计划。');
    const uuid = await stableUuid(source);
    const existing = pending.find(row => row.uuid === uuid || Math.abs(Date.parse(row.nextSendAt ?? '') - Date.parse(dueAt)) < 60_000);
    if (existing) {
        source.done = true;
        return { ok: true, reused: true, uuid: existing.uuid, dueAt: existing.nextSendAt };
    }
    // Persist once before inserting the durable task. Retried parent fires must not overwrite its input.
    const saved = (await ctx.readState(ARRIVAL_APPOINTMENT_NAMESPACE, { key: uuid })).find(row => row.key === uuid);
    let appointment: ArrivalAppointment = { dueAt, location: args.location.trim(), plan: args.plan.trim() };
    if (saved) {
        const input = JSON.parse(await unpackStateValue(saved.value));
        if (input.charId !== source.charId || !input.appointment || !isArrivalAppointmentTime(input.appointment.dueAt, now)) return failure('not_supported','原预约输入已失效。');
        appointment = input.appointment;
    } else {
        const { chat: _chat, ...pack } = source.pack;
        const value = await packStateValue(JSON.stringify({
            charId: source.charId, createdAt: now, appointment, cloudFirePack: pack,
            tzId: pack.tzId, timeAware: pack.arrivalTimeAware !== false,
        }));
        const written = await ctx.writeState(ARRIVAL_APPOINTMENT_NAMESPACE, [{ key: uuid, value, owner: { type: 'character', id: source.charId }, kind: 'job-input' }]);
        if (written.upserted !== 1) return failure('not_supported','预约输入未能保存。');
    }
    ctx.throwIfCancelled?.();
    const result = await ctx.scheduleTask({
        firstSendTime: appointment.dueAt, recurrenceType: 'none', messageType: 'auto', messageSubtype: ARRIVAL_APPOINTMENT_KIND,
        uuid, tzId: source.pack.tzId,
        metadata: { charId: source.charId, charName: source.charName, source: 'active_msg_2', [AMSG_TASK_KIND_KEY]: ARRIVAL_APPOINTMENT_KIND,
            [AMSG_JOB_ID_KEY]: uuid, cloudArrival: true },
    });
    if (!result.created) {
        const row = (await readPendingCloudArrivals(ctx.listTasks, source.charId)).find(item => item.uuid === result.uuid);
        if (!row) return failure('not_supported','原预约已结束或不再待执行，不重复创建。');
        source.done = true;
        return { ok: true, reused: true, uuid: row.uuid, dueAt: row.nextSendAt };
    }
    source.done = true;
    return { ok: true, uuid: result.uuid, dueAt: result.nextSendAt ?? appointment.dueAt };
}
