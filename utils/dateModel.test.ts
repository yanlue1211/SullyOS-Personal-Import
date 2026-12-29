import { afterEach, expect, it, vi } from 'vitest';
import type { APIConfig, CharacterProfile } from '../types';
import { requestDateReply } from './dateModel';

afterEach(() => vi.restoreAllMocks());

it.each([
    [undefined, undefined, 8000],
    [4200, undefined, 4200],
    [4200, 12000, 12000],
    [4200, 0, 4200],
])('见面请求沿用角色和全局上限 %s / %s → %s', async (globalLimit, roleLimit, expected) => {
    const api = { baseUrl: 'https://example.test', model: 'test', apiKey: 'mock', maxTokens: globalLimit } as APIConfig;
    const speaker = { dialogueApi: { ...api, maxTokens: roleLimit } } as CharacterProfile;
    const post = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({
        choices: [{ message: { content: '收到' } }],
    }));
    expect(await requestDateReply(api, [], 0.8, speaker)).toBe('收到');
    expect(JSON.parse(String(post.mock.calls[0][1]?.body)).max_tokens).toBe(expected);
});
