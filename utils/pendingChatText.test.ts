import { describe, expect, it } from 'vitest';
import type { Message } from '../types';
import { appendPendingChatText } from './pendingChatText';
const message = (id: number, charId = 'a', content = '晚安'): Message => ({ id, charId, role:'user', type:'text', content, timestamp:1000 });
describe('ordinary text display before storage completes', () => {
    it('shows consecutive pending bubbles in input order without modifying the actual history', () => {
        const history = [message(1)];
        const pending = [{message:message(-1000000,'a','第一条')}, {message:message(-1000001,'a','第二条')}];
        expect(appendPendingChatText(history,pending,'a').map(m=>m.id)).toEqual([1,-1000000,-1000001]);
        expect(history.map(m=>m.id)).toEqual([1]);
    });
    it('deduplicates only the exact saved ID, not repeated text', () => {
        const history = [message(1),message(2)];
        const pending = [{message:message(-1000000),savedId:2},{message:message(-1000001)}];
        expect(appendPendingChatText(history,pending,'a').map(m=>m.id)).toEqual([1,2,-1000001]);
    });
    it('does not show another character’s unsaved text or mutate the list', () => {
        const history = [message(3,'b')];
        expect(appendPendingChatText(history,[{message:message(-1000000)}],'b')).toBe(history);
        expect(appendPendingChatText(history,[{message:message(-1000000)}],null)).toBe(history);
    });
});
