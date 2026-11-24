import type { APIConfig, CharacterProfile, UserProfile } from '../types';
import { ActiveMsgClient } from './activeMsgClient';
import { ARRIVAL_APPOINTMENT_KIND, type ArrivalAppointment } from './arrivalAppointment';
import { buildCharInstantCredRow } from './amsgLlmCredentials';
import { getAmsgDateEndedAt, isAmsgActiveDate, setAmsgActiveDate } from './amsgInteractionGuard';
import { resolveDialogueApi } from './characterApi';
import { loadCharacterContextMessages } from './chatContextRange';
import { DatePrompts } from './datePrompts';
import { DB } from './db';

export async function scheduleArrivalAppointment(char: CharacterProfile, user: UserProfile, apiConfig: APIConfig, appointment: ArrivalAppointment) {
    if (!(Date.parse(appointment.dueAt) > Date.now())) throw new Error('请选择未来的见面时间。');
    const api = resolveDialogueApi(apiConfig, char);
    const credential = buildCharInstantCredRow(char.id, api);
    if (!credential) throw new Error('请先设置角色对话 API。');
    const allMsgs = await loadCharacterContextMessages(char);
    const { messages } = await DatePrompts.buildPeekPayload({
        char, userProfile: user, allMsgs, emojis: await DB.getEmojis(), openingMode: 'invite', autonomousArrival: true,
    });
    const jobId = crypto.randomUUID();
    return ActiveMsgClient.scheduleBackgroundJob({
        kind: ARRIVAL_APPOINTMENT_KIND, dueAt: appointment.dueAt, charId: char.id, charName: char.name,
        jobId, jobKey: jobId, jobInput: { charId: char.id, createdAt: Date.now(), appointment, messages },
        credRow: { ...credential, credId: credential.credId + ':arrival' },
        temperature: api.temperature ?? .85, maxTokens: 8000,
    });
}

const applying = new Set<string>();

export async function applyArrivalAppointment(payload: unknown): Promise<boolean> {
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
        if (isAmsgActiveDate(charId) || (getAmsgDateEndedAt(charId) ?? 0) >= occurredAt) return true;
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
