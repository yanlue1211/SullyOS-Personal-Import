import type { DiaryEntry } from '../types';

// 页面卸载后仍在等待的日记由本次网页会话持有，不保存日记内容或 API 配置。
const active = new Set<string>();
type Listener = (saved?: DiaryEntry) => void;
const listeners = new Set<Listener>();
export function subscribeJournalExchange(listener: Listener) {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
}
export const isJournalWriting = (id?: string) => !!id && active.has(id);

export function beginJournalExchange(id: string) {
    if (active.has(id)) return;
    active.add(id);
    listeners.forEach(listener => listener());
    let finished = false;
    return (saved?: DiaryEntry) => {
        if (finished) return;
        finished = true;
        active.delete(id);
        listeners.forEach(listener => listener(saved));
    };
}

// 只交接这一轮写入的字段。保留重新进入编辑器后用户挪动的贴纸、信纸和正文。
export function mergeJournalReply(open: DiaryEntry | null, saved: DiaryEntry): DiaryEntry | null {
    if (!open || open.id !== saved.id || open.charId !== saved.charId) return open;
    return {
        ...open,
        charPage: saved.charPage,
        chatCardMessageId: saved.chatCardMessageId,
        isArchived: open.isArchived || saved.isArchived,
    };
}
