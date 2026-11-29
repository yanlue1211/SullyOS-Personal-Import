import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { APIConfig, CharacterProfile, UserProfile } from '../types';
const mocks = vi.hoisted(() => ({
    list: vi.fn(), put: vi.fn(), update: vi.fn(), schedule: vi.fn(), limits: vi.fn(),
    support: vi.fn(), context: vi.fn(), peek: vi.fn(), emojis: vi.fn(),
}));
vi.mock('./activeMsgClient', () => ({ ActiveMsgClient: {
    listAllTasks: mocks.list, putLlmCredentials: mocks.put, updatePendingTasksRemote: mocks.update,
    scheduleBackgroundJob: mocks.schedule, putCharLimits: mocks.limits, supportsArrivalAppointments: mocks.support,
}}));
vi.mock('./chatContextRange', () => ({ loadCharacterContextMessages: mocks.context }));
vi.mock('./datePrompts', () => ({ DatePrompts: { buildPeekPayload: mocks.peek } }));
vi.mock('./db', () => ({ DB: { getEmojis: mocks.emojis } }));
vi.mock('./chatPrompts', () => ({ ChatPrompts: {} }));
vi.mock('./amsgInteractionGuard', () => ({ getAmsgDateEndedAt: vi.fn(), isAmsgActiveDate: vi.fn(), setAmsgActiveDate: vi.fn() }));
import { migratePendingArrivalApi, resolveArrivalScheduledApi, scheduleArrivalAppointment } from './arrivalAppointmentClient';
const main = { baseUrl: 'https://main.example/v1', apiKey: 'main-test-key', model: 'main-model' } as APIConfig;
const secondary = { baseUrl: 'https://scheduled.example/v1', apiKey: 'secondary-test-key', model: 'scheduled-model' };
const char = { id: 'c1', name: 'Sully', dialogueApi: { ...main, model: 'private-model' },
    activeMsg2Config: { enabled: true, tasks: [], useSecondaryApi: true, secondaryApi: secondary, maxTokens: 300 },
} as CharacterProfile;
const task = (uuid: string, extras: Record<string, unknown> = {}) => ({
    uuid, charId: 'c1', messageSubtype: 'arrival-appointment', status: 'pending',
    credRefs: { chat: 'char:c1/instant:arrival' }, ...extras,
});
beforeEach(() => {
    vi.resetAllMocks();
    mocks.list.mockResolvedValue([]);
    mocks.support.mockResolvedValue(true);
    mocks.context.mockResolvedValue([]);
    mocks.emojis.mockResolvedValue([]);
    mocks.peek.mockResolvedValue({ messages: [{ role: 'user', content: 'opening' }] });
    mocks.schedule.mockResolvedValue({ uuid: 'new-task' });
    mocks.update.mockResolvedValue({ updated: 1, failed: [] });
});
describe('arrival scheduled API', () => {
    it('uses the existing per-character scheduled credential and keeps the opening output budget', async () => {
        await scheduleArrivalAppointment(char, {} as UserProfile, main, {
            dueAt: new Date(Date.now() + 60_000).toISOString(), location: '门口', plan: '',
        });
        expect(mocks.schedule).toHaveBeenCalledOnce();
        expect(mocks.schedule).toHaveBeenCalledWith(expect.objectContaining({
            kind: 'arrival-appointment', maxTokens: 8000,
            credRow: { credId: 'char:c1/chat', value: {
                apiUrl: 'https://scheduled.example/v1/chat/completions', apiKey: 'secondary-test-key', primaryModel: 'scheduled-model',
            }},
        }));
    });
    it('uses global proactive API when no character-specific override, else follows role dialogue as before', () => {
        const withoutOverride = { ...char, activeMsg2Config: { ...char.activeMsg2Config!, useSecondaryApi: false } };
        expect(resolveArrivalScheduledApi(withoutOverride, { ...main, proactiveApi: secondary }).credential.value.primaryModel).toBe('scheduled-model');
        expect(resolveArrivalScheduledApi(withoutOverride, main).credential.value.primaryModel).toBe('private-model');
    });
    it('blocks invalid explicitly enabled secondary configuration before uploading any task', async () => {
        const invalid = { ...char, activeMsg2Config: { ...char.activeMsg2Config!, secondaryApi: { ...secondary, apiKey: '' } } };
        await expect(scheduleArrivalAppointment(invalid, {} as UserProfile, main, {
            dueAt: new Date(Date.now() + 60_000).toISOString(), location: '门口', plan: '',
        })).rejects.toThrow('未配置完整');
        expect(mocks.schedule).not.toHaveBeenCalled();
        expect(mocks.put).not.toHaveBeenCalled();
    });
    it('updates only pending legacy arrivals of this character without rescheduling or altering input', async () => {
        mocks.list.mockResolvedValue([
            task('old'), task('done', { status: 'completed' }), task('other-role', { charId: 'c2' }),
            task('ordinary', { messageSubtype: 'chat' }), task('new', { credRefs: { chat: 'char:c1/chat' } }),
        ]);
        expect(await migratePendingArrivalApi(char, main)).toEqual({ updated: 1, failed: [] });
        expect(mocks.put).toHaveBeenCalledWith([expect.objectContaining({ credId: 'char:c1/chat' })], { force: true });
        expect(mocks.update).toHaveBeenCalledTimes(1);
        expect(mocks.update).toHaveBeenCalledWith(['old'], {
            credRefs: { chat: 'char:c1/chat' }, temperature: .85,
        });
        expect(mocks.schedule).not.toHaveBeenCalled();
    });
});
