import type { Message } from '../types';

/** Recognise only legacy technical notices produced by the private reply paths.
 * Never classify user/character dialogue or real system activity cards as diagnostics.
 * Old records remain intact in storage and backups.
 */
export function isLegacyChatReplyDiagnostic(message: Message): boolean {
    if (message.groupId || message.role !== 'system' || message.type !== 'text' || message.metadata?.source) return false;
    const text = message.content || '';
    return text.startsWith('[回复处理失败: ')
        || text.startsWith('[瑞一杯失败] ')
        || text.startsWith('[即时对话没能完成：')
        || text.startsWith('[即时对话暂时出了点问题：本地配置这一刻读不出来');
}
