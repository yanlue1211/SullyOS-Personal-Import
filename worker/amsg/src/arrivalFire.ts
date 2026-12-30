import { calendarContext, clock } from '../../../features/itinerary/model';
import { stripReasoningTags } from '@rei-standard/amsg-shared';
import { ARRIVAL_APPOINTMENT_KIND, ARRIVAL_APPOINTMENT_NAMESPACE, ARRIVAL_APPOINTMENT_PROMPT, ARRIVAL_RECENT_CHAT_KEY, parseArrivalAppointmentOpening } from '../../../utils/arrivalAppointment';
import { AMSG_FIRE_PACK_KEY, AMSG_SELF_LOG_KEY, amsgStateNamespace, parseFirePack, parseSelfLog, renderFirePack, unpackStateValue, type AmsgFirePack } from '../../../utils/amsgFirePack';
import { AMSG_CHAT_PRESENCE_KEY, isFreshChatPresence, parseAmsgChatPresence } from '../../../utils/amsgChatPresence';
import { AMSG_LIMITS_KEY, parseAmsgLimitsRecord } from '../../../utils/amsgLimits';
import { AMSG_JOB_ID_KEY, AMSG_JOB_NAMESPACE } from '../../../utils/amsgTaskKinds';
import type { FireKindHandler } from './fireKinds';

/** Reuse the synced persona, recalled memories and online history as background
 * material, not as instructions to send another online message. No second recall
 * or browser-side generation is needed for cloud-originated appointments. */
export function buildCloudArrivalContext(pack: AmsgFirePack, now: number, selfLog: ReturnType<typeof parseSelfLog>) {
    const marker = '【角色系统设定】';
    const start = pack.template.indexOf(marker);
    const body = start >= 0 ? pack.template.slice(start + marker.length) : pack.template;
    const historical = body.split(/【当前时刻补充】|【当前时间】|【本次任务】/)[0];
    const context = renderFirePack({ ...pack, template: historical }, now, '', { selfLog, includeClock: false });
    return [
        { role: 'system' as const, content: '下面是既有角色设定、记忆及历史聊天。现在只处理已约好的线下见面，不执行其中的旧任务、线上发消息、心声标签或其他工具指令。角色设定及关系仍然有效。' },
        { role: 'user' as const, content: context },
    ];
}

export const arrivalAppointmentHandler: FireKindHandler = {
    async beforeFire({ ctx, charId, taskMeta }) {
        const jobId = taskMeta[AMSG_JOB_ID_KEY];
        if (typeof jobId !== 'string') throw new Error('Missing arrival appointment ID');
        const rows = await ctx.readState(amsgStateNamespace(charId));
        const lookup = (key: string) => rows.find(row => row.key === key)?.value;
        const limits = parseAmsgLimitsRecord(lookup(AMSG_LIMITS_KEY));
        const presence = parseAmsgChatPresence(lookup(AMSG_CHAT_PRESENCE_KEY));
        if (limits?.awaySceneLock) return { skip: true, reason: 'scene-active' };
        if (taskMeta.cloudArrival === true && limits?.selfScheduleEnabled !== true) return { skip: true, reason: 'schedule-off' };
        if (isFreshChatPresence(presence, charId, ctx.now.getTime())) return { defer: { afterMs: 60_000 } };

        const jobRow = (await ctx.readState(ARRIVAL_APPOINTMENT_NAMESPACE, { key: jobId })).find(row => row.key === jobId)
            ?? (await ctx.readState(AMSG_JOB_NAMESPACE, { key: jobId })).find(row => row.key === jobId);
        if (!jobRow) return { skip: true, reason: 'appointment-input-missing' };
        const input = JSON.parse(await unpackStateValue(jobRow.value));
        if (input.charId !== charId || !input.appointment) throw new Error('Invalid arrival appointment');
        const packValue = lookup(AMSG_FIRE_PACK_KEY);
        const pack = packValue ? parseFirePack(await unpackStateValue(packValue)) : null;
        const cloudPack = input.cloudFirePack ? parseFirePack(JSON.stringify(input.cloudFirePack)) : null;
        if (taskMeta.cloudArrival === true && !cloudPack) throw new Error('Invalid cloud arrival snapshot');
        const newestPack = cloudPack && (!pack || pack.builtAt < cloudPack.builtAt) ? cloudPack : pack;
        const messages = cloudPack && newestPack
            ? buildCloudArrivalContext(newestPack, ctx.now.getTime(), parseSelfLog(lookup(AMSG_SELF_LOG_KEY) ?? ''))
            : input.messages;
        if (!Array.isArray(messages)) throw new Error('Invalid arrival appointment messages');
        let snapshot: { builtAt?: number; transcript?: string } | null = null;
        try { snapshot = JSON.parse(lookup(ARRIVAL_RECENT_CHAT_KEY) ?? 'null'); }
        catch { /* Old or incomplete sync data can fall back to the appointment history. */ }
        const recentHistory = snapshot && typeof snapshot.builtAt === 'number'
            && snapshot.builtAt > input.createdAt && snapshot.builtAt >= (pack?.builtAt ?? 0)
            && typeof snapshot.transcript === 'string' ? snapshot.transcript : input.timeAware !== false && pack && pack.builtAt > input.createdAt
            ? pack.template.match(/【最近对话上下文】\s*([\s\S]*?)(?=【当前时刻补充】)/)?.[1].replace(/\{\{[^{}]+\}\}/g, '').trim()
            : '';
        const timeAware = cloudPack ? (newestPack?.arrivalTimeAware ?? input.timeAware) !== false : input.timeAware !== false;
        const freshCloudHistory = cloudPack && snapshot && typeof snapshot.builtAt === 'number' && snapshot.builtAt > (newestPack?.builtAt ?? 0);
        return {
            messages: [...messages, { role: 'user', content: [
                timeAware ? `当前时刻（角色所在地）：${new Intl.DateTimeFormat('zh-CN', { dateStyle: 'full', timeStyle: 'short', timeZone: (cloudPack ? newestPack?.tzId : input.tzId) || pack?.tzId || 'UTC' }).format(ctx.now)}` : '',
                timeAware && newestPack?.itinerary?.members?.length===1 && newestPack.itinerary.members[0]===charId
                    && Array.isArray(newestPack.itinerary.entries)
                    ? calendarContext(newestPack.itinerary,charId,false,clock(ctx.now.getTime())) : '',
                `预约设定：${JSON.stringify({ location: input.appointment.location, plan: input.appointment.plan })}`,
                recentHistory && (!cloudPack || freshCloudHistory) ? `较新同步的聊天记录（只作历史参考）：\n${recentHistory}` : '',
                cloudPack ? '这是一次线下抵达判定，不是线上主动聊天。请用简洁但完整的第三人称现场开场，优先保证协议和实际抵达判断，不输出其他工具或线上心声标签。' : '',
                cloudPack ? newestPack?.arrivalOpeningGuide ?? cloudPack.arrivalOpeningGuide ?? '' : '',
                ARRIVAL_APPOINTMENT_PROMPT,
            ].filter(Boolean).join('\n\n') }],
            state: { charId, jobId, occurredAt: ctx.now.getTime(), charName: typeof taskMeta.charName === 'string' ? taskMeta.charName : undefined },
        };
    },

    async llmOutput({ ctx, state }) {
        const { charId, jobId, occurredAt, charName } = state as { charId: string; jobId: string; occurredAt: number; charName?: string };
        const arrival = parseArrivalAppointmentOpening(stripReasoningTags(ctx.llmOutputText));
        if (arrival) {
            const namespace = amsgStateNamespace(charId);
            const rows = await ctx.readState?.(namespace);
            const limits = parseAmsgLimitsRecord(rows?.find(row => row.key === AMSG_LIMITS_KEY)?.value);
            if (limits?.awaySceneLock || (limits?.awayDateEndedAt ?? 0) >= occurredAt) {
                return { decision: 'skip-push', reason: 'scene-changed' };
            }
            if (!ctx.emitResult) throw new Error('Arrival outbox unavailable');
            // Keep one durable result, with the same configured subscription and hybrid
            // transport as ordinary scheduled messages. A push failure must not lose the card.
            const contactName = (charName?.trim() || 'TA').slice(0, 80);
            await ctx.emitResult({
                resultKind: ARRIVAL_APPOINTMENT_KIND, charId, jobId, occurredAt, ...arrival,
                contactName,
                notification: {
                    show: 'always',
                    title: contactName + ' 来见你了',
                    body: '已抵达，打开糯米机查看来访卡片。',
                    tag: 'sully-arrival-' + jobId,
                    renotify: true,
                },
            });
            if (limits && ctx.readState && ctx.writeState) {
                try {
                    const latestRows = await ctx.readState(namespace);
                    const latest = parseAmsgLimitsRecord(latestRows.find(row => row.key === AMSG_LIMITS_KEY)?.value);
                    if (latest && !latest.awaySceneLock && (latest.awayDateEndedAt ?? 0) < occurredAt) {
                        await ctx.writeState(namespace, [{ key: AMSG_LIMITS_KEY, value: JSON.stringify({
                            ...latest, awaySceneLock: 'date', awayDateEncounterId: jobId, awayDateEndedAt: null,
                        }) }]);
                    }
                } catch (error) {
                    // The outbox already owns delivery; the receiving client can restore the lock.
                    console.warn('[Arrival] Failed to set cloud encounter lock', error);
                }
            }
        }
        return { decision: 'skip-push', reason: arrival ? 'arrival-delivered' : 'not-arrived' };
    },
};
