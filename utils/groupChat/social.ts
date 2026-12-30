import type {
  APIConfig,
  ApiPreset,
  CharacterProfile,
  GroupProfile,
  Message,
} from '../../types';
import { characterRemark } from '../characterRemark';
import { resolveDialogueApi } from '../characterApi';
import { isRunnableAuxiliaryApi } from '../auxiliaryApi';

export interface SocialSettings {
  quiet?: import('./quiet').Quiet;
  manualRestRevision?: Record<string,number>;
  memberQuiet?: Record<string,import('./quiet').Quiet>;
  cloud?: boolean;
  cloudAside?: boolean;
  cloudRevision?: string;
  cloudUntil?: number;
  whitebox?: 'qq'|'custom';
  enabled?: boolean;
  director?: number;
  random?: number;
  extra?: Record<string, number>;
  privateLimits?: Record<string, number>;
  preset?: string;
  singlePreset?: string;
  summaryPreset?: string;
  autoPreset?: string;
  personalApi?: boolean;
  concern?: boolean;
  qq?: boolean;
  follow?: boolean;
  chat?: boolean;
  moments?: boolean;
  world?: boolean;
  mute?: 'all' | 'mentions' | 'none';
}
export const groupAlias = (m: CharacterProfile) =>
  m.socialName?.trim() || m.name;
export const groupLabel = (m: CharacterProfile) =>
  characterRemark(m.description) || groupAlias(m);
export function groupApi(
  global: APIConfig,
  presets: ApiPreset[],
  s: SocialSettings = {},
  kind: 'director' | 'single' | 'summary' | 'auto' | 'arrange',
  member?: CharacterProfile,
) {
  const id =
    (kind === 'summary'
      ? s.summaryPreset
      : kind === 'auto'
        ? s.autoPreset
        : kind === 'single'
          ? s.singlePreset
          : '') || s.preset;
  if (kind === 'single' && member && s.personalApi)
    return resolveDialogueApi(global, member);
  if (!id)
    return kind === 'single' && member
      ? resolveDialogueApi(global, member)
      : global;
  const config = presets.find((p) => p.id === id)?.config;
  // Keep the global vision and audio settings but never borrow its LLM credentials.
  return config && isRunnableAuxiliaryApi(config)
    ? resolveDialogueApi(global, undefined, config)
    : { ...global, baseUrl: '', model: '', apiKey: '' };
}
export const groupInteraction =
  '以交织中自己知情的相处方式和真实经历理解彼此。成员之间可以直接接梗、拆台、互相提问、聊自己的近况，话题可交错或冷场。已有别人接住的问题不用逐个点评。尊重每人绑定的世界书和短句拆分。仅公开群消息是共同经历，私聊不向别人公开。不得代替用户说话。';
export function groupRoster(members: CharacterProfile[]) {
  return (
    '群内身份（用网名艾特）\n' +
    members.map((m) => m.name + ' → @' + groupAlias(m)).join('\n')
  );
}
export function mentions(content: string, members: CharacterProfile[]) {
  return members.filter((m) =>
    [m.name, groupAlias(m)].some((n) =>
      content
        .split(/[@＠]/u)
        .slice(1)
        .some(
          (t) =>
            t.startsWith(n) &&
            (!t[n.length] || /[\s，。？！、,:：!?]/.test(t[n.length])),
        ),
    ),
  );
}
export function recentForPrivate(
  messages: Message[],
  cap: number,
  now = Date.now(),
) {
  const count = [0, 0, 0],
    result: Message[] = [];
  for (let i = messages.length - 1; i >= 0 && result.length < cap; i--) {
    const m = messages[i],
      age = (now - m.timestamp) / 86400000;
    if (age >= 7) continue;
    const index = age < 1 ? 0 : age < 3 ? 1 : 2;
    if (++count[index] <= [cap, 30, 10][index]) result.push(m);
  }
  return result.reverse();
}
export function groupBudget(lines: string[], limit = 3000, singleGroup?: string) {
  const result: string[] = [];
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i].slice(0, 500);
    const ascii = line.match(/[\x00-\x7F]/g)?.length || 0;
    const cost = Math.ceil(ascii / 3 + (line.length - ascii) * 1.35) + 1;
    if (cost > limit) break;
    result.push(line);
    limit -= cost;
  }
  result.reverse();
  // Budget first, then abbreviate only generated prefixes. Never strip a line
  // inside the message body or drop the first retained date at the cutoff.
  if (singleGroup && !/[\r\n]/.test(singleGroup)) {
    let previous = '';
    const label = ' [群：' + singleGroup + '] ';
    return result.map(line => {
      const date = line.slice(1,11);
      if (!/^\[\d{4}-\d\d-\d\d \d\d:\d\d\]/.test(line) || !line.startsWith(label,18)) {
        previous = '';
        return line;
      }
      const compact = date === previous ? line.slice(0,18) + ' ' + line.slice(18 + label.length) : line;
      previous = date;
      return compact;
    }).join('\n');
  }
  return result.join('\n');
}
export function privateForGroup(
  messages: Message[],
  group: GroupProfile,
  member: string,
  single: boolean,
  now = Date.now(),
) {
  const cap =
    group.social?.privateLimits?.[member] ??
    group.memberTimelineCap ??
    (single ? 100 : 70);
  if (cap <= 0) return [];
  const limits = single ? [80, 30, 15, 5] : [50, 20, 10, 5],
    out: Message[] = [];
  // Input already follows each role's readable context window. All eligible
  // private messages (including activity cards) share the same member cap
  // and age bucket; never refill from outside that window.
  for (let i = messages.length - 1; i >= 0 && out.length < cap; i--) {
    const m = messages[i],
      age = (now - m.timestamp) / 3600000;
    if (
      m.groupId ||
      m.metadata?.proactiveHint || m.metadata?.hidden || m.metadata?.pending ||
      m.type === 'group_topic_card' ||
      age >= 168 ||
      m.type === 'secret_note'
    )
      continue;
    const bucket = age < 6 ? 0 : age < 24 ? 1 : age < 72 ? 2 : 3;
    if (limits[bucket] <= 0) continue;
    limits[bucket]--;
    out.push(m);
  }
  return out.reverse();
}
