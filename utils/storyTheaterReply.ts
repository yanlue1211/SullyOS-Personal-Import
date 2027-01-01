import {unlink as unlinkAnyu} from '../features/anyu/rollback';
import {prepareRefold,sceneDelivery} from '../features/starwish/sceneReroll';
import type { CharacterProfile, Message } from '../types';
import { collectStoryRelatedMessageIds, type StoryMirrorScope } from './storyTheaterMirrors';
import { openDB } from './db';
import { loadCharacterContextMessages } from './chatContextRange';

/** 每轮独立。只合并实际携带的相同卡片，私聊原文和召回输入保持原样。 */
export function storyGroupTopics() {
    const topics = new Map<string, { groupId: string; names: Set<string>; body: string }>();
    return {
        collect(name: string, messages: Message[]) {
            return messages.filter(message => {
                const box = message.metadata?.groupTopicBox;
                if (message.type !== 'group_topic_card' || !box?.groupId || !box.id || !message.content) return true;
                const key = JSON.stringify([box.groupId, box.id, message.content]);
                let item = topics.get(key);
                if (!item) {
                    const body = message.content.replace(/<scene_header\b[^>]*>[\s\S]*?<\/scene_header\s*>/gi, '')
                        .replace(/data:\S+/gi, '[媒体]').replace(/blobref:\S+/gi, '[媒体]').trim();
                    item = { groupId: box.groupId, names: new Set<string>(), body };
                    topics.set(key, item);
                }
                item.names.add(name);
                return false;
            });
        },
        get hasTopics() { return topics.size > 0; },
        render(actors: readonly Pick<CharacterProfile, 'id' | 'name'>[] = [],
               groups: readonly { id: string; members: string[] }[] = []) {
            if (!topics.size) return '';
            // 公共话题的知情范围不随个人私聊窗口滚动。群档缺失时保留实际携带者。
            const sections = Array.from(topics.values(), ({groupId, names, body}) => {
                const group = groups.find(g => g.id === groupId);
                const known = new Set(actors.filter(a => group?.members.includes(a.id)).map(a => a.name));
                names.forEach(name => known.add(name));
                return '【群聊话题盒，仅以下角色知情：' + Array.from(known).join('、') + '】\n' + body;
            });
            return '### 群聊公共记忆（独立于个人私聊，按各盒名单知情）\n' + sections.join('\n\n');
        },
    };
}

/** 本剧情原文已有独立历史槽位，角色镜像不得重复注入或带回待重写回复。 */
export async function loadStoryActorContext(char: CharacterProfile, theaterId: string, limit?: number): Promise<Message[]> {
    if (limit !== undefined && limit <= 0) return [];
    const messages = await loadCharacterContextMessages(char);
    const visible = messages.filter(message => !(message.metadata?.source === 'story_theater_memory' && message.metadata?.theaterId === theaterId));
    return limit === undefined ? visible : visible.slice(-limit);
}

export const STORY_REROLL_INSTRUCTION = '本轮是重新生成：从同一处故事落点重新写这一轮，换一个合理的切入角度、对白和细节展开；保留已确立的事实和用户输入，不把这次操作写进故事，不把尚未发生的旧版本当作既定经历。';

/** 成功后一次事务替换正文和镜像；失败/并发编辑时保留原文，不先删后写。 */
export async function replaceStoryTheaterReply(original: Message, content: string, metadata: Record<string, unknown>, rows: Message[], entry: StoryMirrorScope): Promise<void> {
    if(!content.trim())throw Error('重写内容为空，已保留原回复');
    const fold=await prepareRefold(original,rows);
    const ids = collectStoryRelatedMessageIds([original], entry);
    const db = await openDB();
    return new Promise((resolve, reject) => {
        const transaction = db.transaction(fold||original.metadata?.anyuOwner?['messages','assets']:['messages'], 'readwrite');
        const store = transaction.objectStore('messages');
        let failure: Error | undefined;
        transaction.oncomplete = () => {
            if(fold&&typeof window!=='undefined')for(const type of ['starwish-updated','workroom-history-updated'])window.dispatchEvent(new CustomEvent(type,{detail:{charId:fold.charId}}));
            resolve();
        };
        fold?.apply(transaction,error=>{failure=error;transaction.abort()});
        transaction.onerror = () => reject(transaction.error);
        transaction.onabort = () => reject(failure || transaction.error || new Error('重写保存失败，原回复已保留'));
        for (const id of ids) {
            const request = store.get(id);
            request.onsuccess = () => {
                const current = request.result as Message | undefined;
                if (!current || current.content !== original.content || current.metadata?.theaterArchived || (id===original.id&&sceneDelivery(current)!==sceneDelivery(original))) {
                    failure = new Error('这条回复已被修改或删除，请刷新后重试');
                    transaction.abort();
                    return;
                }
                if(id===original.id&&original.metadata?.anyuOwner)unlinkAnyu(transaction,[current]);
                store.put({ ...current, content, metadata: { ...current.metadata, ...(id === original.id ? metadata : {}), sceneWishAction:undefined,sceneWishHandled:undefined } });
            };
        }
    });
}

/** The current scene must supply the newest user query, ahead of older shared chat. */
export function buildStoryActorRecallMessages(carried: Message[], scene: Message[]): Message[] {
    const latest = scene.slice(-9);
    const sceneIds = new Set(latest.map(message => message.id));
    return [...carried.filter(message => !sceneIds.has(message.id)), ...latest];
}
