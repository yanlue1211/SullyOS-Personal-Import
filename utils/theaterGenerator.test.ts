import { afterEach, vi, describe, it, expect } from 'vitest';
import { ContextBuilder } from './context';
import { DB } from './db';
import { changeShownSlot, updateShownSchedule } from './dailySchedule';
import { generateSlotTheater, parseTheaterLines } from './theaterGenerator';
import type { DailySchedule, CharacterProfile, UserProfile } from '../types';

describe('parseTheaterLines', () => {
    it('解析标准「[氛围] 文本」行，emotion 与 text 分离', () => {
        const raw = `[🚪] 她推开玻璃门，冷气扑面。
[🎧] 耳机里随机到那首歌。
[😮‍💨] 「……算了。」她抹了把汗。`;
        const lines = parseTheaterLines(raw);
        expect(lines).toHaveLength(3);
        expect(lines[0]).toEqual({ emotion: '🚪', text: '她推开玻璃门，冷气扑面。' });
        expect(lines[2].emotion).toBe('😮‍💨');
        expect(lines[2].text).toBe('「……算了。」她抹了把汗。');
    });

    it('容忍全角方括号【】', () => {
        const lines = parseTheaterLines('【🙂】 她笑了一下。');
        expect(lines).toEqual([{ emotion: '🙂', text: '她笑了一下。' }]);
    });

    it('剥掉代码围栏并跳过空行 / 纯分隔行', () => {
        const raw = '```\n[😌] 第一拍。\n\n---\n[🥱] 第二拍。\n```';
        const lines = parseTheaterLines(raw);
        expect(lines).toEqual([
            { emotion: '😌', text: '第一拍。' },
            { emotion: '🥱', text: '第二拍。' },
        ]);
    });

    it('没带氛围标签的行也保留为纯文本（不丢内容）', () => {
        const lines = parseTheaterLines('她站在窗边发呆。');
        expect(lines).toEqual([{ text: '她站在窗边发呆。' }]);
    });

    it('空输入返回空数组', () => {
        expect(parseTheaterLines('')).toEqual([]);
        expect(parseTheaterLines('   \n  \n')).toEqual([]);
    });
});

describe('日程小剧场并发保存', () => {
    const char = { id: 'peek', name: '小雨', scheduleFeatureEnabled: true, memories: [] } as unknown as CharacterProfile;
    const shown: DailySchedule = { id: 'peek_2026-12-29', charId: char.id, date: '2026-12-29', generatedAt: 1,
        slots: [{ startTime: '08:00', activity: '散步' }, { startTime: '09:00', activity: '看书' }] };
    const play = (force = false) => generateSlotTheater(char, { name: '小明' } as UserProfile, shown, 1,
        { baseUrl: 'https://example.invalid', model: 'test', apiKey: 'test' }, force);
    const prepare = async () => {
        await DB.saveDailySchedule(shown);
        vi.spyOn(ContextBuilder, 'buildCharacterRequest').mockImplementation(async (_, messages) => messages as any);
        let finish!: () => void;
        const pause = new Promise<void>(resolve => { finish = resolve; });
        const fetcher = vi.fn(async () => {
            await pause;
            return new Response(JSON.stringify({ choices: [{ message: { content: '[静] 翻过一页。' } }] }),
                { headers: { 'Content-Type': 'application/json' } });
        });
        vi.stubGlobal('fetch', fetcher);
        const first = play();
        await vi.waitFor(() => expect(fetcher).toHaveBeenCalledOnce());
        return { first, finish, fetcher };
    };
    afterEach(async () => {
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
        await DB.deleteDailySchedule(char.id, shown.date);
    });
    it('生成期间再次打开共用请求，删除前一个时段不串位，旧面板重播不花第二次请求', async () => {
        const { first, finish, fetcher } = await prepare();
        const second = play();
        await changeShownSlot(shown, shown.slots[0], (latest, at) => ({ ...latest, slots: latest.slots.filter((_, i) => i !== at) }));
        finish();
        const result = await first;
        expect(await second).toEqual(result);
        expect(result?.slots).toMatchObject([{ activity: '看书', theater: { lines: [{ text: '翻过一页。' }] } }]);
        await updateShownSchedule(shown, latest => ({ ...latest, coverImage: 'blobref:kept' }));
        expect(await play()).toEqual({ ...result, coverImage: 'blobref:kept' });
        expect(fetcher).toHaveBeenCalledOnce();
        await play(true);
        expect(fetcher).toHaveBeenCalledTimes(2);
    });
    it.each(['换日程', '改活动', '删除时段', '删除日程'])('%s后旧演出不能写回', async mode => {
        const { first, finish } = await prepare();
        if (mode === '删除日程') await DB.deleteDailySchedule(char.id, shown.date);
        else await updateShownSchedule(shown, latest => mode === '换日程' ? { ...latest, generatedAt: 2 }
            : { ...latest, slots: mode === '删除时段' ? [] : latest.slots.map(s => ({ ...s, activity: '听歌' })) });
        const before = await DB.getDailySchedule(char.id, shown.date);
        finish();
        expect(await first).toBeNull();
        expect(await DB.getDailySchedule(char.id, shown.date)).toEqual(before);
    });
});
