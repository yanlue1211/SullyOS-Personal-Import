import { expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { OFFLINE_RECOLLECTION, withOfflineRecollection } from './offlineRecollection';

it('线下场景只追加表达规则，不改原时间或线上提示', () => {
    const original = '2026-10-15 08:10';
    for (const scene of ['offline.date','offline.call','offline.outing','offline.home3d','offline.desktopPet','offline.companion','offline.room'] as const) {
        expect(withOfflineRecollection(original, scene)).toBe(original + '\n\n' + OFFLINE_RECOLLECTION);
    }
    for (const scene of [undefined, 'chat.private', 'apps.novel', 'apps.storyTheater'] as const)
        expect(withOfflineRecollection(original, scene)).toBe(original);
    for (const key of ['超过一个月','不猜时间','纪念日','时间栏','小剧场']) expect(OFFLINE_RECOLLECTION).toContain(key);
});

it('见面开场和续答走公共入口，同行快答和剧情单独注入一次', () => {
    const read = (path: string) => readFileSync(path, 'utf8');
    expect(read('utils/datePrompts.ts').match(/scene: 'offline.date'/g)?.length).toBeGreaterThanOrEqual(2);
    expect(read('utils/context.ts')).toContain('withOfflineRecollection(');
    expect(read('utils/context.ts')).toContain('${OFFLINE_RECOLLECTION}');
    expect(read('components/date/story/StoryTheaterSession.tsx').match(/content: OFFLINE_RECOLLECTION/g)).toHaveLength(1);
});
