import { describe, expect, it } from 'vitest';
import type { NovelBook } from '../types';
import { DB } from './db';

const book: NovelBook = {
    id: 'personal-edit-test', relationshipNetworkIds: ['world-a'], creativeIdentity: 'collaborative', title: '旧书', subtitle: '上卷', summary: '简介', coverStyle: 'midnight',
    worldSetting: '旧世界', coverImage: 'https://example.test/old.jpg', collaboratorIds: ['old-character'],
    protagonists: [{ id: 'a', name: '阿月', role: '主角', description: '' }],
    createdAt: 1, lastActiveAt: 2,
    segments: [
        { id: '1', type: 'story', role: 'writer', content: '已归档', authorId: 'user', timestamp: 1 },
        { id: '2', type: 'analysis', focus: 'chapter_summary', content: '第一章总结', authorId: 'system', timestamp: 2 },
        { id: '3', type: 'story', role: 'writer', content: '本章原文', authorId: 'user', timestamp: 3 },
    ],
};

const readBook = async () => (await DB.getAllNovels()).find(b => b.id === book.id);

describe('笔友会书稿事务', () => {
    it('续写与设定修改合并，删除后不因迟到的保存恢复', async () => {
        await DB.saveNovel(book);
        const extra = { ...book.segments[2], id: '4', content: '续写' };
        await Promise.all([
            DB.updateNovel(book.id, b => ({ segments: [...b.segments, extra] })),
            DB.updateNovel(book.id, { worldSetting: '新设定' }),
        ]);
        expect(await readBook()).toMatchObject({ ...book, lastActiveAt: expect.any(Number), worldSetting: '新设定', segments: [...book.segments, extra] });
        await DB.deleteNovel(book.id);
        await expect(DB.updateNovel(book.id, { title: '已删除' })).rejects.toThrow('书稿已不存在');
        expect(await readBook()).toBeUndefined();
    });

    it('拒绝写入时仍可重试，旧字段和书稿 ID 保持不变', async () => {
        await DB.saveNovel(book);
        await expect(DB.updateNovel(book.id, () => { throw new Error('冲突'); })).rejects.toThrow();
        expect(await readBook()).toEqual(book);
        const updated = await DB.updateNovel(book.id, { id: 'other', title: '新书名' });
        expect(updated.id).toBe(book.id);
        expect(await readBook()).toEqual(updated);
        await DB.deleteNovel(book.id);
    });
});
