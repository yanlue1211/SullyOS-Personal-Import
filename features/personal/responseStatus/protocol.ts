export interface ResponseStatus {
  type: 'response_status';
  kind: 'read' | 'unread' | 'busy';
  reason: string;
  footer: string;
  eta: string;
}
export const RESPONSE_STATUS_SYSTEM = `\n【可选的本轮回应状态】看到了消息，也可以选择这会儿先不回。想聊就自然接话；如果决定不回，按你有没有看到消息选一张卡片，作为本轮全部回应。
1. 已读不回：已经点开看过，手头正忙、想晚点再说、一时不知道怎么接、害羞、生闷气，或者单纯想让话题停在这里，都可以直接用这张卡。不用非得生气或有特殊理由，也不用为了回一句而硬找话说。对方认真提问或明显需要关心时优先认真回应。
<回应状态>{"kind":"read","reason":"第三人称写看过消息后当下的反应或内情","footer":"简短状态"}</回应状态>
2. 未读：确实没看到消息时才用。睡觉、录制或手机不在身边都可能让你没看见；睡着也可能被消息提示吵醒。结合当时情境自主判断有没有醒、有没有看到，醒来后可以正常回复。已经看到、只是没空回的话，用已读不回。无需按固定概率决定。
<回应状态>{"kind":"unread","reason":"第三人称写当下活动或没看到的缘由","footer":"简短状态"}</回应状态>
卡片是本轮的可见回应。不要附带台词、表情、心声或其他动作。未读无需安排补回复。之后读到时，可以自然接上。只有确实决定主动约定联系，才使用本轮可用的排程工具；安排成功以工具结果为准。卡片内情未曾告诉对方。`;
const clean = (value: unknown, max: number) => typeof value === 'string' ? value.trim().slice(0, max) : '';
export function normalizeResponseStatus(value: unknown): ResponseStatus | undefined {
  if (!value || typeof value !== 'object') return;
  const v = value as Record<string, unknown>;
  if (v.kind !== 'read' && v.kind !== 'busy' && v.kind !== 'unread') return;
  const reason = clean(v.reason, 2000);
  if (!reason) return;
  return { type: 'response_status', kind: v.kind, reason,
    footer: clean(v.footer, 100) || (v.kind === 'read' ? '暂时留白' : v.kind === 'unread' ? '未读' : '忙碌中'),
    eta: v.kind === 'busy' ? clean(v.eta, 100) || '暂不确定' : '' };
}
const withoutReasoning = (raw: string) => raw.replace(/<(think|thinking|thought)>[\s\S]*?(?:<\/\1>|$)/gi, '');
const parseStatusPayload = (raw: string) => {
  try { return normalizeResponseStatus(JSON.parse(raw.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, ''))); }
  catch { return undefined; }
};
export function extractResponseStatus(raw: string): ResponseStatus | undefined {
  const text = withoutReasoning(raw);
  // Accept a complete JSON object even when the closing wrapper was omitted.
  // Never repair truncated JSON or invent a missing decision/reason.
  for (const match of text.matchAll(/<回应状态\s*>([\s\S]*?)(?:<\/回应状态\s*>|$)/g)) {
    const card = parseStatusPayload(match[1]);
    if (card) return card;
  }
  // Some providers return the whole structured response without its XML wrapper.
  return parseStatusPayload(text);
}
export function hasMalformedResponseStatus(raw: string): boolean {
  const text = withoutReasoning(raw);
  return !extractResponseStatus(text) && (/<回应状态(?:\s*>|$)/.test(text)
    || /^\s*(?:```(?:json)?\s*)?\{[\s\S]*"type"\s*:\s*"response_status"/.test(text));
}
export function readResponseStatus(content: string, metadata?: Record<string, any>): ResponseStatus | undefined {
  try { const raw = metadata?.responseStatus || JSON.parse(content); return raw?.type === 'response_status' ? normalizeResponseStatus(raw) : undefined; } catch { return; }
}
export function responseStatusContext(card: ResponseStatus, name = '角色'): string {
  return card.kind === 'read'
    ? `[已读不回] ${name}看到了消息，选择暂时不回复。状态：${card.footer}。[未说出口的内情，不能当成已告知对方] ${card.reason}`
    : card.kind === 'unread'
      ? `[未读] ${name}当时没有看到消息。状态：${card.footer}。[状态内情，非聊天台词] ${card.reason}`
    : `[忙碌状态，不能据此视为已读] ${name}暂时不方便查看或回复。状态：${card.footer}。预计有空：${card.eta}（仅预估，不是定时回复承诺）。[状态内情，非聊天台词] ${card.reason}`;
}

/** Only top-level scheduling tags may accompany an exclusive status card. */
export function statusScheduleActions(raw:string):string {
 let text=raw.replace(/<(think|thinking|thought|回应状态|心声)\s*>[\s\S]*?(?:<\/\1\s*>|$)/gi,'');
 try{if(normalizeResponseStatus(JSON.parse(text.trim())))return '';}catch{}
 const tags=[...text.matchAll(/\[schedule_message\s*\|\s*([^|\]\n]+?)\s*\|\s*fixed\s*\|\s*([^\]\n]+?)\s*\]/g)].map(m=>`[schedule_message | ${m[1].trim()} | fixed | ${m[2].trim()}]`);
 return [...new Set(tags)].join('\n');
}

/** Scheduling-only output leaves no visible reply after its command is consumed. */
export function isScheduleOnlyResponse(raw:string):boolean {
 return !!statusScheduleActions(raw)&&!raw.replace(/<(think|thinking|thought|心声)\s*>[\s\S]*?(?:<\/\1\s*>|$)/gi,'').replace(/\[schedule_message\s*\|\s*([^|\]\n]+?)\s*\|\s*fixed\s*\|\s*([^\]\n]+?)\s*\]/g,'').trim();
}

/** Scheduled outreach is not a response to a freshly received user message. Instant chat remains ordinary chat. */
export function isProactiveStatusDelivery(message:{messageType?:string;messageSubtype?:string}):boolean{
 return message.messageType!=='instant'&&message.messageSubtype!=='instant-chat';
}
export function stripResponseStatus(raw:string):string{
 const text=raw.replace(/<回应状态\s*>[\s\S]*?(?:<\/回应状态\s*>|$)/g,'').trim();
 try{const value=JSON.parse(text);if(value?.type==='response_status'&&normalizeResponseStatus(value))return '';}catch{/* ordinary prose */}
 return text;
}

/** Outreach may show a busy card, but must never deliver a read-without-reply status. */
export function proactiveResponseText(raw:string):string {
 raw=raw.replace(/<(think|thinking|thought)>[\s\S]*?(?:<\/\1>|$)/gi,'').trim();
 const card=extractResponseStatus(raw);
 if(card)return [card.kind==='busy'?`<回应状态>${JSON.stringify(card)}</回应状态>`:'',statusScheduleActions(raw)].filter(Boolean).join('\n');
 try{const card=normalizeResponseStatus(JSON.parse(raw));if(card)return card.kind==='busy'?`<回应状态>${JSON.stringify(card)}</回应状态>`:'';}catch{}
 const text=stripResponseStatus(raw);
 // Context renderings copied from history are internal state, never spoken messages.
 if(/^\s*\[(已读不回|未读)\]/.test(text))return '';
 const busy=text.match(/^\s*\[忙碌状态[^\]]*\]([\s\S]*)$/);
 if(busy){const body=busy[1].trim(),reason=body.split('[状态内情，非聊天台词]')[1]?.trim()||body;if(!reason)return '';const footer=/状态：([^。]+)。/.exec(body)?.[1],eta=/预计有空：([^（。]+)/.exec(body)?.[1];return `<回应状态>${JSON.stringify(normalizeResponseStatus({kind:'busy',reason,footer,eta}))}</回应状态>`;}
 return text;
}
export const PROACTIVE_STATUS_SYSTEM = `\n【主动联系的回应状态】本轮是你主动联系对方，不能选择已读不回或未读，也不能复述历史中的回应卡内情。想联系就自然开口；决定暂时不联系时，遵守本轮任务的静默协议。生活变化可通过独立生活状态字段记录。`;
