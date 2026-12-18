import { materializeVisionDescriptions } from './visionApi';
import type { APIConfig, CharacterProfile, UserProfile } from '../types';
import { isAmsgActiveDate, getAmsgActiveDateEncounterId, setAmsgActiveDate } from './amsgInteractionGuard';
import { resolveDialogueApi } from './characterApi';
import { loadCharacterContextMessages } from './chatContextRange';
import { requestDateReply } from './dateModel';
import { DatePrompts } from './datePrompts';
import { DB } from './db';
import { getProactiveUserActivity } from './proactiveActivity';

export const CHARACTER_ARRIVAL_GUIDE = '你可以自主决定去见用户。只有已经实际抵达现场，可以不用手机，通过当面说话、敲门或呼喊等现场行动展开互动时，才另起一行输出 [[INITIATE_MEETING]]。允许扑空。邀约、准备出门、在路上、到楼下后仍用手机联系，都继续正常聊天。遵循真实时间，不跳过路程，不代写用户的位置、行动或回应。';

export function parseCharacterArrival(text: string): { text: string; requested: boolean } {
    const visible = text.replace(/<(think|thinking|thought|心声)\b[^>]*>[\s\S]*?(?:<\/\1\s*>|$)|```[\s\S]*?(?:```|$)|`[^`\n]*`|^[ \t]*>[^\n]*/gim, '');
    return {
        requested: /^[ \t]*\[\[INITIATE_MEETING\]\][ \t]*$/im.test(visible),
        text: text.replace(/\[\[INITIATE_MEETING\]\]/gi, '').trim(),
    };
}

const generating = new Set<string>();

export async function saveCharacterArrival(
    char: CharacterProfile,
    userProfile: UserProfile,
    apiConfig: APIConfig,
    signal: AbortSignal,
): Promise<number | undefined> {
    if (signal.aborted || isAmsgActiveDate(char.id) || generating.has(char.id)) return;
    generating.add(char.id);
    const initialActivity = getProactiveUserActivity(char.id);
    const stale = () => signal.aborted || isAmsgActiveDate(char.id)
        || getProactiveUserActivity(char.id) > initialActivity;
    try {
        const allMsgs = await materializeVisionDescriptions(await loadCharacterContextMessages(char), apiConfig.visionApi);
        const emojis = await DB.getEmojis();
        if (stale()) return;
        const { messages } = await DatePrompts.buildPeekPayload({
            char, userProfile, allMsgs, emojis, openingMode: 'invite', autonomousArrival: true,
            useVisionDescriptions: apiConfig.visionApi?.enabled === true,
        });
        if (stale()) return;
        const rawOpening = await requestDateReply(apiConfig, messages, resolveDialogueApi(apiConfig, char).temperature ?? 0.85, char, signal);
        if (stale()) return;
        const location = rawOpening.match(/^[ \t]*\[\[ARRIVAL_LOCATION:([^\r\n]{1,100})\]\][ \t]*$/m)?.[1].trim();
        const opening = rawOpening.replace(/^[ \t]*\[\[ARRIVAL_LOCATION:[^\r\n]*\]\][ \t]*$/gm, '').trim();
        if (!opening) return;
        const encounterId = crypto.randomUUID();
        const id = await DB.saveMessage({
            charId: char.id, role: 'assistant', type: 'text', content: opening,
            metadata: { source: 'date', isOpening: true, dateEncounterId: encounterId, dateOpeningMode: 'invite', characterArrival: true, ...(location ? { arrivalLocation: location } : {}) },
        });
        if (!stale()) setAmsgActiveDate(char.id, true, encounterId);
        return getAmsgActiveDateEncounterId(char.id) === encounterId ? id : undefined;
    } finally {
        generating.delete(char.id);
    }
}
