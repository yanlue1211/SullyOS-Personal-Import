import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildUsageRanking, DELETED_CHARACTER_LABEL, DELETED_GROUP_LABEL } from './usageRanking';
import type { UsageObjectSummary } from './usageStats';

const object = (patch: Partial<UsageObjectSummary> & Pick<UsageObjectSummary, 'kind' | 'id' | 'messages'>): UsageObjectSummary => ({
    userMessages: 0, chars: 0, chatDays: 0, encounters: 0, calls: 0, callSeconds: 0, firstPrivateAt: null, ...patch,
});

describe('使用情况页的角色排行', () => {
    it('按名字显示角色和群，按条数从多到少排', () => {
        const rows = buildUsageRanking([
            object({ kind: 'character', id: 'c1', messages: 10, encounters: 2, calls: 1, firstPrivateAt: 300 }),
            object({ kind: 'group', id: 'g1', messages: 30 }),
        ], [{ id: 'c1', name: '小明' }], [{ id: 'g1', name: '周末小队' }]);
        expect(rows.map(r => [r.name, r.messages, r.deleted])).toEqual([['周末小队', 30, false], ['小明', 10, false]]);
        expect(rows[1]).toMatchObject({ encounters: 2, calls: 1, firstChatAt: 300 });
        expect(rows[0].firstChatAt).toBeNull();
    });

    it('找不到的角色、找不到的群各合成一行，不露编号，合并后重新排序', () => {
        const rows = buildUsageRanking([
            object({ kind: 'character', id: 'live', messages: 20 }),
            object({ kind: 'character', id: 'gone-1', messages: 15, encounters: 1, firstPrivateAt: 500 }),
            object({ kind: 'character', id: 'gone-2', messages: 10, calls: 3, firstPrivateAt: 200 }),
            object({ kind: 'group', id: 'gone-group', messages: 4 }),
        ], [{ id: 'live', name: '小明' }], []);
        expect(rows.map(r => r.name)).toEqual([DELETED_CHARACTER_LABEL, '小明', DELETED_GROUP_LABEL]);
        expect(rows[0]).toMatchObject({ deleted: true, messages: 25, encounters: 1, calls: 3, firstChatAt: 200 });
        expect(JSON.stringify(rows)).not.toMatch(/gone/);
    });

    it('同名的角色和群不会因为编号相同被合并', () => {
        const rows = buildUsageRanking([
            object({ kind: 'character', id: 'same', messages: 2 }),
            object({ kind: 'group', id: 'same', messages: 1 }),
        ], [{ id: 'same', name: '小明' }], [{ id: 'same', name: '小明的群' }]);
        expect(rows.map(r => r.name)).toEqual(['小明', '小明的群']);
    });
});

it('本机统计不上传使用记录',()=>{
 const page=readFileSync(path.resolve(__dirname,'../components/settings/UsageStatsPage.tsx'),'utf8');
 // 仅允许固定的年报入口事件，不带任何使用记录。
 expect(page.replace("trackEvent('打开年度报告', { 入口: '使用情况页' });", '')).not.toMatch(/trackEvent\s*\(/);
 expect(readFileSync(path.resolve(__dirname,'../apps/Settings.tsx'),'utf8')).toContain('<LocalUsageStats onSpace=');
});
