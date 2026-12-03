import { describe, expect, it } from 'vitest';
import { appendRevisionInstruction } from './chatRevisionRequest';
import { toAnthropicRequest } from './anthropicApi';
import { toGeminiRequest } from './geminiApi';
import { prepareGeminiCompatibleContext } from './geminiCompatibleContext';

const originals = [{ id: 99, charId: 'c', role: 'assistant', type: 'text', content: '旧稿', timestamp: 1 }] as any;
const history = [{ role: 'system', content: '固定人设与世界书' },
    ...Array.from({ length: 32 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', content: `历史${i}` })),
    { role: 'system', name: 'sully_history_context', content: '历史事件' },
    { role: 'system', name: 'sully_live_context', content: '当前时间与召回' }];
const body = (guidance: string) => ({ model: 'gemini-test', messages: appendRevisionInstruction(history, originals, guidance) });
describe('重写说明的缓存位置', () => {
    it('appends without changing existing messages', () => {
        const before = structuredClone(history), result = body('换个说法').messages;
        expect(history).toEqual(before); expect(result.slice(0, -1)).toEqual(before);
        expect(result.at(-1)?.content).toContain('换个说法');
    });
    it('keeps Anthropic stable prefix and cache checkpoints unchanged', () => {
        const a = toAnthropicRequest(body('方向甲')), b = toAnthropicRequest(body('方向乙'));
        expect(a.system).toEqual(b.system);
        const blocks = (value: any) => value.messages.flatMap((m: any) => m.content);
        expect(blocks(a).slice(0, -1)).toEqual(blocks(b).slice(0, -1));
        expect(blocks(a).at(-1)).not.toHaveProperty('cache_control');
    });
    it('keeps Gemini systemInstruction and preceding content unchanged', async () => {
        const a = await toGeminiRequest(body('方向甲')), b = await toGeminiRequest(body('方向乙'));
        expect(a.systemInstruction).toEqual(b.systemInstruction);
        expect(a.contents.slice(0, -1)).toEqual(b.contents.slice(0, -1));
        expect(a.contents.at(-1).parts.slice(0, -1)).toEqual(b.contents.at(-1).parts.slice(0, -1));
    });
    it('keeps late instructions behind the live marker on compatible relays', () => {
        const a = prepareGeminiCompatibleContext(body('方向甲')), b = prepareGeminiCompatibleContext(body('方向乙'));
        expect(a.messages.slice(0, -1)).toEqual(b.messages.slice(0, -1));
        expect(a.messages[0].content).not.toContain('方向甲');
        expect(a.messages.at(-1).content).toContain('方向甲');
    });
});
