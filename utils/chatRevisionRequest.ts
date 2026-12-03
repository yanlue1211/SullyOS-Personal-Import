import type { Message } from '../types';
import { buildChatRerollPrompt } from './chatRerollPrompt';

/** Keep stable system/history untouched; this instruction belongs only to this preview. */
export function appendRevisionInstruction<T extends { role: string; content: unknown }>(messages: readonly T[], originals: Message[], guidance = '', targetIds?: number[]) {
    return [...messages, { role: 'user', content: buildChatRerollPrompt(originals, guidance, targetIds)
        + '\n本次是预览，只输出可展示的回复，不执行新的后台工具操作。' }];
}
