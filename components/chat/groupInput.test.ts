import { expect, it, vi } from 'vitest';
import { groupDraft } from '../../hooks/useChatDraft';
import { bindGroupInput, mentionQuery } from './groupInput';

it('keeps native IME edits intact, with immediate sends and idle suggestions only', () => {
    vi.useFakeTimers();
    const draft = groupDraft('test-native-group');
    draft.set('');
    const field = new EventTarget() as HTMLTextAreaElement;
    let value = '';
    let writes = 0;
    Object.defineProperty(field, 'value', {get: () => value, set: next => { writes++; value = next; }});
    const queries: string[] = [];
    const release = bindGroupInput(field, draft, query => { if (query) queries.push(query); });
    try {
        field.dispatchEvent(new Event('compositionstart'));
        for (const text of ['g', 'go', 'gou', '狗', '狗老', '狗老长了']) {
            value = text;
            draft.set(value);
            vi.advanceTimersByTime(500);
            expect(draft.read()).toBe(text);
        }
        expect(writes).toBe(0);
        expect(queries).toEqual([]);
        field.dispatchEvent(new Event('compositionend'));
        vi.advanceTimersByTime(250);
        expect(queries).toEqual(['狗老长了']);
        draft.set('');
        expect(field.value).toBe('');
        draft.set('@小丁 ');
        expect(field.value).toBe('@小丁 ');
        release();
        vi.advanceTimersByTime(500);
        expect(queries).toHaveLength(1);
        draft.set('');
        expect(field.value).toBe('@小丁 ');
    } finally {
        release();
        vi.useRealTimers();
    }
});

it('only changes the picker snapshot inside an active mention', () => {
    expect(mentionQuery('普通输入')).toBeNull();
    expect(mentionQuery('你好＠')).toBe('');
    expect(mentionQuery('你好@A')).toBe('a');
    expect(mentionQuery('你好@A ')).toBeNull();
});
