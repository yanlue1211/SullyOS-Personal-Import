import { describe, expect, it, vi } from 'vitest';
import { ARRIVAL_APPOINTMENT_NAMESPACE, ARRIVAL_RECENT_CHAT_KEY } from '../../../utils/arrivalAppointment';
import { amsgStateNamespace } from '../../../utils/amsgFirePack';
import { AMSG_LIMITS_KEY, buildAmsgLimitsRecord } from '../../../utils/amsgLimits';
import { arrivalAppointmentHandler } from './arrivalFire';

const now = new Date('2026-11-24T12:00:00Z');
const charId = 'character';
const jobId = 'appointment';
const limits = buildAmsgLimitsRecord(undefined, true);
const makeLimitsRow = (record = limits) => ({ key: AMSG_LIMITS_KEY, value: JSON.stringify(record) });

describe('scheduled arrivals', () => {
    it('uses the newest synced chat and the role clock while retaining the scenario rules', async () => {
        const input = {
            charId, createdAt: now.getTime() - 120_000, tzId: 'Asia/Shanghai',
            appointment: { location: '门口', plan: '送书' },
            messages: [{ role: 'system', content: '既有见面规则' }],
        };
        const readState = vi.fn(async (namespace: string) => namespace === ARRIVAL_APPOINTMENT_NAMESPACE
            ? [{ key: jobId, value: JSON.stringify(input) }]
            : [makeLimitsRow(), { key: ARRIVAL_RECENT_CHAT_KEY, value: JSON.stringify({
                builtAt: now.getTime() - 60_000, transcript: '最近一条聊天',
            }) }]);
        const result = await arrivalAppointmentHandler.beforeFire({
            charId, taskMeta: { amsgJobId: jobId }, ctx: { task: {}, scratch: {}, now, readState },
        });
        expect(result).toHaveProperty('messages.0.content', '既有见面规则');
        expect(result).toHaveProperty('messages.1.content', expect.stringContaining('20:00'));
        expect(result).toHaveProperty('messages.1.content', expect.stringContaining('最近一条聊天'));
    });

    it('records the same encounter in the outbox and cloud scene lock', async () => {
        const emitResult = vi.fn(async () => ({ messageId: 'message', pushed: false }));
        const writeState = vi.fn(async () => ({ upserted: 1, skipped: 0, deleted: 0 }));
        const readState = vi.fn(async () => [makeLimitsRow()]);
        const state = { charId, jobId, occurredAt: now.getTime() };
        await arrivalAppointmentHandler.llmOutput({
            state, ctx: { llmOutputText: '[[INITIATE_MEETING]]\n[[ARRIVAL_LOCATION:门口]]\n他抬手敲门。', emitResult, readState, writeState },
        });
        expect(emitResult).toHaveBeenCalledWith(expect.objectContaining({ charId, jobId, location: '门口' }));
        expect(writeState).toHaveBeenCalledWith(amsgStateNamespace(charId), [{
            key: AMSG_LIMITS_KEY,
            value: expect.stringContaining(`"awayDateEncounterId":"${jobId}"`),
        }]);
        emitResult.mockClear();
        readState.mockResolvedValue([makeLimitsRow({ ...limits, awaySceneLock: 'call' })]);
        await arrivalAppointmentHandler.llmOutput({
            state, ctx: { llmOutputText: '[[INITIATE_MEETING]]\n[[ARRIVAL_LOCATION:门口]]\n他抬手敲门。', emitResult, readState, writeState },
        });
        expect(emitResult).not.toHaveBeenCalled();
    });
});
