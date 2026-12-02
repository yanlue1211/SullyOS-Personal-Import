import { openDB } from './db';
import type { Message } from '../types';

export type RecordOwner = { id: string; group?: boolean };
const belongs = (m: Message, owner: RecordOwner) => owner.group ? m.groupId === owner.id : m.charId === owner.id && !m.groupId;
export async function readChatRecordPage(owner: RecordOwner, beforeId?: number) {
    const db = await openDB();
    return new Promise<{ messages: Message[]; hasMore: boolean }>((resolve, reject) => {
        const tx = db.transaction('messages');
        const req = tx.objectStore('messages').index(owner.group ? 'groupId' : 'charId').openCursor(IDBKeyRange.only(owner.id), 'prev');
        const messages: Message[] = [];
        req.onsuccess = () => {
            const cursor = req.result;
            if (!cursor) { resolve({ messages: messages.reverse(), hasMore: false }); return; }
            const id = Number(cursor.primaryKey);
            if (beforeId !== undefined && id >= beforeId) {
                if (id > beforeId) cursor.continuePrimaryKey(owner.id, beforeId); else cursor.continue();
                return;
            }
            const message = cursor.value as Message;
            if (belongs(message, owner)) {
                if (messages.length === 50) { resolve({ messages: messages.reverse(), hasMore: true }); return; }
                // Read-only plain text: never execute historical HTML or load media previews.
                messages.push({ ...message, id });
            }
            cursor.continue();
        };
        req.onerror = () => reject(req.error);
        tx.onabort = () => reject(tx.error || new Error('记录读取中断'));
    });
}
export async function countChatRecords(owner: RecordOwner): Promise<number> {
    const db = await openDB();
    return new Promise((resolve, reject) => {
        const req = db.transaction('messages').objectStore('messages').index(owner.group ? 'groupId' : 'charId').openCursor(IDBKeyRange.only(owner.id));
        let count = 0;
        req.onsuccess = () => { const cursor = req.result; if (!cursor) { resolve(count); return; } if (belongs(cursor.value, owner)) count++; cursor.continue(); };
        req.onerror = () => reject(req.error);
    });
}
export function parseChatRecordText(text: string): Array<Pick<Message, 'role' | 'content' | 'timestamp' | 'type'>> {
    const input = text.replace(/^\uFEFF/, '').trim();
    const pattern = /^\[(\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2})\] (User|AI): /gm;
    const headers = [...input.matchAll(pattern)];
    if (!headers.length || headers[0].index !== 0) throw new Error('请选择本应用导出的聊天记录 TXT 文件');
    return headers.map((h, i) => {
        const timestamp = new Date(h[1].replace(' ', 'T')).getTime();
        const date = new Date(timestamp);
        const local = `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')} ${String(date.getHours()).padStart(2,'0')}:${String(date.getMinutes()).padStart(2,'0')}:${String(date.getSeconds()).padStart(2,'0')}`;
        if (!Number.isFinite(timestamp) || local !== h[1]) throw new Error('记录中存在无效时间');
        return { role: h[2] === 'User' ? 'user' : 'assistant', type: 'text', timestamp,
            content: input.slice(h.index! + h[0].length, headers[i + 1]?.index ?? input.length).trimEnd() };
    });
}
export function chatRecordPreviewText(message: Message): string {
    if (message.type === 'audio') return `[真实语音] ${message.metadata?.audioDescription || '尚未识别'}`;
    if (message.type === 'voice') return `[语音] ${message.content || ''}`;
    if (['image', 'emoji'].includes(message.type) || /^(?:blobref:|data:|blob:)/i.test(message.content || '')) return '[图片 / 附件]';
    return message.content || '';
}
export async function importChatRecordText(owner: RecordOwner, text: string) {
    if (!owner.id.trim()) throw new Error('请选择要导入的角色或群聊');
    const messages = parseChatRecordText(text);
    const db = await openDB();
    await new Promise<void>((resolve, reject) => {
        const ownerStore = owner.group ? 'groups' : 'characters';
        const tx = db.transaction(['messages', ownerStore], 'readwrite');
        let failure: Error | undefined;
        tx.oncomplete = () => resolve();
        tx.onerror = tx.onabort = () => reject(failure || tx.error || new Error('导入失败，原记录保留'));
        const request = tx.objectStore(ownerStore).get(owner.id);
        request.onsuccess = () => {
            if (!request.result) { failure = new Error('角色或群聊已删除，已取消导入'); tx.abort(); return; }
            try {
                for (const m of messages) tx.objectStore('messages').add({ ...m, charId: owner.id, ...(owner.group ? { groupId: owner.id } : {}) });
            } catch (error) { failure = error instanceof Error ? error : new Error('导入失败'); tx.abort(); }
        };
    });
    return messages.length;
}

/** Keep the existing chronological TXT contract, even for backfilled IDs. */
export async function exportChatRecordText(owner: RecordOwner): Promise<string> {
    const { formatChatTextExport } = await import('./chatTextExport');
    const records: Message[] = [];
    let before: number | undefined;
    for (;;) {
        const page = await readChatRecordPage(owner, before);
        records.unshift(...page.messages);
        if (!page.hasMore || !page.messages.length) break;
        before = page.messages[0].id;
    }
    return formatChatTextExport(records, owner.group ? { groupId: owner.id } : undefined);
}
