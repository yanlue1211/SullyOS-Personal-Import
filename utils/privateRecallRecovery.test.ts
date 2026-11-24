// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({
    config: { workerUrl: 'https://worker.example', userId: 'owner', enabled: true },
    message: vi.fn(), getCharacter: vi.fn(), recall: vi.fn(), fence: vi.fn(), dirty: vi.fn(),
}));
vi.mock('./db', () => ({ DB: { getMessageById: mocks.message, getCharacter: mocks.getCharacter, recallPrivateMessage: mocks.recall } }));
vi.mock('./activeMsgClient', () => ({ ActiveMsgClient: { fencePrivateRecall: mocks.fence, probeWorkerVersion: async () => ({ state: 'current' }) } }));
vi.mock('./activeMsgStore', () => ({ ActiveMsgStore: { getGlobalConfig: async () => mocks.config } }));
vi.mock('./amsgStateSync', () => ({ markAmsgStateDirty: mocks.dirty }));
import { queuePrivateRecall, watchPendingPrivateRecalls } from './privateRecallRecovery';

afterEach(() => { localStorage.clear(); vi.resetAllMocks(); });

it('replays the same cloud version after a lost acknowledgement and marks the refreshed snapshot dirty', async () => {
    const snap = { char: { id: 'char' }, userProfile: {}, groups: [] } as any;
    mocks.message.mockResolvedValue({ id: 4, role: 'user', charId: 'char' });
    mocks.getCharacter.mockResolvedValue(snap.char);
    mocks.fence.mockRejectedValueOnce(new Error('lost acknowledgement')).mockResolvedValueOnce(undefined);
    mocks.recall.mockResolvedValue(true);
    await expect(queuePrivateRecall(snap, mocks.config as any, 4)).rejects.toThrow('lost acknowledgement');
    expect(mocks.recall).not.toHaveBeenCalled();
    const stop = watchPendingPrivateRecalls([snap]);
    try {
        await vi.waitFor(() => expect(mocks.dirty).toHaveBeenCalledWith(snap));
        const revision = mocks.fence.mock.calls[0][1];
        expect(mocks.fence).toHaveBeenLastCalledWith(snap.char, revision);
        expect(mocks.recall).toHaveBeenCalledWith(4, 'char', 'user', revision);
        expect(Object.keys(localStorage).some(key => key.startsWith('os_pending_private_recall:'))).toBe(false);
    } finally {
        stop();
    }
});
