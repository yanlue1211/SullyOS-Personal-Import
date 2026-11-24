import { expect, it } from 'vitest';
import type { Message } from '../types';
import { isVisibleChatMessage } from './chatMessageVisibility';
import { formatMessageForPrompt, formatMessageWithTime, isMessageSemanticallyRelevant } from './messageFormat';
import { chatRecallNote, isUnreadRecall, privatePendingMessages, privateReadWindowMinutes, projectPrivateHistory } from './chatReadState';

const row = (id: number, role: Message['role'], metadata?: Message['metadata'], type: Message['type'] = 'text'): Message =>
    ({ id, role, type, charId: 'char', timestamp: id, content: '内容', metadata });

it('retains a private message as pending after a read card or an unrelated proactive message', () => {
    const rows = [row(1, 'assistant'), row(2, 'user'), row(3, 'assistant', { responseStatus: { kind: 'read' } }, 'score_card'),
        row(4, 'assistant', { source: 'active_msg_2', activeMsg2: {} })];
    expect(privatePendingMessages(rows).map(message => message.id)).toEqual([2]);
    expect(privatePendingMessages([...rows, row(5, 'assistant', { privateReply: true })])).toEqual([]);
});

it('preserves the recall-time read result and omits recalled messages from pending', () => {
    const unread = row(2, 'user', { chatRecall: { at: 3, read: false, replied: false } });
    expect(isUnreadRecall(unread)).toBe(true);
    expect(chatRecallNote(unread)).toContain('没有看到原文');
    expect(privatePendingMessages([unread])).toEqual([]);
    expect(chatRecallNote(row(4, 'user', { chatRecall: { at: 5, read: true, replied: true } }))).toContain('已经看到并回复');
});

it('defaults to three minutes and accepts a disabled live window', () => {
    expect(privateReadWindowMinutes(undefined)).toBe(3);
    expect(privateReadWindowMinutes(-1)).toBe(3);
    expect(privateReadWindowMinutes(0)).toBe(0);
    expect(privateReadWindowMinutes(5)).toBe(5);
});

it('removes unread recall media and quoted text before any model preparation', () => {
    const recalled = row(2, 'user', { chatRecall: { at: 3, read: false }, visionDescription: 'secret' }, 'image');
    const reply = { ...row(3, 'assistant'), replyTo: { id: 2, content: 'secret', name: 'User' } };
    const [hidden, projectedReply] = projectPrivateHistory([recalled, reply]);
    expect(hidden).toMatchObject({ content: '', type: 'text', metadata: { chatRecall: { at: 3 } } });
    expect(hidden.metadata.visionDescription).toBeUndefined();
    expect(projectedReply.replyTo).toBeUndefined();
    expect(recalled.metadata.visionDescription).toBe('secret');
});

it.each([
    '[回复处理失败: API Error 400]',
    '[瑞一杯失败] API Error 400',
    '[即时对话没能完成：上游错误。可以重新发一次。]',
    '[即时对话暂时出了点问题：本地配置这一刻读不出来（可能是存储正忙）。]',
])('legacy reply diagnostics are hidden from chat, prompts and memory without mutating stored rows (%s)', content => {
    const diagnostic = { ...row(2, 'system'), content };
    const user = { ...row(1, 'user'), content };
    const assistant = { ...row(3, 'assistant'), replyTo: { id: 2, content, name: '系统' } };
    const card = { ...row(4, 'system', undefined, 'score_card'), content };
    const realSystem = { ...row(5, 'system'), content: '[外卖送达]' };
    expect(isVisibleChatMessage(diagnostic)).toBe(false);
    expect(isVisibleChatMessage(user)).toBe(true);
    expect(isVisibleChatMessage(card)).toBe(true);
    expect(isVisibleChatMessage(realSystem)).toBe(true);
    expect(projectPrivateHistory([user, diagnostic, assistant, card, realSystem])).toEqual([
        user, { ...assistant, replyTo: undefined }, card, realSystem,
    ]);
    expect(formatMessageForPrompt(diagnostic, '角色', '用户')).toBe('');
    expect(formatMessageWithTime(diagnostic, '角色', '用户', () => '12:00')).toBe('');
    expect(isMessageSemanticallyRelevant(diagnostic)).toBe(false);
    expect(isMessageSemanticallyRelevant(user)).toBe(true);
    expect(diagnostic.content).toBe(content);
});
