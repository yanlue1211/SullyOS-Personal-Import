import type { ApiCallLogEntry } from '../../utils/apiCallLog';
export const MONITOR_KEY = 'moments-api-monitor-v1';
export const GROUP_KEY = 'group-api-monitor-v1';
export const MONITOR_EVENT = 'moments-api-monitor-changed';
export const MAX_ROWS = 300;
export interface MonitorEntry {
  id: string;
  at: number;
  endedAt?: number;
  durationMs?: number;
  role: string;
  purpose: string;
  model: string;
  host: string;
  state: 'pending' | 'ok' | 'error' | 'aborted' | 'truncated';
  input?: number;
  output?: number;
  total?: number;
  cached?: number;
  cacheWrite?: number;
  blocks?: { label: string; chars: number }[];
  relations?: boolean;
  shared?: boolean;
}
export interface MonitorState {
  generation: string;
  enabled: boolean;
  entries: MonitorEntry[];
  clearedAt?: number;
}
export function readMonitor(key = MONITOR_KEY): MonitorState | null {
  try {
    const state = JSON.parse(localStorage.getItem(key) || 'null');
    return state &&
      typeof state.generation === 'string' &&
      typeof state.enabled === 'boolean' &&
      Array.isArray(state.entries)
      ? state
      : null;
  } catch {
    return null;
  }
}
export function save(state: MonitorState, key = MONITOR_KEY) {
  try {
    localStorage.setItem(key, JSON.stringify(state));
    window.dispatchEvent(new Event(MONITOR_EVENT));
  } catch {}
}
export function controlMonitor(
  action: 'start' | 'clear' | 'remove',
  key = MONITOR_KEY,
) {
  const old = readMonitor(key);
  save(
    {
      generation: crypto.randomUUID(),
      enabled:
        action === 'start' || (action === 'clear' && (old?.enabled ?? true)),
      clearedAt: Date.now(),
      entries: [],
    },
    key,
  );
}
export function scopedRows(
  rows: MonitorEntry[],
  filter: 'day' | 'rolling' | 'all',
  now = new Date(),
) {
  const since =
    filter === 'day'
      ? new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
      : filter === 'rolling'
        ? +now - 86400000
        : 0;
  return rows.filter((r) => r.at >= since);
}
export function groupUsage(row: MonitorEntry) {
  try {
    const state = readMonitor(GROUP_KEY) ?? {
      generation: crypto.randomUUID(),
      enabled: true,
      entries: [],
    };
    if (!state.enabled || row.at <= (state.clearedAt ?? 0)) return;
    state.entries = [row, ...state.entries.filter((x) => x.id !== row.id)]
      .sort((a, b) => b.at - a.at)
      .slice(0, MAX_ROWS);
    save(state, GROUP_KEY);
  } catch {}
}
export function groupCall(
  entry: ApiCallLogEntry,
  relations: boolean,
  truncated = false,
) {
  if (entry.appId !== 'groupchat') return;
  let host = '';
  try {
    host = new URL(entry.baseUrl).host;
  } catch {}
  // Keep only a closed vocabulary, never arbitrary prompt headings.
  const buckets: Record<string, number> = {};
  for (const block of entry.promptBreakdown || []) {
    const label =
      [
        '人物关系网',
        '世界书',
        '记忆',
        '聊天历史',
        '表情',
        '群聊',
        '角色',
        '工具',
      ].find((x) => block.label.includes(x)) || '其他设定';
    buckets[label] = (buckets[label] || 0) + block.chars;
  }
  groupUsage({
    id: entry.id,
    at: entry.timestamp - (entry.durationMs || 0),
    role: entry.charName || '全群',
    purpose: entry.purpose || '群聊请求',
    model: entry.backendModel || entry.model,
    host,
    state: !entry.ok ? 'error' : truncated ? 'truncated' : 'ok',
    input: entry.promptTokens,
    output: entry.completionTokens,
    total: entry.totalTokens,
    cached: entry.cacheReadTokens,
    cacheWrite: entry.cacheWriteTokens,
    durationMs: entry.durationMs,
    relations,
    blocks: Object.entries(buckets).map(([label, chars]) => ({ label, chars })),
  });
}
