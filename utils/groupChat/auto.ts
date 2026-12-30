import {withMemberRest} from './restSettings';
import {groupRest} from './quiet';
import {resolveCharTimeZone} from '../timezone';
import type { useOS } from '../../context/OSContext';
import type { GroupProfile, CharacterProfile, Message } from '../../types';
import { DB } from '../db';
import { loadGroupRelationshipContext } from '../../features/interweave/request';
import { ContextBuilder } from '../context';
import { injectMemoryPalace } from '../memoryPalace/pipeline';
import { loadCharacterContextMessages } from '../chatContextRange';
import { buildMemberTimeline } from './timeline';
import { buildGroupHistoryBlock, buildEmojiContextStr } from './prompts';
import { buildGroupTopicContext } from './topicBoxes';
import { parseDirectorActions } from './parse';
import {
  groupApi,
  groupInteraction,
  groupRoster,
  mentions,
  privateForGroup,
} from './social';
import { restingForActivity } from '../characterRest';
import {
  notifyGroupMessagesSaved,
  runGroupRound,
  isGroupReplyActive,
} from './roundRegistry';
import { dispatchMemberActions } from './dispatch';
import { getProactiveUserActivity } from '../proactiveActivity';
import {
  unansweredPush,
  readLedger,
  writeLedger,
  noteView,
  pickVisit,
  reserve,
} from './visits';
import { viewingGroup } from './presence';
import { isRunnableAuxiliaryApi } from '../auxiliaryApi';
import { safeFetchJson, extractContent } from '../safeApi';
import { dialogueMaxTokens } from '../characterApi';
import { markAmsgStateDirty } from '../amsgStateSync';

type Session = Pick<
  ReturnType<typeof useOS>,
  | 'characters'
  | 'groups'
  | 'userProfile'
  | 'apiPresets'
  | 'apiConfig'
  | 'realtimeConfig'
  | 'isDataLoaded'
  | 'sysOperation'
  | 'addToast'
>;
const key = (group: GroupProfile) =>
  JSON.stringify([group.members, group.social, group.archivedThroughMessageId]);
const active = (os: Session, g: GroupProfile) =>
  os.isDataLoaded &&
  os.sysOperation.status === 'idle' &&
  document.visibilityState === 'visible' &&
  !viewingGroup(g.id) &&
  os.groups.some((x) => x.id === g.id && key(x) === key(g));
export async function automaticGroupTick(current: () => Session) {
  const os = current(),
    now = Date.now();
  if (
    document.visibilityState !== 'visible' ||
    !os.isDataLoaded ||
    os.sysOperation.status !== 'idle'
  )
    return;
  for (const g of os.groups) {
    if (!g.social?.enabled || g.social.cloud || isGroupReplyActive(g.id)) continue;
    const s = withMemberRest(g.social,os.characters.filter(c=>g.members.includes(c.id)));
    const run = async (abort: AbortController) => {
      const v = readLedger(g.id, now);
      const all = os.characters.filter((c) => g.members.includes(c.id)),
        awake: CharacterProfile[] = [];
      for (const c of all)
        if (!groupRest(s,c.id,now,resolveCharTimeZone(c)) && !(await restingForActivity(c, now, !!(s.memberQuiet?.[c.id]||s.quiet)))) awake.push(c);
      const history = (await DB.getRecentGroupMessagesWithCount(g.id, 150))
        .messages;
      const last = history.at(-1);
      const visit = pickVisit(
        s,
        v,
        awake.map((c) => c.id),
        now,
        mentions(last?.content || '', awake).map((c) => c.id),
      );
      if (!visit || !active(current(), g)) return;
      let concern = false;
      if (visit.kind === 'random' && s.concern && !v.concern) {
        for (const c of awake) {
          if (
            (v.last[c.id] || 0) > now - 10800000 ||
            s.privateLimits?.[c.id] === 0
          )
            continue;
          const [row] = await DB.getRecentMessagesByCharId(c.id, 1, true);
          if (unansweredPush(row, now, getProactiveUserActivity(c.id))) {
            visit.id = c.id;
            concern = true;
            break;
          }
        }
      }
      const actors = awake.filter((c) => !visit.id || c.id === visit.id);
      const api = groupApi(
        os.apiConfig,
        os.apiPresets,
        s,
        visit.id ? 'single' : 'auto',
        actors[0],
      );
      if (!isRunnableAuxiliaryApi(api)) return;
      const user = os.userProfile;
      const messages = history
        .filter((m) => m.id > (g.archivedThroughMessageId || 0))
        .slice(visit.id ? -80 : -150);
      const [emojis, categories] = await Promise.all([
        DB.getEmojis(),
        DB.getEmojiCategories(),
      ]);
      const historyBlock = buildGroupHistoryBlock(
        messages,
        all,
        emojis,
        user.name,
        0,
        { npcs: g.npcs, useVisionDescriptions: true },
      );
      const scene = ContextBuilder.buildGroupSharedScene(
        actors.map((c) => ({ ...c, mountedWorldbooks: [] })),
        user,
        messages,
        'group.groupChat',
      );
      const profiles: string[] = [];
      for (const c of actors) {
        const copy = { ...c, mountedWorldbooks: [] };
        await injectMemoryPalace(
          copy,
          messages.slice(-30).filter((m) => m.type === 'text'),
          undefined,
          user.name,
        );
        const { coreContext: core } =
          await ContextBuilder.buildCharacterContext({
            char: copy,
            user,
            scene: 'group.groupChat',
            includeDetailedMemories: true,
            groupOptions: {
              skipRelationships: true,
              skipUserProfile: true,
              skipWorldview: scene.worldviewIsShared,
              skipWorldbookIds: scene.sharedWorldbookIds,
            },
            timeOptions: {
              worldbookScene: 'group.groupChat',
              worldbookMessages: messages,
              conversational: true,
              includeUserClock: true,
            },
          });
        const priv = privateForGroup(
          await loadCharacterContextMessages(c),
          g,
          c.id,
          !!visit.id,
        );
        profiles.push(
          c.name +
            ' (ID ' +
            c.id +
            ')\n' +
            core +
            '\n仅此人知道的私聊背景：' +
            buildMemberTimeline({
              privateMsgs: priv,
              groupMsgs: [],
              cap: Math.max(1, priv.length),
              resolveSpeaker: () => c.name,
            }),
        );
      }
      await DB.refreshWorldbookDeletions();
      const relationshipContext = await loadGroupRelationshipContext(
        actors.map((c) => c.id),
      );
      const prompt = [
        groupInteraction,
        groupRoster(all),
        scene.text,
        buildGroupTopicContext(g),
        ...profiles,
        buildEmojiContextStr(
          emojis,
          categories,
          actors.map((c) => c.id),
        ),
      ].join('\n');
      const task =
        (concern
          ? '你此前发的主动消息还没收到回复。如果确实担心，可以随口问群友知不知道用户在忙什么，禁止公开私聊细节、催促或猜测，也可以不提。'
          : '') +
        '现在是自主看群，用户没有发送新的指令。群名「' +
        g.name +
        '」。仅允许这些角色发言：' +
        actors.map((c) => c.name + '=' + c.id).join('、') +
        '。可自行开话题或接别人的话，不需要围绕用户，也不用全员参与。无话就返回 []。只返回 JSON 数组 [{"charId":"角色ID","content":"一个短气泡"}]，同一人可多次出现，最多30条。允许 [[SEND_EMOJI: 完整名称]]，禁止私信、转账、工具及其他操作。';
      const payload = ContextBuilder.buildGroupWorldbookRequest<{
        role: string;
        content: any;
      }>({
        scene: 'group.groupChat',
        members: actors,
        user,
        history: historyBlock.messages || [],
        relationshipContext,
        render: (slots, rows) => [
          {
            role: 'system',
            content: slots.before + prompt + '\n' + slots.after,
          },
          ...rows,
          { role: 'user', content: task },
        ],
      });
      const fresh = async () =>
        !abort.signal.aborted &&
        active(current(), g) &&
        actors.every(c => {
          const latest=current().characters.find(x=>x.id===c.id);
          return latest && !groupRest(withMemberRest(g.social!,[latest]), c.id, Date.now(), resolveCharTimeZone(latest));
        }) &&
        (await DB.getGroups()).some(
          (x) => x.id === g.id && key(x) === key(g),
        ) &&
        (await DB.getRecentGroupMessagesWithCount(g.id, 1)).messages.at(-1)
          ?.id === last?.id;
      if (
        !(await fresh()) ||
        (concern && getProactiveUserActivity(actors[0].id) >= now)
      )
        return;
      const budget = readLedger(g.id);
      if (budget.day !== v.day) return;
      if (concern) budget.concern = true;
      reserve(budget, visit, Date.now());
      writeLedger(g.id, budget);
      const purpose = concern
        ? '主动消息未回 · 随机看群'
        : { director: '离开后导演', random: '随机看群', extra: '个人额外看群' }[
            visit.kind
          ];
      const data = await safeFetchJson(
        api.baseUrl.replace(/\/+$/, '') + '/chat/completions',
        {
          method: 'POST',
          signal: abort.signal,
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer ' + (api.apiKey || 'sk-none'),
          },
          body: JSON.stringify({
            model: api.model,
            temperature: api.temperature ?? 0.9,
            stream: false,
            max_tokens: dialogueMaxTokens(api),
            messages: payload,
          }),
        },
        0,
        120000,
        {
          appId: 'groupchat',
          appName: '群聊',
          purpose,
          charId: visit.id,
          charName: visit.id ? actors[0].name : undefined,
        },
      );
      if (
        !(await fresh()) ||
        (concern && getProactiveUserActivity(actors[0].id) >= now)
      )
        return;
      noteView(
        g.id,
        actors.map((c) => c.id),
        last?.id || 0,
      );
      const actions = parseDirectorActions(extractContent(data), actors)
        .filter(
          (a) =>
            actors.some((c) => c.id === a.charId) &&
            !/\[\[(?!SEND_EMOJI:)|\[html\]/i.test(a.content),
        )
        .slice(0, 30);
      if (!actions.length) return;
      await dispatchMemberActions(actions, {
        groupId: g.id,
        memberIds: actors.map((c) => c.id),
        characters: all,
        emojis,
        categories,
        addToast: os.addToast,
        refresh: () => notifyGroupMessagesSaved(g.id),
        userName: user.name,
        signal: abort.signal,
      });
      for (const char of all)
        markAmsgStateDirty(
          {
            char,
            userProfile: user,
            groups: os.groups,
            realtimeConfig: os.realtimeConfig,
          },
          'refresh',
        );
    };
    const ticket = async () => runGroupRound(g.id, run, false, () => {});
    const maybe = async () => {
      const v = readLedger(g.id, now);
      if (viewingGroup(g.id)) {
        v.nextD = now + (20 + Math.random() * 40) * 60000;
        v.nextR = now + (25 + Math.random() * 55) * 60000;
        writeLedger(g.id, v);
        return;
      }
      if (v.nextD > now && v.nextR > now) {
        writeLedger(g.id, v);
        return;
      }
      if (!pickVisit(s, v, g.members, now, [], () => 0)) return;
      if (
        v.director >= (s.director ?? 5) &&
        v.random >= (s.random ?? 3) &&
        !g.members.some((id) => (v.extra[id] || 0) < (s.extra?.[id] || 0))
      )
        return;
      await ticket();
    };
    if (navigator.locks)
      await navigator.locks.request(
        'group-social:' + g.id,
        { ifAvailable: true },
        (lock) => (lock ? maybe() : undefined),
      );
    else await maybe();
  }
}
