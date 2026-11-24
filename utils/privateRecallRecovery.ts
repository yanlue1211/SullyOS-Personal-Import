import type { ActiveMsg2GlobalConfig } from '../types';
import type { AmsgSyncSnapshot } from './amsgStateSync';
import { DB } from './db';
import { ActiveMsgClient } from './activeMsgClient';
import { ActiveMsgStore } from './activeMsgStore';
import { isAmsg2WorkerActive } from './amsgGlobalGate';
import { markAmsgStateDirty } from './amsgStateSync';
import { stampStateUpdatedAt } from './amsgStateClock';

const prefix = 'os_pending_private_recall:';
type PendingRecall = { messageId: number; revision: number };
const inFlight = new Map<string, Promise<boolean>>();
const keyFor = (config: ActiveMsg2GlobalConfig, charId: string, messageId: number) =>
    prefix + JSON.stringify([config.workerUrl.trim().replace(/\/+$/, ''), config.userId, charId, messageId]);

function finishRecall(snapshot: AmsgSyncSnapshot, key: string, pending: PendingRecall): Promise<boolean> {
    const existing = inFlight.get(key);
    if (existing) return existing;
    const task = (async () => {
        const config = await ActiveMsgStore.getGlobalConfig();
        if (!isAmsg2WorkerActive(config) || key !== keyFor(config, snapshot.char.id, pending.messageId)) return false;
        const current = await DB.getMessageById(pending.messageId);
        if (!current || current.charId !== snapshot.char.id || current.role !== 'user') return false;
        const profile = await DB.getCharacter(snapshot.char.id);
        if (!current.metadata?.chatRecall || (profile?.privateRecallRevision ?? 0) < pending.revision) {
            await ActiveMsgClient.fencePrivateRecall(snapshot.char, pending.revision);
            if (!await DB.recallPrivateMessage(pending.messageId, snapshot.char.id, 'user', pending.revision)) return false;
        }
        markAmsgStateDirty(snapshot);
        localStorage.removeItem(key);
        return true;
    })().finally(() => inFlight.delete(key));
    inFlight.set(key, task);
    return task;
}

export function queuePrivateRecall(snapshot: AmsgSyncSnapshot, config: ActiveMsg2GlobalConfig, messageId: number) {
    const key = keyFor(config, snapshot.char.id, messageId);
    const saved = localStorage.getItem(key);
    const pending: PendingRecall = saved ? JSON.parse(saved) : { messageId, revision: stampStateUpdatedAt() };
    localStorage.setItem(key, JSON.stringify(pending));
    return finishRecall(snapshot, key, pending);
}

export function watchPendingPrivateRecalls(snapshots: AmsgSyncSnapshot[]) {
    const retry = async () => {
        const config = await ActiveMsgStore.getGlobalConfig();
        if (!isAmsg2WorkerActive(config)) return;
        const keys = Object.keys(localStorage).filter(key => key.startsWith(prefix));
        if (!keys.length) return;
        const worker = await ActiveMsgClient.probeWorkerVersion({ timeoutMs: 4000 });
        if (worker.state !== 'current' && worker.state !== 'ahead') return;
        for (const key of keys) {
            try {
                const raw = localStorage.getItem(key);
                if (!raw) continue;
                const pending: PendingRecall = JSON.parse(raw);
                if (!Number.isSafeInteger(pending.messageId) || !Number.isSafeInteger(pending.revision)) continue;
                const snapshot = snapshots.find(item => key === keyFor(config, item.char.id, pending.messageId));
                if (snapshot && await finishRecall(snapshot, key, pending)) {
                    window.dispatchEvent(new CustomEvent('active-msg-progress', { detail: { charId: snapshot.char.id } }));
                }
            } catch (error) {
                console.warn('[私聊撤回] 待补传', error);
            }
        }
    };
    const onRetry = () => { void retry().catch(error => console.warn('[私聊撤回] 暂无法补传', error)); };
    window.addEventListener('online', onRetry);
    onRetry();
    return () => window.removeEventListener('online', onRetry);
}
