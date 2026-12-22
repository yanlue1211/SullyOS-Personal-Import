import { it, expect, vi } from 'vitest';
import { enqueuePendingDiary, removePendingDiary } from './pendingDiary';

it('日记入队失败不返回假编号，旧队列保留，成功后只移除指定日记', () => {
    const key = 'os_pending_diary_writes';
    const old = localStorage.getItem(key);
    const entry = {kind:'notion' as const,charId:'a',charName:'A',title:'t',content:'c'};
    const warn = vi.spyOn(console,'warn').mockImplementation(()=>{});
    try {
        localStorage.setItem(key,'broken');
        expect(enqueuePendingDiary(entry)).toBeNull();
        expect(localStorage.getItem(key)).toBe('broken');
        localStorage.setItem(key,'[{"id":"old"}]');
        const fail = vi.spyOn(localStorage,'setItem').mockImplementationOnce(()=>{throw Error('quota');});
        try { expect(enqueuePendingDiary(entry)).toBeNull(); } finally { fail.mockRestore(); }
        const id = enqueuePendingDiary(entry);
        expect(id).toBeTruthy();
        removePendingDiary(id!);
        expect(localStorage.getItem(key)).toBe('[{"id":"old"}]');
        expect(warn).toHaveBeenCalledTimes(2);
    } finally {
        warn.mockRestore();
        if (old === null) localStorage.removeItem(key); else localStorage.setItem(key,old);
    }
});
