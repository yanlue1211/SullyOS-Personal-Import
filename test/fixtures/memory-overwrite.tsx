import React from 'react';
import { createRoot } from 'react-dom/client';
import MemoryPalaceApp from '../../apps/MemoryPalaceApp';
import { OSPreviewProvider } from '../../context/OSContext';
import { DB } from '../../utils/db';
import { MemoryNodeDB, MemoryVectorDB } from '../../utils/memoryPalace/db';
import { withMemoryActivity, withMemoryOverwrite } from '../../utils/memoryPalace/overwriteGate';
import { applyMemoryOverwrite } from '../../utils/memoryPalace/overwrite';
import type { CharacterProfile } from '../../types';
const charId = 'memory-overwrite-browser';
const profile = { id: charId, name: '覆盖测试角色', avatar: '', systemPrompt: '测试', memories: [{ id: 'linked-archive', palaceMemoryId: 'overwrite-node', date: '2026-12-01', summary: '档案自己保存的原话' }],
    memoryPalaceEnabled: true, autoArchiveEnabled: false, personalityStyle: 'narrative',
    hideBeforeMessageId: 123, memoryPalaceWaterline: { bufferThreshold: 200, hotZoneSize: 100 } } as unknown as CharacterProfile;
const embedding = { baseUrl: location.origin + '/overwrite-embed/v1', apiKey: 'fixture', model: 'fixture', dimensions: 2 };
const patch = { type: 'sully_memory_palace_edit_patch_preview', version: 1, charId,
    nodeEdits: [{ id: 'overwrite-node', before: '以前的临时安排', after: '曾经的临时安排，现已取消', beforeTags: ['旧'], afterTags: ['旧'] }],
    eventBoxEdits: [], anticipationEdits: [], roomPlateEdits: [], legacyEdits: [],
    linkedArchiveEdits: [{ id: 'linked-archive', palaceMemoryId: 'overwrite-node', before: '档案自己保存的原话', after: '档案自己保存的原话。现已取消' }] };
async function main() {
    if (!await DB.getCharacter(charId)) {
        await DB.saveCharacter(profile);
        localStorage.setItem('mp_lastMsgId_' + charId, '123');
        await DB.saveAssetRaw('mp_hwm_v1_' + charId, { version: 1, charId, msgId: 123, updatedAt: 1 });
        for (const [id, content] of [['overwrite-node', '以前的临时安排'], ['unchanged-node', '保留的记忆']]) {
            await MemoryNodeDB.save({ id, charId, content, room: 'bedroom', importance: 6, mood: 'happy', tags: id === 'overwrite-node' ? ['旧'] : [],
                createdAt: 1, lastAccessedAt: 2, accessCount: 3, embedded: true } as any);
            await MemoryVectorDB.save({ memoryId: id, charId, vector: new Float32Array([1, 0]), model: 'fixture', dimensions: 2 });
        }
    }
    let finish: (() => void) | undefined;
    (window as any).overwriteQA = { patch, DB, MemoryNodeDB, MemoryVectorDB, applyMemoryOverwrite,
        hold: () => withMemoryActivity(() => new Promise<void>(resolve => { finish = resolve; (window as any).overwriteQA.held = true; })),
        release: () => { finish?.(); (window as any).overwriteQA.held = false; },
        tryExclusive: async () => { try { return await withMemoryOverwrite(async () => 'ok'); } catch(e: any) { return e.message; } },
        config: embedding,
    };
    const value = { activeCharacterId: charId, characters: [profile], characterGroups: [], groups: [], apiPresets: [],
        userProfile: { name: '测试用户' }, memoryPalaceConfig: { embedding, lightLLM: { baseUrl: '', apiKey: '', model: '' }, rerank: { enabled: false }, featureFlags: {} },
        remoteVectorConfig: { enabled: false, initialized: false }, apiConfig: {}, realtimeConfig: {},
        updateCharacter: async () => {}, setActiveCharacterId: () => {}, closeApp: () => {},
        updateMemoryPalaceConfig: () => {}, updateRemoteVectorConfig: () => {}, addToast: () => {} };
    createRoot(document.getElementById('root')!).render(<OSPreviewProvider value={value as any}><MemoryPalaceApp /></OSPreviewProvider>);
}
void main();
