import type { Message } from '../../types';
import { openDB } from '../db';
import { isChatPreviewMessage } from '../chatMessageVisibility';
import { chatPreviewText } from '../chatPreviewText';
import { readLocalCursor } from '../localRead';

/** 陪伴桌面只用最后一句回复，不统计聊天总量。界面展示不受记忆归档水位影响。 */
export async function readLatestAssistantText(charId: string): Promise<string | undefined> {
    const [text] = await readLocalCursor<string>(await openDB(), 'messages', {
        index: 'charId', query: IDBKeyRange.only(charId), direction: 'prev', limit: 1,
        accept: (m: Message) => isChatPreviewMessage(m) && m.role === 'assistant'
            && (!m.type || m.type === 'text') && typeof m.content === 'string' && !!m.content.trim(),
        map: chatPreviewText,
    });
    return text;
}
