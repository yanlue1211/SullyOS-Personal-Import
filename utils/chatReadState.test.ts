import { expect, it } from 'vitest';
import type { Message } from '../types';
import { chatRecallNote, isUnreadRecall, privatePendingMessages, privateReadWindowMinutes } from './chatReadState';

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
