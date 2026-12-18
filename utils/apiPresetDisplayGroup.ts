import type { ApiPreset } from '../types';
export function apiPresetDisplayGroup(preset: ApiPreset): string {
    const manual = preset.group?.trim();
    if (manual && manual !== '未分组') return manual;
    const model = (preset.config.model || '').toLowerCase();
    if (/claude|(?:^|[^a-z])(?:opus|sonnet|haiku)(?:[^a-z]|$)/.test(model)) return 'Claude';
    if (/gemini/.test(model)) return 'Gemini';
    if (/deepseek/.test(model)) return 'DeepSeek';
    if (/gpt|(?:^|[^a-z0-9])o[134](?:[^a-z0-9]|$)/.test(model)) return 'GPT';
    return '其他';
}
export function matchesApiPreset(preset: ApiPreset, query: string): boolean {
    const term = query.trim().toLowerCase();
    return !term || [preset.name, preset.config.model, apiPresetDisplayGroup(preset)].some(value => value?.toLowerCase().includes(term));
}
