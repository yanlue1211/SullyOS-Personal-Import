import { describe, expect, it } from 'vitest';
import type { MountedWorldbook, Worldbook } from '../types';
import {
    buildWorldbookCatalog, computeWorldbookGroupMembershipChanges, resolveWorldbookCategoryMeta, serializeSullyWorldbook,
    injectWorldbookDepthEntries,
    isWorldbookEntryActive,
    parseStandardWorldbook,
    parseSullyWorldbookBundle,
    resolveWorldbookEntries,
    serializeStandardWorldbook,
    splitWorldbookSections,
    toMountedWorldbook,
    upsertMountedWorldbooks,
} from './worldbook';

const book = (overrides: Partial<MountedWorldbook> = {}): MountedWorldbook => ({
    id: 'book-1',
    title: '测试条目',
    content: '{{char}} 在 {{user}} 提到月亮时会想起故乡。',
    category: '测试',
    ...overrides,
});

describe('worldbook activation', () => {
    it('keeps legacy entries constantly active after character definitions', () => {
        const resolved = resolveWorldbookEntries([book()], [], '阿澈', '小雨');
        expect(resolved).toHaveLength(1);
        expect(resolved[0].position).toBe(1);
        expect(resolved[0].content).toContain('阿澈 在 小雨');
    });

    it('activates keyword entries only when the recent scan buffer matches', () => {
        const keywordBook = book({ constant: false, key: ['月亮'], scanDepth: 2 });
        expect(isWorldbookEntryActive(keywordBook, [{ content: '今晚有月亮' }])).toBe(true);
        expect(isWorldbookEntryActive(keywordBook, [{ content: '今晚下雨' }])).toBe(false);
    });

    it('respects secondary keyword logic and disabled state', () => {
        const selectiveBook = book({
            constant: false,
            key: ['学校'],
            keysecondary: ['老师', '同学'],
            selective: true,
            selectiveLogic: 3,
        });
        expect(isWorldbookEntryActive(selectiveBook, [{ content: '学校里的老师和同学' }])).toBe(true);
        expect(isWorldbookEntryActive(selectiveBook, [{ content: '学校里的老师' }])).toBe(false);
        expect(isWorldbookEntryActive({ ...selectiveBook, disable: true }, [{ content: '学校里的老师和同学' }])).toBe(false);
    });
});

describe('worldbook positions', () => {
    it('splits standard positions and injects at-depth entries using their role', () => {
        const resolved = resolveWorldbookEntries([
            book({ id: 'before', position: 0 }),
            book({ id: 'depth', position: 4, depth: 1, role: 1 }),
        ]);
        const sections = splitWorldbookSections(resolved);
        expect(sections.beforeCharacter.map(entry => entry.book.id)).toEqual(['before']);

        const messages = injectWorldbookDepthEntries(
            [{ role: 'user', content: '一' }, { role: 'assistant', content: '二' }],
            sections.atDepth,
        );
        expect(messages.map(message => message.role)).toEqual(['user', 'user', 'assistant']);
        expect(messages[1].content).toContain('{{char}}');
    });
});

describe('standard worldbook import', () => {
    it('converts entries into a SullyOS category without losing activation metadata', () => {
        const imported = parseStandardWorldbook(JSON.stringify({
            entries: {
                0: {
                    uid: 7,
                    comment: '月亮设定',
                    content: '月亮是蓝色的。',
                    key: ['月亮'],
                    keysecondary: [],
                    constant: false,
                    selective: false,
                    order: 120,
                    position: 4,
                    depth: 2,
                    role: 0,
                    disable: false,
                    probability: 80,
                    useProbability: true,
                },
            },
        }), '导入测试', 1234);

        expect(imported).toHaveLength(1);
        expect(imported[0]).toMatchObject({
            title: '月亮设定',
            category: '导入测试',
            key: ['月亮'],
            constant: false,
            position: 4,
            depth: 2,
            role: 0,
            order: 120,
            probability: 80,
            useProbability: true,
            sourceUid: 7,
        });
    });

    it('exports a whole group as a standard worldbook that can be imported again', () => {
        const source = [{
            ...book({
                id: 'export-1',
                title: '导出条目',
                content: '导出内容',
                constant: false,
                key: ['导出'],
                position: 4,
                depth: 3,
                role: 2,
            }),
            category: '导出组',
            createdAt: 1,
            updatedAt: 1,
        }];

        const json = serializeStandardWorldbook(source);
        const raw = JSON.parse(json);
        expect(raw.entries['0']).toMatchObject({
            comment: '导出条目',
            key: ['导出'],
            position: 4,
            depth: 3,
            role: 2,
        });

        const imported = parseStandardWorldbook(json, '重新导入', 2);
        expect(imported[0]).toMatchObject({
            title: '导出条目',
            content: '导出内容',
            key: ['导出'],
            position: 4,
            depth: 3,
            role: 2,
        });
    });
});

describe('mounted worldbook synchronization', () => {
    it('copies edited activation and injection settings into the character mount cache', () => {
        const mounted = toMountedWorldbook({
            ...book({
                constant: false,
                key: ['月亮'],
                keysecondary: ['夜晚'],
                selective: true,
                selectiveLogic: 0,
                position: 4,
                depth: 2,
                role: 1,
                disable: true,
                order: 180,
                scanDepth: 6,
                useProbability: true,
                probability: 75,
            }),
            category: '同步测试',
            createdAt: 1,
            updatedAt: 2,
        });

        expect(mounted).toMatchObject({
            constant: false,
            key: ['月亮'],
            keysecondary: ['夜晚'],
            selective: true,
            position: 4,
            depth: 2,
            role: 1,
            disable: true,
            order: 180,
            scanDepth: 6,
            useProbability: true,
            probability: 75,
        });
        expect(mounted).not.toHaveProperty('createdAt');
        expect(mounted).not.toHaveProperty('updatedAt');
    });

    it('mounts a complete generated group without duplicates and keeps it injectable', () => {
        const now = Date.now();
        const generated: Worldbook[] = [
            { ...book({ id: 'generated-1', title: '常驻校规', content: '午夜后禁止离开宿舍。', constant: true, order: 10, position: 1 }), category: '学院', createdAt: now, updatedAt: now },
            { ...book({ id: 'generated-2', title: '雨夜钟楼', content: '钟楼会在雨夜开放。', constant: false, key: ['钟楼'], scanDepth: 4, order: 20, position: 1 }), category: '学院', createdAt: now, updatedAt: now },
        ];
        const mounted = upsertMountedWorldbooks([book({ id: 'existing', title: '已有条目', order: 300 })], generated);
        const retried = upsertMountedWorldbooks(mounted, generated);

        expect(retried.map(entry => entry.id)).toEqual(['existing', 'generated-1', 'generated-2']);
        expect(retried.filter(entry => entry.category === '学院')).toHaveLength(2);
        expect(resolveWorldbookEntries(retried, [{ content: '我们去钟楼看看' }]).map(entry => entry.book.id)).toEqual(['generated-1', 'generated-2', 'existing']);
    });

    it('treats bookDisabled separately from entry disable and strips personal group/bookDisabled on single-book JSON export', () => {
        const activeEntry = book({ id: 'a-1', category: '世界书A', group: '现代组', constant: true, disable: false });
        const dividerEntry = book({ id: 'a-2', category: '世界书A', group: '现代组', constant: true, disable: true });

        // 整本书停用时，原本启用的词条也不生效；重新开启整本书后，作者原本停用的分割线依然保持停用
        expect(isWorldbookEntryActive({ ...activeEntry, bookDisabled: true }, [])).toBe(false);
        expect(isWorldbookEntryActive({ ...activeEntry, bookDisabled: false }, [])).toBe(true);
        expect(isWorldbookEntryActive({ ...dividerEntry, bookDisabled: false }, [])).toBe(false);

        const mounted = toMountedWorldbook({
            ...activeEntry,
            category: '世界书A',
            group: '  现代组  ',
            bookDisabled: true,
            createdAt: 1,
            updatedAt: 2,
        });
        expect(mounted.group).toBe('现代组');
        expect(mounted.bookDisabled).toBe(true);

        const exported = JSON.parse(serializeSullyWorldbook([mounted, { ...dividerEntry, bookDisabled: true }]));
        expect(exported).not.toHaveProperty('group');
        expect(exported.worldbook).not.toHaveProperty('group');
        expect(exported.worldbook.entries['0']).not.toHaveProperty('group');
        expect(exported.worldbook.entries['0']).not.toHaveProperty('bookDisabled');
        expect(exported.worldbook.entries['0'].disable).toBe(false);
        expect(exported.worldbook.entries['1'].disable).toBe(true);
    });

    it('groups whole worldbooks into outer groups, computes group/book switch state, and inherits meta for existing worldbooks', () => {
        const now = 100;
        const makeWb = (id: string, category: string, extra: Partial<Worldbook> = {}): Worldbook => ({
            id,
            title: id,
            content: '设定',
            category,
            createdAt: now,
            updatedAt: now,
            ...extra,
        });
        const flatCatalog = buildWorldbookCatalog([makeWb('1', 'A'), makeWb('2', 'B')]);
        expect(flatCatalog.hasNamedGroups).toBe(false);
        expect(flatCatalog.packages.map(pkg => pkg.category)).toEqual(['A', 'B']);

        const books = [
            makeWb('a1', '世界书A', { group: 'AB组', bookDisabled: false }),
            makeWb('a2', '世界书A', { group: 'AB组', bookDisabled: false, disable: true }),
            makeWb('b1', '世界书B', { group: 'AB组', bookDisabled: true }),
            makeWb('c1', '世界书C', { group: 'C组', bookDisabled: true }),
            makeWb('d1', '世界书D'),
        ];
        const catalog = buildWorldbookCatalog(books);
        expect(catalog.hasNamedGroups).toBe(true);
        expect(catalog.groupNames).toEqual(['AB组', 'C组']);
        expect(catalog.groups.map(g => ({ name: g.name, isUngrouped: g.isUngrouped, anyEnabled: g.anyEnabled, allEnabled: g.allEnabled, cats: g.packages.map(p => p.category) }))).toEqual([
            { name: 'AB组', isUngrouped: false, anyEnabled: true, allEnabled: false, cats: ['世界书A', '世界书B'] },
            { name: 'C组', isUngrouped: false, anyEnabled: false, allEnabled: false, cats: ['世界书C'] },
            { name: '未分组', isUngrouped: true, anyEnabled: true, allEnabled: true, cats: ['世界书D'] },
        ]);
        expect(catalog.packages.find(p => p.category === '世界书A')?.enabledEntryCount).toBe(1);

        // 往已存在的停用世界书里新加词条时继承所属分组与整书停用状态
        expect(resolveWorldbookCategoryMeta(books, '世界书B')).toEqual({ group: 'AB组', bookDisabled: true });
        expect(resolveWorldbookCategoryMeta(books, '新世界书')).toEqual({});

        // 编辑 AB组：移出 B、移入 D，并改名为「新AB组」
        const changes = computeWorldbookGroupMembershipChanges(catalog.packages, '新AB组', ['世界书A', '世界书D'], 'AB组');
        expect(changes).toEqual([
            { ids: ['a1', 'a2', 'd1'], group: '新AB组' },
            { ids: ['b1'], group: undefined },
        ]);

        // 解散 AB组：只退回未分组，不删条目
        expect(computeWorldbookGroupMembershipChanges(catalog.packages, '', [], 'AB组')).toEqual([
            { ids: ['a1', 'a2', 'b1'], group: undefined },
        ]);
    });
});


describe('native worldbook bundle import', () => {
    const entry = (extra: Record<string, unknown> = {}) => ({
        uid: 0, comment: '示例词条', content: '合成资料内容', constant: true,
        key: [], disable: false, position: 1, order: 99, ...extra,
    });
    const member = (category: string, scope = 'personal', extra: Record<string, unknown> = {}) => ({
        category, scope, group: '示例外层分组', bookDisabled: false,
        worldbook: { entries: { 0: entry() } }, ...extra,
    });
    const bundle = (books: unknown[], version = 1) => JSON.stringify({
        format: 'sullyos-worldbook-bundle', version, books,
    });
    it('supports disjoint books and preserves group, scene, ordering, flags, scope and independent IDs', () => {
        const result = parseSullyWorldbookBundle(bundle([
            member('对话风格甲', 'personal', {
                worldbook: { entries: {
                    0: entry({ position: 2, order: 7, scenes: ['chat.private'] }),
                    1: entry({ uid: 1, disable: true, scenes: [] }),
                } },
            }),
            member('事实资料乙', 'global', { bookDisabled: true }),
        ]), 100)!;
        expect(result.bookCount).toBe(2);
        expect(result.books).toHaveLength(3);
        expect(new Set(result.books.map(b => b.id)).size).toBe(3);
        expect(result.books[0]).toMatchObject({ category: '对话风格甲', scope: 'personal', group: '示例外层分组', position: 2, order: 7, constant: true, disable: false, scenes: ['chat.private'], globalEnabled: false });
        expect(result.books[1]).toMatchObject({ category: '对话风格甲', disable: true, scenes: [] });
        expect(result.books[2]).toMatchObject({ category: '事实资料乙', scope: 'global', bookDisabled: true, globalEnabled: false });
    });
    it('rejects invalid member, unknown version, duplicate category, and partially invalid entries rather than dropping them', () => {
        for (const invalid of [
            bundle([member('可用'), member('错误', 'other')]),
            bundle([member('可用'), member('错误', 'global', { worldbook: { entries: { 0: entry(), 1: { content: 8 } } } })]),
            bundle([member('重复'), member(' 重复 ')]),
            bundle([member('可用')], 2),
            bundle([]),
        ]) expect(() => parseSullyWorldbookBundle(invalid)).toThrow();
    });
    it('does not intercept existing native or tavern single-book files', () => {
        const raw = JSON.stringify({format: 'sullyos-worldbook', version: 1, worldbook: {entries: {0: entry()}}});
        expect(parseSullyWorldbookBundle(raw)).toBeNull();
        expect(parseStandardWorldbook(raw, '旧版单本')[0]).toMatchObject({ category: '旧版单本', content: '合成资料内容' });
        expect(parseSullyWorldbookBundle(JSON.stringify({entries: {0: entry()}}))).toBeNull();
    });
});
