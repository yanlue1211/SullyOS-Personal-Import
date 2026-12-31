import type { Message } from '../types';
import { DB } from './db';
import { readSharedXhsNote, type ShareLink } from './xhsShareRead';
import { buildXhsNoteLink } from './xhsNoteLink';
import { extractXhsNoteLink } from './webpageExtractor';

export async function sendSharedXhsNote(share: {
    link: ShareLink;
    title: string;
    serverUrl?: string;
    charId: string;
    originalShareText: string;
    originalShareUrl?: string;
    prepare?: (note: any) => Promise<any>;
    metadata?: Message['metadata'];
}, addToast: (message: string, level: 'info') => void) {
    const {note: fetched, error} = await readSharedXhsNote(share.link, share.title, share.serverUrl);
    const note = share.prepare ? await share.prepare(fetched) : fetched;
    await DB.saveMessage({
        charId: share.charId, role: 'user', type: 'xhs_card',
        content: note.title || '小红书笔记',
        metadata: { ...share.metadata, xhsNote: note, originalShareText: share.originalShareText, originalShareUrl: share.originalShareUrl },
    });
    if (note.detailStatus === 'unavailable') {
        addToast(`未读到小红书笔记详情，${error}。已保留分享链接，可重新获取或查看原帖。`, 'info');
    }
    return note;
}

/** 手动补回原卡，不走发送、触发回复或刷新其他卡片的路径。 */
export async function retrySharedXhsNote(message: Message, serverUrl: string, prepare?: (note:any)=>Promise<any>) {
    const old = message.metadata?.xhsNote;
    if (!serverUrl || message.type !== 'xhs_card' || message.role !== 'user' || message.groupId
        || old?.detailStatus !== 'unavailable') return null;
    const link = extractXhsNoteLink(buildXhsNoteLink(old) || '');
    if (!link || link.noteId !== old.noteId) {
        return { error: '原卡缺少有效链接，请重新复制笔记分享文案。' };
    }
    const {note, error} = await readSharedXhsNote(link, old.title || '', serverUrl, '重新获取');
    if (note.detailStatus !== 'loaded') {
        return { error: `重新获取失败，${error}。原卡已保留。` };
    }
    try {
        const prepared=prepare?await prepare(note).catch(()=>note):note;
        const updated = await DB.fillSharedXhsNote(message, prepared);
        return updated ? { message: updated } : { error: '原卡已更新或删除，这次没有改动。' };
    } catch (error) {
        const cause = error instanceof DOMException && ['QuotaExceededError', 'AbortError', 'TransactionInactiveError'].includes(error.name)
            ? error.name : 'IndexedDB 写入失败';
        return { error: `已读到详情，但本机保存失败（${cause}）。原卡已保留。` };
    }
}
