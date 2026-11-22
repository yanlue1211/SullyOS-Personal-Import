import { materializeVisionDescriptions } from './visionApi';
import type { APIConfig, CharacterProfile, UserProfile } from '../types';
import { isAmsgActiveDate, getAmsgActiveDateEncounterId, setAmsgActiveDate } from './amsgInteractionGuard';
import { resolveDialogueApi } from './characterApi';
import { loadCharacterContextMessages } from './chatContextRange';
import { requestDateReply } from './dateModel';
import { DatePrompts } from './datePrompts';
import { DB } from './db';
import { getProactiveUserActivity } from './proactiveActivity';

export const CHARACTER_ARRIVAL_GUIDE = '如果你决定现在直接到访，可以另起一行输出 [[INITIATE_MEETING]]。一般邀约、还在路上、等对方开门都继续正常聊天。';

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
        const opening = await requestDateReply(apiConfig, messages, resolveDialogueApi(apiConfig, char).temperature ?? 0.85, char, signal);
        if (stale()) return;
        const encounterId = crypto.randomUUID();
        const id = await DB.saveMessage({
            charId: char.id, role: 'assistant', type: 'text', content: opening,
            metadata: { source: 'date', isOpening: true, dateEncounterId: encounterId, dateOpeningMode: 'invite', characterArrival: true },
        });
        if (!stale()) setAmsgActiveDate(char.id, true, encounterId);
        return getAmsgActiveDateEncounterId(char.id) === encounterId ? id : undefined;
    } finally {
        generating.delete(char.id);
    }
}
