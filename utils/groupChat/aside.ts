import {withMemberRest} from './restSettings';
import type { GroupProfile, CharacterProfile } from '../../types';
import { DB } from '../db';
import { groupUsage } from '../../features/moments/usage';
import { noteView, readLedger } from './visits';
import {
  runGroupRound,
  notifyGroupMessagesSaved,
  isGroupReplyActive,
} from './roundRegistry';
import { viewingGroup } from './presence';
import { groupInteraction } from './social';
import {groupRest} from './quiet';
import {resolveCharTimeZone} from '../timezone';
import {restingForActivity} from '../characterRest';
type Source = 'moments' | 'world' | 'chat';
export async function prepareAside(
  c: CharacterProfile,
  source: Source,
  groups?: GroupProfile[],
) {
  try {
    for (const g of groups ?? (await DB.getGroups())) {
      if (!g.members.includes(c.id) || !g.social?.enabled || !g.social[source] ||
          !((g.privateContextCap ?? 100) >= 1) || viewingGroup(g.id) || isGroupReplyActive(g.id)) continue;
      const social=withMemberRest(g.social,[c]);
      if(groupRest(social,c.id,Date.now(),resolveCharTimeZone(c))||await restingForActivity(c,Date.now(),!!(social.memberQuiet?.[c.id]||social.quiet)))continue;
      const v = readLedger(g.id);
      const last = (
        await DB.getRecentGroupMessagesWithCount(g.id, 1)
      ).messages.at(-1);
      const tip = last?.id || 0;
      if (
        source === 'chat' &&
        (!tip ||
          tip <= (v.seen[c.id] || 0) ||
          last?.charId === c.id ||
          Date.now() - (last?.timestamp || 0) > 86400000)
      )
        continue;
      const prompt =
        groupInteraction +
        '\n仅可选的附加动作：顺便看群「' +
        g.name +
        '」，通常只看。有合适的公开话题可用本人身份说一两句。绝不透露私聊、个人隐私或替其他人说话，保持原任务格式，群消息只写在' +
        (source === 'moments'
          ? ' JSON 额外字段 "groupReply":["短句"]'
          : '答案最末尾另起一行 <群聊发言>["短句"]</群聊发言>') +
        '，沉默就省略。';
      return { g, source, at: Date.now(), tip, id: c.id, name: c.name, zone: resolveCharTimeZone(c), legacyGroupQuiet:c.legacyGroupQuiet,restRevision:c.restRevision,restProfile:c.restProfile, prompt };
    }
  } catch {
    return;
  }
}
export function takeAside(raw: string) {
  const tag = /<群聊发言>([\s\S]*?)<\/群聊发言>/g;
  const clean = raw.replace(/<think>[\s\S]*?(?:<\/think>|$)/gi, '');
  const matches = [...clean.matchAll(tag)];
  let reply: unknown;
  if (matches.length === 1)
    try {
      reply = JSON.parse(matches[0][1]);
    } catch {}
  return {
    text: raw.replace(tag, '').replace(/<群聊发言>[\s\S]*$/, ''),
    reply,
  };
}
export function publicBubbles(value: unknown): string[] {
  if (
    !Array.isArray(value) ||
    value.length > 3 ||
    value.some(
      (s) =>
        typeof s !== 'string' ||
        !s.trim() ||
        s.length > 80 ||
        /[<>【】\[\]{}\r\n]/.test(s),
    )
  )
    return [];
  return value.map((s) => s.trim());
}
export async function commitAside(
  turn: Awaited<ReturnType<typeof prepareAside>>,
  value: unknown,
) {
  if (!turn) return;
  try {
    const { g, id, tip, source, name, at } = turn;
    const lines = publicBubbles(value);
    groupUsage({
      id: crypto.randomUUID(),
      role: name,
      at,
      endedAt: Date.now(),
      purpose:
        { chat: '私聊', moments: '朋友圈', world: '彼方' }[source] + '顺手看群',
      state: 'ok',
      shared: true,
      model: '共用请求',
      host: '',
    });
    if (!lines.length) {
      noteView(g.id, [id], tip);
      return;
    }
    await runGroupRound(
      g.id,
      async (abort) => {
        const current = (await DB.getGroups()).find((x) => x.id === g.id);
        if (
          !current?.social?.enabled ||
          !current.social[source] ||
          !current.members.includes(id) ||
          current.privateContextCap !== g.privateContextCap ||
          groupRest(withMemberRest(current.social,[turn]), id, Date.now(), turn.zone) ||
          current.members.join('\0') !== g.members.join('\0') ||
          current.archivedThroughMessageId !== g.archivedThroughMessageId ||
          viewingGroup(g.id)
        )
          return;
        if (
          ((await DB.getRecentGroupMessagesWithCount(g.id, 1)).messages.at(-1)
            ?.id || 0) !== tip
        )
          return;
        noteView(g.id, [id], tip);
        for (const content of lines) {
          if (abort.signal.aborted) break;
          await DB.saveMessage({
            groupId: g.id,
            charId: id,
            role: 'assistant',
            type: 'text',
            content,
          });
          await notifyGroupMessagesSaved(g.id);
        }
      },
      false,
      () => {},
    );
  } catch {
    /* A failed optional message must not retry the primary task. */
  }
}
