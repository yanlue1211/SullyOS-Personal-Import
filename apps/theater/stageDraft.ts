import type { ActorReading } from '../../utils/vrWorld/theater';
import type { VRCastAssign, VRScript, VRStageMode } from '../../types';

interface StageDraft {
    assign: Record<string, VRCastAssign>;
    mode: VRStageMode;
    busy: string;
    notes: ActorReading[];
    step: 'cast' | 'notes';
    userReq: string;
    polished?: string;
}

const empty = (): StageDraft => ({ assign: {}, mode: 'per-role', busy: '', notes: [], step: 'cast', userReq: '' });

// 只在本次网页会话保留。卸载编排页后，由原任务更新原剧本的草稿。
function createStage(id: string, source: string) {
    let draft = empty();
    const listeners = new Set<() => void>();
    const update = (patch: Partial<StageDraft>) => {
        draft = { ...draft, ...patch };
        listeners.forEach(fn => fn());
    };
    return {
        source, update,
        current: () => stages.get(id)?.read() === draft,
        read: () => draft,
        subscribe(fn: () => void) {
            listeners.add(fn);
            return () => { listeners.delete(fn); };
        },
        begin(label: string) {
            if (draft.busy) return false;
            update({ busy: label });
            return true;
        },
        reset() { update({ ...empty(), polished: undefined }); },
    };
}

const stages = new Map<string, ReturnType<typeof createStage>>();
export const discardStage = (id: string) => stages.delete(id);
export function stageFor(script: VRScript) {
    const source = JSON.stringify([script.createdAt, script.body, script.roles]);
    let stage = stages.get(script.id);
    if (!stage || stage.source !== source) {
        stage = createStage(script.id, source);
        stages.set(script.id, stage);
    }
    return stage;
}
