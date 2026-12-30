import type { CharacterProfile, GroupProfile, Message } from '../../types';
import { loadCharacterContextMessages } from '../chatContextRange';
import { injectMemoryPalace } from '../memoryPalace/pipeline';
import { MemoryNodeDB } from '../memoryPalace/db';
import { bm25Search } from '../memoryPalace/bm25';
import { expandAndFormat } from '../memoryPalace/formatter';
import { resolveRecentMemoryRecall } from '../memoryPalace/recentRecall';
import { privateForGroup } from './social';
import { messageLogText } from './format';

export const canReadPrivate = (g: GroupProfile, id: string) =>
    (g.social?.privateLimits?.[id] ?? g.memberTimelineCap ?? 1) > 0;

function fresh(c: CharacterProfile): CharacterProfile {
    return { ...c, mountedWorldbooks: [], memoryPalaceInjection: '', roomPlatesInjection: '' };
}

function textRows(rows: Message[]) {
    return rows.filter(m => (!m.type || m.type === 'text') && m.role !== 'system'
        && !m.metadata?.proactiveHint && !m.metadata?.hidden && !m.metadata?.pending)
        .map(m => ({...m, content: messageLogText(m).trim()}))
        .filter(m=>m.content && m.content !== '[媒体]');
}

export async function localMember(c: CharacterProfile, g: GroupProfile, messages: Message[],
    roster: CharacterProfile[], user: string, single: boolean) {
    const member = fresh(c);
    const priv = canReadPrivate(g,c.id)
        ? privateForGroup(await loadCharacterContextMessages(c), g, c.id, single) : [];
    const thread = textRows(messages.slice(-30)).map(m=>m.role==='user' || m.charId===c.id ? m :
        {...m,content:(roster.find(a=>a.id===m.charId)?.name || '群成员')+'：'+m.content});
    // Public conversation drives recall. Only an individual visit can add private cues.
    const background = single ? textRows(priv).slice(-6) : [];
    const hint = thread.length && background.length ? '仅本人私聊背景：'+background.map(m=>
        (m.role==='user'?user:c.name)+'：'+m.content.slice(0,100)).join('\n').slice(-480) : undefined;
    await injectMemoryPalace(member, thread.length ? thread : background, hint, user,
        {entryPoint:'chat_app',readOnly:true});
    return {member,priv};
}

// One snapshot serves both modes. Never upload the index or run paid embeddings on a timer.
export async function snapshotMember(c: CharacterProfile, messages: Message[], user: string) {
    const member = fresh(c);
    if (!member.memoryPalaceEnabled) return member;
    const query = textRows(messages.slice(-30)).slice(-8).map(m=>m.content).join('\n').slice(-600);
    try {
        const nodes = query ? (await MemoryNodeDB.getByCharId(c.id))
            .filter(n=>n.charId===c.id && n.embedded && !n.archived) : [];
        const hits = bm25Search(query,nodes,5).filter(r=>r.score>0).map(({node,score})=>({
            node, similarity:0, bm25Score:score, roomScore:score, finalScore:score,
        }));
        member.memoryPalaceInjection = await expandAndFormat(hits,c.id,[],user,5,
            { readOnly:true, recentRecall:resolveRecentMemoryRecall(c.recentMemoryRecall) });
    } catch (error) {
        console.warn('[group] 本次快照未能读取成员记忆',c.id,error);
    }
    return member;
}
