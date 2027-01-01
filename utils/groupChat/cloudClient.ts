import {groupDialects} from './dialect';
import {snapshotMember, canReadPrivate} from './memberRecall';
import {withMemberRest} from './restSettings';
import type {
  APIConfig,
  ApiPreset,
  CharacterProfile,
  GroupProfile,
  UserProfile,
} from '../../types';
import { ActiveMsgClient as client } from '../activeMsgClient';
import { amsgStateNamespace, packStateValue } from '../amsgFirePack';
import { toCredentialValue } from '../amsgLlmCredentials';
import { receivedEvents, receiveCloudGroup } from './cloudReceive';
import { DB } from '../db';
import { ContextBuilder } from '../context';
import { loadGroupRelationshipContext } from '../../features/interweave/request';
import { loadCharacterContextMessages } from '../chatContextRange';
import { resolveCharTimeZone } from '../timezone';
import { dialogueMaxTokens } from '../characterApi';
import { buildGroupTopicContext } from './topicBoxes';
import { buildMemberTimeline } from './timeline';
import { messageLogText } from './format';
import {
  groupAlias,
  groupRoster,
  groupInteraction,
  groupApi,
  privateForGroup,
} from './social';
import {
  visitUuid,
  GROUP_JOB,
  GROUP_LINK,
  groupOwner,
  groupNS,
  updateLedger,
  type GroupSnapshot,
  type Lane,
} from './cloudProtocol';
import { readLedger, writeLedger, quota, type Ledger } from './visits';
import { viewingGroup } from './presence';
import { isGroupReplyActive } from './roundRegistry';

type Scope = {
  characters: CharacterProfile[];
  userProfile: UserProfile;
  apiConfig: APIConfig;
  apiPresets: ApiPreset[];
};
const week = 7 * 86400000;
const binding = (id: string) => 'group-worker-binding:' + id;
async function workerId() {
  const c = await client.getGlobalConfig();
  return c.workerUrl.replace(/\/+$/, '') + '|' + c.userId;
}
async function checkOwner(id: string) {
  if (localStorage.getItem(binding(id)) !== (await workerId()))
    throw Error('主动消息服务已切换，请先连接原 Worker 停止本群云端任务');
}
async function snapshot(
  g: GroupProfile,
  os: Scope,
  rev: string,
): Promise<GroupSnapshot> {
  const now = Date.now(),
    tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const all = os.characters.filter((c) => g.members.includes(c.id));
  const s=withMemberRest(g.social!,all);
  if (!all.length || all.length !== g.members.length)
    throw Error('请先检查群成员');
  const messages = (
    await DB.getRecentGroupMessagesWithCount(g.id, 150)
  ).messages.filter((m) => m.id > (g.archivedThroughMessageId || 0));
  const user = os.userProfile;
  const last = messages.at(-1);
  const history = messages
    .map(
      (m) =>
        (m.role === 'user'
          ? user.name
          : all.find((c) => c.id === m.charId)?.name || '群成员') +
        '：' +
        messageLogText(m).slice(0, 240),
    )
    .join('\n')
    .slice(-12000);
  const profiles = new Map<
    string,
    { core: string; single: string; director: string }
  >();
  const members: GroupSnapshot['members'] = [];
  await DB.refreshWorldbookDeletions();
  for (const c of all) {
    members.push({
      id: c.id,
      name: c.name,
      alias: groupAlias(c),
      dialects: groupDialects(g,c,os.apiConfig),
      tz: resolveCharTimeZone(c) || tz,
      wake: 0,
      restUntil: 0,
    });
    const { coreContext } = await ContextBuilder.buildCharacterContext({
      char: await snapshotMember(c,messages,user.name),
      user,
      scene: 'group.groupChat',
      deferCalendar:true,
      includeDetailedMemories: true,
      groupOptions: {
        skipRelationships: true,
        skipUserProfile: true,
        skipWorldview: false,
        skipWorldbookIds: new Set<string>(),
      },
      timeOptions: {
        worldbookScene: 'group.groupChat',
        worldbookMessages: messages,
        conversational: true,
        includeUserClock: false,
      },
    });
    const rows =
      !canReadPrivate(g,c.id)
        ? []
        : await loadCharacterContextMessages(c);
    const timeline = (single: boolean) => {
      const priv = privateForGroup(rows, g, c.id, single, now);
      return priv.length
        ? '\n仅本人知道的私聊背景，严禁公开：' +
            buildMemberTimeline({
              single,
              privateMsgs: priv,
              groupMsgs: [],
              cap: priv.length,
              resolveSpeaker: () => c.name,
            })
        : '';
    };
    profiles.set(c.id, {
      core: c.name + ' (ID ' + c.id + ')\n' + coreContext,
      single: timeline(true),
      director: timeline(false),
    });
  }
  const render = async (actors: CharacterProfile[], single: boolean) => {
    const scene = ContextBuilder.buildGroupSharedScene(
      actors.map((c) => ({ ...c, mountedWorldbooks: [] })),
      user,
      messages,
      'group.groupChat',
    );
    const prompt = [
      groupInteraction,
      groupRoster(all),
      scene.text,
      buildGroupTopicContext(g),
      ...actors.map((c) => {
        const p = profiles.get(c.id)!;
        return p.core + (single ? p.single : p.director);
      }),
    ].join('\n');
    const result = ContextBuilder.buildGroupWorldbookRequest<{
      role: string;
      content: string;
    }>({
      members: actors,
      user,
      history: [],
      scene: 'group.groupChat',
      scanMessages: messages.map((m) => ({
        role: m.role,
        content: messageLogText(m),
      })),
      relationshipContext: await loadGroupRelationshipContext(
        actors.map((c) => c.id), {performers:actors},
      ),
      render: (slots) => [
        { role: 'system', content: slots.before + prompt + '\n' + slots.after },
      ],
    });
    return result.map((m) => m.content).join('\n');
  };
  const singles: Record<string, string> = {};
  for (const c of all)
    if (quota(s.random, 3) || quota(s.extra?.[c.id]))
      singles[c.id] = await render([c], true);
  const director = quota(s.director, 5) ? await render(all, false) : '';
  return {
    id: g.id,
    rev,
    name: g.name,
    tz,
    expires: now + week,
    itinerary:await (await import('../../features/itinerary/store')).forCloud(all.filter(c=>c.timeAwarenessEnabled!==false).map(c=>c.id),true),
    members,
    initial: readLedger(g.id),
    archived: g.archivedThroughMessageId || 0,
    limits: {
      enabled: true,
      quiet: s.quiet,
      memberQuiet: s.memberQuiet,
      cloudAside: s.cloudAside,
      follow: s.follow,
      concern: s.concern,
      privateLimits: s.privateLimits,
      director: s.director,
      random: s.random,
      extra: s.extra,
    },
    director,
    singles,
    history,
    covered: [
      ...new Set<string>([
        ...receivedEvents(g.id).map((k) => k.slice(2)),
        ...messages.map((m) => m.metadata?.cloudGroupEvent).filter(Boolean),
      ]),
    ],
    tip: String(last?.metadata?.cloudGroupEvent || last?.id || 0),
    lastAt: last?.timestamp || 0,
    lastBy: last?.role === 'user' ? 'user' : last?.charId || '',
  };
}
const write = (ns: string, key: string, value: string) =>
  client.writeClientStateValue(ns, key, value);
const read = (ns: string, key: string) => client.readClientStateValue(ns, key);
const restSnapshots = new Map<string,string>();
const restKey = (g:GroupProfile,os:Scope) => JSON.stringify(os.characters
  .filter(c=>g.members.includes(c.id)&&c.restRevision).map(c=>[c.id,c.restRevision]));
const refreshedTip = new Map<string, number>();
const seenPresence = new Map<string, boolean>();
const pullAt = new Map<string, number>();
async function receiveRecent(g: GroupProfile) {
  const rows = await client.readGroupEvents(g.id);
  const seen = new Set(receivedEvents(g.id));
  const events = rows
    .filter((r) => r.key.startsWith('e:') && !seen.has(r.key))
    .map((r) => JSON.parse(r.value))
    .sort((a, b) => a.at - b.at);
  for (const e of events) {
    if (e.rev !== g.social?.cloudRevision || e.groupId !== g.id) continue;
    await receiveCloudGroup(e);
  }
}
const refreshAt = new Map<string, number>();
const locks = new Set<string>();
async function syncBudget(id: string) {
  const raw = await read(groupNS(id), 'ledger');
  if (raw) {
    const remote = JSON.parse(raw) as Ledger;
    const local = readLedger(id);
    if (local.day === remote.day) {
      updateLedger(local, remote);
      local.nextD = remote.nextD;
      local.nextR = remote.nextR;
      writeLedger(id, local);
    }
  }
}
async function cancelOld(g: GroupProfile) {
  const rev = g.social?.cloudRevision;
  if (!rev) return;
  const jobs = await client.listRemoteTasksForChar(groupOwner(g.id));
  await Promise.allSettled(
    jobs
      .filter(
        (t) =>
          t.messageSubtype === 'job' && t.uuid.startsWith(rev.slice(0, 24)),
      )
      .map((t) => client.cancelTask(t.uuid)),
  );
}
export async function stopCloud(g: GroupProfile) {
  if (!g.social?.cloudRevision) return;
  await checkOwner(g.id);
  const ns = groupNS(g.id);
  await write(ns, 'active', 'off');
  await cancelOld(g).catch(() => {});
  await receiveRecent(g);
  await syncBudget(g.id);
  await client.clearClientStateValue(ns, 'snapshot:' + g.social.cloudRevision);
  const ids = JSON.parse(
    localStorage.getItem('group-credentials:' + g.id) || '[]',
  );
  if (ids.length) await client.deleteLlmCredentials({ credIds: ids });
  localStorage.removeItem('group-credentials:' + g.id);
}
export async function configureCloud(
  before: GroupProfile,
  g: GroupProfile,
  os: Scope,
) {
  const s = g.social!;
  if (!s.enabled || !s.cloud) {
    await stopCloud(before);
    return {
      ...s,
      cloud: false,
      cloudRevision: undefined,
      cloudUntil: undefined,
    };
  }
  if (before.social?.cloudRevision) {
    await checkOwner(g.id);
    await receiveRecent(before);
    await syncBudget(g.id);
  }
  const probe = await client.probeWorkerVersion({ timeoutMs: 8000 });
  if (!['current', 'ahead'].includes(probe.state))
    throw Error('请先在主动消息 2.0 更新 Worker 至 2026-12-30.3 或更新版');
  const cron = await client.getCronTriggerState({ timeoutMs: 5000 });
  if (cron?.supported && !cron.enabled)
    throw Error('请先开启主动消息 2.0 定时触发器');
  const rev = crypto.randomUUID(),
    ns = groupNS(g.id);
  const snap = await snapshot(g, os, rev);
  const routes: { lane: Lane; allowed: string[]; api: APIConfig }[] = [];
  if (snap.director)
    routes.push({
      lane: 'director',
      allowed: [],
      api: groupApi(os.apiConfig, os.apiPresets, s, 'auto'),
    });
  for (const c of os.characters.filter((c) => snap.singles[c.id])) {
    const api = groupApi(os.apiConfig, os.apiPresets, s, 'single', c);
    const found = routes.find(
      (x) =>
        x.lane === 'single' &&
        x.api.baseUrl === api.baseUrl &&
        x.api.model === api.model &&
        x.api.apiKey === api.apiKey &&
        x.api.apiType === api.apiType &&
        x.api.temperature === api.temperature &&
        dialogueMaxTokens(x.api) === dialogueMaxTokens(api),
    );
    if (found) found.allowed.push(c.id);
    else routes.push({ lane: 'single', allowed: [c.id], api });
  }
  if (routes.some((x) => !toCredentialValue(x.api)))
    throw Error('群聊接口或密钥不完整，请检查导演和单人 API');
  const owner = groupOwner(g.id);
  const ids: string[] = [];
  const target = await workerId();
  const staged: string[] = [];
  await write(ns, 'stage:' + rev, String(Date.now() + 10 * 60000));
  try {
    for (const [chain, { lane, allowed, api }] of routes.entries()) {
      const uuid = visitUuid(rev, chain, 0),
        credId = 'group:' + rev + '/' + chain;
      ids.push(credId);
      const task = await client.scheduleBackgroundJob({
        kind: GROUP_JOB,
        uuid,
        charId: owner,
        charName: g.name,
        jobId: uuid,
        jobKey: 'group:' + uuid,
        jobInput: { rev },
        metadata: { groupId: g.id, rev, chain, lane, allowed },
        credRow: { credId, value: toCredentialValue(api)! },
        temperature: api.temperature,
        maxTokens: dialogueMaxTokens(api),
      });
      staged.push(task.uuid);
    }
    if (target !== (await workerId()))
      throw Error('主动消息服务已切换，请重新保存');
    await write(
      ns,
      'snapshot:' + rev,
      await packStateValue(JSON.stringify(snap)),
    );
    for (const c of snap.members)
      if (s.cloudAside || s.concern)
        await write(
          amsgStateNamespace(c.id),
          GROUP_LINK,
          JSON.stringify({ id: g.id, rev }),
        );
    await write(ns, 'presence', String(Date.now() + 150000));
    await write(ns, 'active', rev);
    seenPresence.delete(g.id);
    refreshedTip.set(g.id, Number(snap.tip));
    restSnapshots.set(g.id,restKey(g,os));
  } catch (error) {
    await Promise.allSettled(staged.map((id) => client.cancelTask(id)));
    if (ids.length)
      await client.deleteLlmCredentials({ credIds: ids }).catch(() => {});
    throw error;
  }
  const old = before.social?.cloudRevision;
  const prev = JSON.parse(
    localStorage.getItem('group-credentials:' + g.id) || '[]',
  );
  localStorage.setItem('group-credentials:' + g.id, JSON.stringify(ids));
  localStorage.setItem(binding(g.id), target);
  if (old) await cancelOld(before).catch(() => {});
  if (old)
    await client.clearClientStateValue(ns, 'snapshot:' + old).catch(() => {});
  if (prev.length)
    await client.deleteLlmCredentials({ credIds: prev }).catch(() => {});
  refreshAt.set(g.id, Date.now());
  return { ...s, cloudRevision: rev, cloudUntil: snap.expires };
}
export async function syncCloud(g: GroupProfile, os: Scope, forceRefresh = false) {
  let dirty=forceRefresh;
  const rev = g.social?.cloudRevision;
  if (!g.social?.enabled || !g.social.cloud || !rev || locks.has(g.id)) return;
  locks.add(g.id);
  try {
    await checkOwner(g.id);
    const ns = groupNS(g.id);
    if ((await read(ns, 'active')) !== rev) return;
    const watching = viewingGroup(g.id) || isGroupReplyActive(g.id);
    if (watching || seenPresence.get(g.id) !== false)
      await write(ns, 'presence', String(watching ? Date.now() + 150000 : 0));
    seenPresence.set(g.id, watching);
    if (Date.now() - (pullAt.get(g.id) || 0) > 55000) {
      await receiveRecent(g);
      pullAt.set(g.id, Date.now());
    }
    const last =
      (await DB.getRecentGroupMessagesWithCount(g.id, 1)).messages.at(-1)?.id ||
      0;
    const revision=restKey(g,os);
    const restChanged=revision!==(restSnapshots.get(g.id)??'[]');
    dirty = dirty || restChanged || refreshedTip.get(g.id) !== last;
    if (
      dirty && !forceRefresh && !restChanged &&
      watching &&
      refreshAt.has(g.id) &&
      Date.now() - (refreshAt.get(g.id) || 0) < 15 * 60000
    )
      return;

    if (Date.now() - (refreshAt.get(g.id) || 0) > 15 * 60000 || dirty) {
      await syncBudget(g.id);
      const snap = await snapshot(g, os, rev);
      if ((await read(ns, 'active')) !== rev) return;
      await write(
        ns,
        'snapshot:' + rev,
        await packStateValue(JSON.stringify(snap)),
      );
      refreshedTip.set(g.id, last);
      restSnapshots.set(g.id,revision);
      refreshAt.set(g.id, Date.now());
      return true;
    }
  } finally {
    locks.delete(g.id);
  }
}
