import type { DialogueApiConfig } from '../types';
import { pickDialogueApi } from './characterApi';
import { DB } from './db';

export const MOMENTS_KANATA_API_KEY = 'moments_kanata_api_v1';
export const MOMENTS_KANATA_API_CHANGED = 'sully:moments-kanata-api-changed';

export type SharedMomentsKanataApi = { config: DialogueApiConfig | null };

/** No record means independent. A linked record with a null config means both follow their existing defaults. */
export async function readSharedMomentsKanataApi(): Promise<SharedMomentsKanataApi | null> {
    const raw = await DB.getAsset(MOMENTS_KANATA_API_KEY);
    if (!raw) return null;
    const record = JSON.parse(raw) as SharedMomentsKanataApi | null;
    if (record === null || record.config === null) return record;
    if (!record.config || !record.config.baseUrl || !record.config.model || typeof record.config.apiKey !== 'string') {
        throw new Error('朋友圈与彼方的共用 API 配置不完整');
    }
    return { config: normalizeConfig(record.config) };
}

function normalizeConfig(config: DialogueApiConfig): DialogueApiConfig {
    return { ...pickDialogueApi(config), anthropicCacheMode: config.anthropicCacheMode };
}

export async function writeSharedMomentsKanataApi(shared: SharedMomentsKanataApi | null) {
    const config = shared?.config ? normalizeConfig(shared.config) : null;
    if (config && (!config.baseUrl || !config.model)) throw new Error('请先填写 API 地址和模型');
    await DB.saveAsset(MOMENTS_KANATA_API_KEY, JSON.stringify(shared ? { config } : null));
    if (typeof window !== 'undefined') window.dispatchEvent(new Event(MOMENTS_KANATA_API_CHANGED));
}
