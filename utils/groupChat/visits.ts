import { getLocalDateKey } from '../localDate';
import type { SocialSettings } from './social';
export type Visit = { kind: 'director' | 'random' | 'extra'; id?: string };
export interface Ledger {
  day: string;
  director: number;
  random: number;
  extra: Record<string, number>;
  nextD: number;
  nextR: number;
  last: Record<string, number>;
  seen: Record<string, number>;
  views: Record<string, number>;
  tip?: number;
  concern?: boolean;
}
const minute = 60000;
const later = (min: number, max: number) =>
  minute * (min + Math.random() * (max - min));
export function fresh(now: number): Ledger {
  return {
    day: getLocalDateKey(new Date(now)),
    director: 0,
    random: 0,
    extra: {},
    last: {},
    seen: {},
    views: {},
    nextD: now + later(20, 60),
    nextR: now + later(35, 100),
  };
}
export const quota = (v: number | undefined, defaultValue = 0) =>
  Number.isSafeInteger(v) ? Math.max(0, Math.min(24, v!)) : defaultValue;
export const ledgerKey = (id: string) => 'group-visits-v1:' + id;
export function readLedger(id: string, now = Date.now()): Ledger {
  const raw = localStorage.getItem(ledgerKey(id));
  const v: Ledger | undefined = raw ? JSON.parse(raw) : undefined;
  return v?.day === getLocalDateKey(new Date(now))
    ? v
    : { ...fresh(now), seen: v?.seen || {}, last: v?.last || {} };
}
export function writeLedger(id: string, v: Ledger) {
  localStorage.setItem(ledgerKey(id), JSON.stringify(v));
}
export function noteView(groupId: string, ids: string[], tip: number) {
  try {
    const v = readLedger(groupId);
    for (const id of ids) {
      v.seen[id] = Math.max(v.seen[id] || 0, tip);
      v.views[id] = (v.views[id] || 0) + 1;
    }
    writeLedger(groupId, v);
  } catch {}
}
export function pickVisit(
  s: SocialSettings,
  v: Ledger,
  awake: string[],
  now: number,
  mentioned: string[] = [],
  draw = Math.random,
): Visit | undefined {
  if (!s.enabled || !awake.length) return;
  if (v.nextD <= now && v.director < quota(s.director, 5))
    return { kind: 'director' };
  if (v.nextR > now) return;
  const choices = awake.filter(
    (id) => !v.last[id] || now - v.last[id] >= 3 * 60 * minute,
  );
  const extras = choices.filter(
    (id) => (v.extra[id] || 0) < quota(s.extra?.[id]),
  );
  const random = v.random < quota(s.random, 3);
  if (!choices.length || (!random && !extras.length)) return;
  // Each reserved visit has its own allowance. Visiting in the random pool never consumes it.
  const useExtra =
    extras.length > 0 &&
    (!random || draw() < extras.length / (extras.length + 1));
  const pool = useExtra ? extras : choices;
  const weights = pool.map(
    (id) =>
      (mentioned.includes(id) ? 2 : 1) / (1 + Math.min(6, v.views[id] || 0)),
  );
  let point = draw() * weights.reduce((a, b) => a + b, 0);
  const index = weights.findIndex((w) => (point -= w) < 0);
  return { kind: useExtra ? 'extra' : 'random', id: pool[Math.max(0, index)] };
}
export function reserve(v: Ledger, visit: Visit, now: number) {
  if (visit.kind === 'director') {
    v.director++;
    v.nextD = now + later(90, 240);
  } else {
    const id = visit.id!;
    if (visit.kind === 'extra') v.extra[id] = (v.extra[id] || 0) + 1;
    else v.random++;
    v.last[id] = now;
    v.nextR = now + later(25, 85);
  }
}

// Only completed proactive deliveries qualify, never instant-chat replies or cards.
export function unansweredPush(
  row: import('../../types').Message | undefined,
  now: number,
  lastReply: number,
) {
  const push = row?.metadata?.activeMsg2;
  if (
    !row ||
    row.role !== 'assistant' ||
    row.type !== 'text' ||
    row.metadata?.source !== 'active_msg_2' ||
    !push ||
    push.messageType === 'instant' ||
    push.messageSubtype === 'instant-chat'
  )
    return false;
  const sent = Number(push.sentAt) || row.timestamp;
  return lastReply < sent && now - sent >= 3600000 && now - sent < 86400000;
}

export function remainingVisits(s: SocialSettings, ledger: Ledger, ids: string[]) {
  const remaining = (cap: number, used = 0) => Math.max(0, cap - used);
  return remaining(quota(s.director, 5), ledger.director)
    + remaining(quota(s.random, 3), ledger.random)
    + ids.reduce((sum, id) => sum + remaining(quota(s.extra?.[id]), ledger.extra[id]), 0);
}
