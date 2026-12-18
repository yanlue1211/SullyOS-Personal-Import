import { describe, expect, it } from 'vitest';
import { encodeChatLocation, parseChatLocation } from './chatLocation';
import { normalizeMessageContent } from './messageFormat';
import { sanitizeIntoSegments } from './sanitize';

describe('shared locations', () => {
    it('keeps the typed name in chat, context and Worker delivery', () => {
        const content = encodeChatLocation('  星光咖啡 [二楼]  ')!;
        expect(parseChatLocation(content)).toBe('星光咖啡 [二楼]');
        expect(normalizeMessageContent({ role: 'user', type: 'text', content } as any, '角色', '用户'))
            .toBe('[分享位置] 星光咖啡 [二楼]');
        expect(sanitizeIntoSegments(`我到了\n${content}`).map(segment => segment.raw)).toEqual(['我到了', content]);
    });

    it('rejects empty and overlong places and leaves normal dialogue as text', () => {
        expect(encodeChatLocation('   ')).toBeNull();
        expect(encodeChatLocation('地'.repeat(121))).toBeNull();
        expect(parseChatLocation('这是我发的 [位置] 咖啡店')).toBeNull();
    });
});

describe('Worker media delivery', () => {
    it('keeps standalone media and preserves a multiline description alongside normal text', () => {
        expect(sanitizeIntoSegments('[[虚拟图片:早餐]]')).toEqual([{ raw: '[[虚拟图片:早餐]]', sanitized: '[图片]' }]);
        expect(sanitizeIntoSegments('给你看\n[[虚拟视频:街角\n下雨了]]\n晚点见')).toEqual([
            { raw: '给你看', sanitized: '给你看' },
            { raw: '[[虚拟视频:街角\n下雨了]]', sanitized: '[视频]' },
            { raw: '晚点见', sanitized: '晚点见' },
        ]);
        expect(sanitizeIntoSegments('[[未知标签:正文]]')).toEqual([]);
    });
});
