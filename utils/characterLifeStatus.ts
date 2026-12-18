export const LIFE_STATUS_KEY = 'life_status_v1';
export const LIFE_STATUS_EVENT = 'character-life-status-updated';

export interface CharacterLifeStatus {
  text: string;
  occurredAt: number;
  updatedAt: number;
  source: 'chat' | 'away' | 'scheduled' | 'kanata';
}

const statusText = (value: unknown): string =>
  typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, 80) : '';

export function parseLifeStatus(value: unknown): CharacterLifeStatus | undefined {
  if (!value || typeof value !== 'object') return;
  const row = value as CharacterLifeStatus;
  const text = statusText(row.text);
  if (!text || !Number.isFinite(row.occurredAt) || row.occurredAt <= 0
    || !Number.isFinite(row.updatedAt) || row.updatedAt < row.occurredAt
    || !['chat', 'away', 'scheduled', 'kanata'].includes(row.source)) return;
  return { text, occurredAt: row.occurredAt, updatedAt: row.updatedAt, source: row.source };
}

export function newestLifeStatus(first: unknown, second: unknown): CharacterLifeStatus | undefined {
  const current = parseLifeStatus(first);
  const incoming = parseLifeStatus(second);
  return incoming && (!current || incoming.occurredAt > current.occurredAt) ? incoming : current;
}

export function takeLifeStatus(raw: string): { body: string; text: string } {
  let text = '';
  const body = raw.replace(/<(think|thinking|thought|心声)\s*>[\s\S]*?(?:<\/\1\s*>|$)|<生活状态\s*>([\s\S]*?)(?:<\/生活状态\s*>|$)/gi,
    (match, protectedTag, payload) => {
      if (protectedTag) return match;
      if (/<\/生活状态\s*>$/.test(match)) {
        try { text = statusText(JSON.parse(payload)?.text) || text; } catch { /* Keep the reply. */ }
      }
      return '';
    });
  return { body, text };
}

export function buildLifeStatusContext(value: unknown, now: number, outreach = false): string {
  const status = parseLifeStatus(value);
  const age = status ? now - status.occurredAt : -1;
  const observation = status && age >= 0 && age < 12 * 3600_000
    ? `最近一次确认的实际状态（${Math.floor(age / 60_000)} 分钟前）：${JSON.stringify(status.text)}。状态会过时，请结合日程、最近经历和当前时间判断是否仍成立。`
    : '结合日程、最近经历和当前时间判断此刻实际状态。';
  return '\n\n【当前生活状态】' + observation
    + '日程是计划，状态是实际情况。状态是角色自己的生活事实，没有作为台词告诉对方。'
    + '睡眠不会锁定行为。收到消息时可能继续睡，也可能被提醒吵醒或自己醒来，由当下情境决定。'
    + '状态有变化时，在其他输出之后另起一行附 <生活状态>{"text":"简短的自由状态"}</生活状态>。无变化可省略。'
    + (outreach ? '如果决定不联系，保留原静默标记，也可附上生活状态。' : '');
}
