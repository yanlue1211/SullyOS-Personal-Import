import type { CharacterProfile, Message } from '../../types';
import { isAmsgActiveDate } from '../../utils/amsgInteractionGuard';
import { DB, openDB } from '../../utils/db';
import { isPrivateDialogue, privatePendingMessages } from '../../utils/chatReadState';
import { acquireChatReply, isChatReplyActive } from '../../utils/chatReplyLock';
import { isAmsgInboxDelivering } from '../../utils/activeMsgRuntime';
import { getInstantChatPending } from '../../utils/amsgInstantChat';
import { restingForActivity } from '../../utils/characterRest';
import { nowInTimeZone, resolveCharTimeZone } from '../../utils/timezone';
import { getConfig, getRow, transaction } from './storage';
import { projectPost } from './permissions';
import { inQuietHours } from './sleep';
import type { Post, Participant } from './schema';
import type { ActivityTask } from './runtime';

const SOURCE = 'moments_contact';
const COOLDOWN = 60 * 60_000;
const busy = (id: string) => isAmsgActiveDate(id) || isAmsgInboxDelivering(id) || !!getInstantChatPending(id);

function latestContact(store: IDBObjectStore, id: string): Promise<Message | undefined> {
    return new Promise((resolve, reject) => {
        const req = store.index('charId_source').openCursor(IDBKeyRange.only([id, SOURCE]), 'prev');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => resolve(req.result?.value);
    });
}

/** Indexed reverse scan, no full history load. The same ID ordering as normal private history. */
async function state(store: IDBObjectStore, id: string, now: number) {
    const lastContact = await latestContact(store, id);
    return new Promise<{ lastId?: number; blocked: boolean; unansweredPostId?: string }>((resolve, reject) => {
        let lastId: number | undefined, seenUser = false, boundary = false;
        const req = store.index('charId').openCursor(IDBKeyRange.only(id), 'prev');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
            const cursor = req.result;
            if (!cursor) return resolve({ lastId, blocked: false, unansweredPostId: !seenUser ? lastContact?.metadata?.momentsContact?.postId : undefined });
            const m: Message = cursor.value;
            if (isPrivateDialogue(m) && m.role !== 'system') {
                lastId ??= m.id;
                if (m.role === 'user' && !m.metadata?.chatRecall) {
                    if (!lastContact || m.id > lastContact.id) seenUser = true;
                    if (!boundary && privatePendingMessages([m]).length) return resolve({ lastId, blocked: true });
                }
                if (m.role === 'assistant' && !m.metadata?.chatRecall &&
                    (m.metadata?.privateReply ?? (!m.metadata?.activeMsg2 && !m.metadata?.source && !m.metadata?.awayMessage))) boundary = true;
            }
            if (lastContact && now - lastContact.timestamp < COOLDOWN) return resolve({ lastId, blocked: true });
            if (boundary && (!lastContact || seenUser || m.id <= lastContact.id))
                return resolve({ lastId, blocked: false, unansweredPostId: !seenUser ? lastContact?.metadata?.momentsContact?.postId : undefined });
            cursor.continue();
        };
    });
}
export type ContactTurn = { charId: string; requestId: string; lastId?: number; postIds: string[]; until: number };
export async function prepareContact(task: ActivityTask, char: CharacterProfile): Promise<ContactTurn | undefined> {
    if (isChatReplyActive(char.id) || busy(char.id) ||
        inQuietHours(task.participant.habits, nowInTimeZone(resolveCharTimeZone(char)).getHours())) return;
    const fresh = task.posts.filter(p => task.review?.[p.id]?.firstView || task.review?.[p.id]?.newCommentIds.length);
    if (!fresh.length || await restingForActivity(char, Date.now())) return;
    // Contact may only be about material visible to both parties; do not invite disclosure of private posts/comments.
    const postIds = await transaction(async s => {
        const c = await getConfig(s);
        const ids: string[] = [];
        for (const p of fresh) {
            const raw = await getRow<Post>(p.id, s);
            const userView = raw && projectPost(c, 'user', raw);
            if (userView && p.comments.every(x => userView.comments.some(y => y.id === x.id))) ids.push(p.id);
        }
        return ids;
    });
    if (!postIds.length) return;
    const db = await openDB();
    const snapshot = await state(db.transaction('messages').objectStore('messages'), char.id, Date.now());
    if (snapshot.blocked) return;
    const eligible = postIds.filter(id => id !== snapshot.unansweredPostId);
    if (!eligible.length) return;
    return { charId: char.id, requestId: task.call.id, lastId: snapshot.lastId, postIds: eligible, until: task.call.until };
}

export function contactPrompt(turn: ContactTurn) {
    return '\n【朋友圈有感想找 user】当前没有待回复的私聊。如果这次实际浏览到的新动态或新评论让你真的想找 user 聊聊，可以主动开启私聊；不需要 user 先发消息，也不需要先评论。没有想聊的就省略，不必每轮联系。若想发，在原 JSON 中添加 privateContact：{"postId":"本轮实际浏览的动态ID","bubbles":["自然的短消息"]}（1–3条）。只可选以下动态：' +
        JSON.stringify(turn.postIds) + '。不假装回复 user 未发过的消息，不披露 user 无权看到的内容。';
}

export async function lockContact(turn: ContactTurn | undefined, value: any, browsed: Set<string>, char: CharacterProfile, requestId: string) {
    if (!turn || turn.charId !== char.id || turn.requestId !== requestId || turn.until < Date.now() ||
        !turn.postIds.includes(value?.postId) || !browsed.has(value.postId) ||
        !Array.isArray(value.bubbles) || value.bubbles.length < 1 || value.bubbles.length > 3 ||
        !value.bubbles.every((b: unknown) => typeof b === 'string' && !!b.trim() && b.length <= 2000) || busy(char.id)) return;
    const latest = await DB.getCharacter(char.id);
    if (!latest || await restingForActivity(latest, Date.now()) || busy(char.id)) return;
    const release = acquireChatReply(char.id);
    if (release) return { release, char: latest, postId: value.postId as string, bubbles: value.bubbles as string[] };
}

export async function saveContact(
    store: IDBObjectStore, turn: ContactTurn, contact: NonNullable<Awaited<ReturnType<typeof lockContact>>>, participant: Participant,
) {
    const now = Date.now();
    if (turn.until < now || busy(turn.charId) ||
        inQuietHours(participant.habits, nowInTimeZone(resolveCharTimeZone(contact.char), new Date(now)).getHours())) return false;
    const snapshot = await state(store, turn.charId, now);
    if (snapshot.blocked || snapshot.lastId !== turn.lastId || snapshot.unansweredPostId === contact.postId || busy(turn.charId)) return false;
    for (const [i, content] of contact.bubbles.entries()) {
        store.add({ charId: turn.charId, role: 'assistant', type: 'text', content: content.trim(), timestamp: now,
            metadata: { source: SOURCE, privateReply: false, momentsContact: { requestId: turn.requestId, postId: contact.postId },
                deliveryId: SOURCE + ':' + turn.requestId + ':' + i } } satisfies Omit<Message, 'id'>);
    }
    return true;
}
