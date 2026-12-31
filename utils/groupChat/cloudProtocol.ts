import { isGroupVisual } from './visual';
import {dialectBubble,repairVoiceJson} from './dialectWire';
import type { Ledger } from './visits';
import type { SocialSettings } from './social';
export const GROUP_JOB = 'group-visits-v1';
export const GROUP_LINK = 'group-link-v1';
export const groupNS = (id: string) => 'amsg:group:' + id;
export const groupOwner = (id: string) => 'group-' + id;
export type Lane = 'director' | 'single';
export type Bubble = { charId: string; content: string };
export type Member = {
  id: string;
  name: string;
  alias: string;
  tz: string;
  dialects?: string[];
  wake: number;
  restFrom?: number;
  predictedUntil?: number;
  restUntil: number;
};
export type GroupSnapshot = {
  itinerary?:import('../../features/itinerary/model').Plan;
  id: string;
  rev: string;
  name: string;
  tz: string;
  expires: number;
  members: Member[];
  limits: SocialSettings;
  initial: Ledger;
  archived: number;
  director: string;
  singles: Record<string, string>;
  history: string;
  covered: string[];
  tip: string;
  lastBy: string;
  lastAt: number;
};
export type CloudEvent = {
  id: string;
  groupId: string;
  rev: string;
  at: number;
  archived: number;
  bubbles: Bubble[];
  actors: string[];
  kind: 'director' | 'random' | 'extra' | 'instant' | 'proactive';
  model?: string;
  input?: number;
  output?: number;
  cached?: number;
  ledger?: Ledger;
};
export function parseBubbles(
  value: unknown,
  allowed: string[],
  single = false,
  allowVoice?: (id:string, dialect:string)=>boolean,
): Bubble[] {
  if (!Array.isArray(value) || value.length > (single ? 3 : 30)) return [];
  const out: Bubble[] = [];
  for (const item of value) {
    const charId = single ? allowed[0] : item?.charId;
    const content = single ? item : item?.content;
    if (allowVoice && allowed.includes(charId) && typeof content==='string' && content.length<=120) {
      const match=dialectBubble(content);
      if(match && allowVoice(charId,match.language)){
        out.push({charId,content:"<语音 dialect='"+match.language+"'>"+match.speech+"</语音>"});
        continue;
      }
    }
    if (
      !allowed.includes(charId) ||
      typeof content !== 'string' ||
      !content.trim() ||
      content.length > 120 ||
      (!isGroupVisual(content) && /[<>【】\[\]{}\r\n]/u.test(content))
    )
      continue;
    out.push({ charId, content: content.trim() });
  }
  return out;
}
export function extractGroup(text: string) {
  const matches = [...text.matchAll(/<群聊发言>([\s\S]*?)<\/群聊发言>/g)];
  let value: unknown;
  if (matches.length === 1)
    try {
      value = JSON.parse(repairVoiceJson(matches[0][1]));
    } catch {}
  return {
    text: text.replace(/<群聊发言>[\s\S]*?(?:<\/群聊发言>|$)/g, ''),
    value,
  };
}
export function updateLedger(local: Ledger, remote: Ledger) {
  if (local.day !== remote.day) return local;
  for (const k of ['director', 'random'] as const)
    local[k] = Math.max(local[k], remote[k]);
  for (const k of ['last', 'views', 'extra'] as const)
    for (const [id, n] of Object.entries(remote[k]))
      local[k][id] = Math.max(local[k][id] || 0, n);
  local.concern ||= remote.concern;
  return local;
}
// The scheduling endpoint requires a UUID. Preserve the revision's random
// prefix and reserve the final 48 bits for lane and occurrence.
export const visitUuid = (rev: string, chain: number, sequence: number) =>
  rev.slice(0, 24) +
  chain.toString(16).padStart(4, '0') +
  sequence.toString(16).padStart(8, '0');
