import { isCloudGenJobDone } from '../registry';
import { DB } from '../../db';
import { dreamSimStore } from '../../dreamSimStore';
import { writeCloudGenPending, markDreamPresented, readCloudGenPending, wasDreamPresented } from '../pending';
import type { CloudGenLander } from '../types';

export const lander: CloudGenLander = {
    async land(response, record) {
        if (!record) return 'discarded';
        const { jobId, charId } = record;
        const char = await DB.getCharacter(charId);
        if (!char) return 'discarded';
        const { validateDreamResponse, isDreamType } = await import('../../dreamScript');
        // 重送不覆盖正在看的剧本；刷新后的待看入口由 restore 负责。
        if (wasDreamPresented(jobId) || char.dreamLogs?.some(log => log.id === 'dream-cloud-' + jobId)) return 'landed';
        const prior = readCloudGenPending<{jobId: string}>('dream', charId);
        if (prior?.jobId === jobId) return 'landed';
        if (isCloudGenJobDone(jobId)) return 'discarded';
        if (prior) throw new Error('该角色还有另一场梦待领取');
        let script;
        try {
            const selected = (record.context as { archetype?: unknown } | undefined)?.archetype;
            script = validateDreamResponse(response, isDreamType(selected) ? selected : undefined);
        } catch (error) {
            return { failed: { code: 'invalid-output', message: error instanceof Error ? error.message : String(error) } };
        }
        script = { ...script, cloudGenJobId: jobId };
        writeCloudGenPending('dream', charId, { jobId, charName: char.name, script });
        markDreamPresented(jobId);
        dreamSimStore.set({ status: 'ready', charId, charName: char.name, script });
        return 'landed';
    },
    async onFailed(record) {
        if (dreamSimStore.getFor(record.charId).status === 'ready') return;
        dreamSimStore.set({ status: 'error', charId: record.charId, charName: record.charName });
    },
    open(record) { dreamSimStore.requestOpen(record.charId); },
};
