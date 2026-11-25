import type { APIConfig, CharacterProfile, UserProfile } from '../types';
import { ActiveMsgClient } from './activeMsgClient';
import { ARRIVAL_APPOINTMENT_KIND, ARRIVAL_RECENT_CHAT_KEY, isArrivalAppointmentTime, type ArrivalAppointment } from './arrivalAppointment';
import { buildCharInstantCredRow } from './amsgLlmCredentials';
import { getAmsgDateEndedAt, isAmsgActiveDate, setAmsgActiveDate } from './amsgInteractionGuard';
import { resolveDialogueApi } from './characterApi';
import { loadCharacterContextMessages } from './chatContextRange';
import { resolveCharTimeZone } from './timezone';
import { amsgStateNamespace } from './amsgFirePack';
import { ChatPrompts } from './chatPrompts';
import { DatePrompts } from './datePrompts';
import { DB } from './db';

export interface PendingArrivalAppointment {
    uuid: string;
    status: string;
    nextSendAt?: string;
    createdAt?: string;
    lastError?: unknown;
}

export async function listArrivalAppointments(charId: string): Promise<PendingArrivalAppointment[]> {
    const rows = await ActiveMsgClient.listAllTasks();
    return rows.filter(row => row.charId === charId && row.messageSubtype === ARRIVAL_APPOINTMENT_KIND);
}

export async function moveArrivalAppointment(charId: string, uuid: string, dueAt: string): Promise<void> {
    const task = (await listArrivalAppointments(charId)).find(row => row.uuid === uuid && row.status === 'pending');
    if (!task) throw new Error('找不到这条待执行的见面预约。');
    const createdAt = Date.parse(task.createdAt ?? '');
    if (!isArrivalAppointmentTime(dueAt) || (Number.isFinite(createdAt) && !isArrivalAppointmentTime(dueAt, createdAt))) {
        throw new Error('请选择未来且在原预约创建后 30 天内的见面时间。');
    }
    const result = await ActiveMsgClient.updatePendingTasksRemote([uuid], { nextSendAt: dueAt });
    if (!result.updated) throw new Error('预约未改期，请刷新任务状态后重试。');
}

export async function scheduleArrivalAppointment(char: CharacterProfile, user: UserProfile, apiConfig: APIConfig, appointment: ArrivalAppointment) {
    if (!isArrivalAppointmentTime(appointment.dueAt)) throw new Error('请选择未来 30 天内的见面时间。');
    if (!appointment.location.trim() || appointment.location.length > 100 || appointment.plan.length > 500) {
        throw new Error('请填写预计地点，地点最多 100 字，计划最多 500 字。');
    }
    const api = resolveDialogueApi(apiConfig, char);
    const credential = buildCharInstantCredRow(char.id, api);
    if (!credential) throw new Error('请先设置角色对话 API。');
    const allMsgs = await loadCharacterContextMessages(char);
    const { messages } = await DatePrompts.buildPeekPayload({
        char, userProfile: user, allMsgs, emojis: await DB.getEmojis(), openingMode: 'invite', autonomousArrival: true, scheduledArrival: true,
    });
    if (!await ActiveMsgClient.supportsArrivalAppointments()) throw new Error('当前 Worker 版本尚不支持主动见面预约。');
    await ActiveMsgClient.putCharLimits(char);
    const jobId = crypto.randomUUID();
    return ActiveMsgClient.scheduleBackgroundJob({
        kind: ARRIVAL_APPOINTMENT_KIND, dueAt: appointment.dueAt, charId: char.id, charName: char.name,
        jobId, jobKey: jobId, jobInput: { charId: char.id, createdAt: Date.now(), appointment, messages, tzId: resolveCharTimeZone(char) ?? Intl.DateTimeFormat().resolvedOptions().timeZone, timeAware: char.dateTimeAwarenessEnabled !== false },
        credRow: { ...credential, credId: credential.credId + ':arrival' },
        temperature: api.temperature ?? .85, maxTokens: 8000,
    });
}

export async function syncArrivalRecentChat(char: CharacterProfile, user: UserProfile): Promise<void> {
    const builtAt = Date.now();
    const recent = (await loadCharacterContextMessages(char)).slice(-30);
    const { apiMessages } = ChatPrompts.buildMessageHistory(recent, 30, char, user, [], undefined, {
        useVisionDescriptions: true, timeAwarenessEnabled: char.dateTimeAwarenessEnabled !== false,
    });
    const transcript = apiMessages.flatMap(message =>
        (message.role === 'user' || message.role === 'assistant') && typeof message.content === 'string'
            ? [`${message.role === 'user' ? '用户' : '角色'}：${message.content.slice(0, 1500)}`]
            : [],
    ).join('\n\n');
    await ActiveMsgClient.writeClientStateValue(amsgStateNamespace(char.id), ARRIVAL_RECENT_CHAT_KEY,
        JSON.stringify({ builtAt, transcript }));
}

const applying = new Set<string>();

export async function applyArrivalAppointment(payload: unknown): Promise<boolean> {
    if (!payload || typeof payload !== 'object') return true;
    const { charId, jobId, occurredAt, opening, location } = payload as Record<string, unknown>;
    if (typeof charId !== 'string' || typeof jobId !== 'string' || typeof occurredAt !== 'number'
        || !Number.isFinite(occurredAt) || occurredAt <= 0 || typeof opening !== 'string' || !opening.trim()
        || typeof location !== 'string' || !location.trim()) return true;
    if (applying.has(charId)) return false;
    applying.add(charId);
    try {
        const char = await DB.getCharacter(charId);
        if (!char) return true;
        const old = await DB.getMessagesByCharId(charId, true);
        if (old.some(row => row.metadata?.dateEncounterId === jobId)) return true;
        if (isAmsgActiveDate(charId) || (getAmsgDateEndedAt(charId) ?? 0) >= occurredAt) {
            void ActiveMsgClient.putCharLimits(char).catch(console.warn);
            return true;
        }
        await DB.saveMessageOnce(`arrival:${jobId}`, {
            charId, role: 'assistant', type: 'text', content: opening, timestamp: occurredAt,
            metadata: { source: 'date', isOpening: true, dateEncounterId: jobId, dateOpeningMode: 'invite', characterArrival: true, arrivalLocation: location },
        });
        if (!isAmsgActiveDate(charId) && (getAmsgDateEndedAt(charId) ?? 0) < occurredAt) {
            setAmsgActiveDate(charId, true, jobId);
            void ActiveMsgClient.putCharLimits(char).catch(console.warn);
        }
        window.dispatchEvent(new CustomEvent('sully-arrival-appointment', { detail: charId }));
        return true;
    } finally {
        applying.delete(charId);
    }
}
