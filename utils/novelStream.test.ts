import { describe, expect, it } from 'vitest';
import { keepNovelPreview, readNovelStreamPreview } from './novelStream';

describe('novel streaming fields', () => {
    it('previews a partial JSON string without field names or unfinished escaped characters', () => {
        expect(readNovelStreamPreview(String.raw`{"writer":{"content":"门开了。\n他问：\"谁？\"\u62`).body)
            .toBe('门开了。\n他问："谁？"');
    });

    it('keeps other tasks separate even when a gateway changes field order', () => {
        expect(readNovelStreamPreview('{"comment":{"content":"感想"},"analysis":{"reaction":"简评","critique":"复盘"},"writer":{"mood":"紧张","content":"正文"}}'))
            .toEqual({ body: '正文', comment: '感想', analysis: '复盘' });
    });

    it('recovers completed book title and summary even when the first paragraph is truncated', () => {
        expect(readNovelStreamPreview('{"bookMeta":{"title":"海底来信","summary":"一条人鱼的远行"},"writer":{"content":"潮汐涌来'))
            .toEqual({ body: '潮汐涌来', comment: '', analysis: '', bookMeta: { title: '海底来信', summary: '一条人鱼的远行' } });
        expect(readNovelStreamPreview('{"bookMeta":{"title":"尚未结束'))
            .toEqual({ body: '', comment: '', analysis: '' });
    });

    it('does not promote metadata fragments or fenced wrappers to prose', () => {
        expect(readNovelStreamPreview('```json\n{"meta":{"content":"假正文"},"writer":{"content":"第一段')).toEqual({
            body: '第一段', comment: '', analysis: '',
        });
    });

    it('keeps repeated content fields, repeated writer objects and successive JSON blocks', () => {
        const raw = '{"writer":{"content":"开头","content":"中间"},"writer":{"content":"后续"}}\n{"writer":{"content":"末尾"}}';
        expect(readNovelStreamPreview(raw).body).toBe('开头\n\n中间\n\n后续\n\n末尾');
    });

    it('keeps prose with invalid newlines, unescaped quotes, unknown escapes and missing commas', () => {
        expect(readNovelStreamPreview('{"writer":{"content":"他说"你好"然后走了。\n第二段" "content":"末尾"}}').body)
            .toBe('他说"你好"然后走了。\n第二段\n\n末尾');
        expect(readNovelStreamPreview('{"writer":{"content":"开头\\q末尾"}}').body).toBe('开头\\q末尾');
    });

    it('does not clear a previously visible draft on a temporary parse regression', () => {
        const first = readNovelStreamPreview('{"writer":{"content":"开头正文"}');
        expect(keepNovelPreview(first, readNovelStreamPreview('')).body).toBe('开头正文');
        expect(keepNovelPreview(first, readNovelStreamPreview('{"writer":{"content":"开头正文和结尾"}}')).body).toBe('开头正文和结尾');
    });
});
