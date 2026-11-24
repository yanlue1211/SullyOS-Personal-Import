import { describe, it, expect, vi } from 'vitest';
import { DB } from './db';
import { saveCharacterArrival, parseCharacterArrival } from './characterArrival';
import { endAmsgDateFromOnlineUserMessage, getAmsgActiveDateEncounterId } from './amsgInteractionGuard';
import { isAwayInPersonActivity } from './awayPresenceAnchor';
import { isVisibleChatMessage } from './chatMessageVisibility';
import { requestDateReply } from './dateModel';

vi.mock('./dateModel', () => ({ requestDateReply: vi.fn(async () => '[[ARRIVAL_LOCATION:你家门口]]\n他抬手敲了两下门。') }));
vi.mock('./datePrompts', () => ({ DatePrompts: { buildPeekPayload: vi.fn(async () => ({ messages: [] })) } }));

describe('角色主动到访', () => {
    it('普通邀约、楼下等开门、引用和思考不执行动作', () => {
        for (const text of ['七点来接你', '我准备出门', '我正在路上', '我到你家楼下了，你下来吧。', '> [[INITIATE_MEETING]]', '<think>[[INITIATE_MEETING]]</think>']) {
            expect(parseCharacterArrival(text).requested).toBe(false);
        }
        expect(parseCharacterArrival('给你带点喝的。\n[[INITIATE_MEETING]]')).toEqual({ requested: true, text: '给你带点喝的。' });
    });

    it('先存同一场开场，再开锁，已有场次不重建，普通线上消息可结束', async () => {
        const char = { id: 'autonomous-date', name: '角色', memories: [] } as any;
        const args = [char, { name: '用户' } as any, { model: 'mock', baseUrl: 'https://mock.example' } as any, new AbortController().signal] as const;
        const [id, duplicate] = await Promise.all([saveCharacterArrival(...args), saveCharacterArrival(...args)]);
        expect(id).toBeTypeOf('number');
        expect(duplicate).toBeUndefined();
        const row = (await DB.getMessageById(id!))!;
        expect(row.metadata).toMatchObject({ source: 'date', isOpening: true, characterArrival: true, arrivalLocation: '你家门口' });
        expect(row.content).toBe('他抬手敲了两下门。');
        expect(getAmsgActiveDateEncounterId(char.id)).toBe(row.metadata.dateEncounterId);
        expect(isVisibleChatMessage(row)).toBe(true);
        expect(isAwayInPersonActivity(row)).toBe(false);
        expect(await saveCharacterArrival(...args)).toBeUndefined();
        expect(requestDateReply).toHaveBeenCalledTimes(1);
        expect(endAmsgDateFromOnlineUserMessage(char.id, Date.now())).toBe(true);
        expect(getAmsgActiveDateEncounterId(char.id)).toBeNull();
        expect((await DB.getMessageById(id!))?.content).toBe(row.content);
    });
});
