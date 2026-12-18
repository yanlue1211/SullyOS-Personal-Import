import {isCompanionPresent} from './companion/presence';
/**
 * 2.0 的跨端交互锁：见面/剧情模式是两人在一起，不等于用户离线。
 * 本模块只判断状态，不改变聊天、通话、见面原有的记忆和消息结构。
 */
export type AmsgInteractionLock = 'date' | 'call' | null;
export interface AmsgInteractionMessage {
  role: string;
  type?: string;
  content?: string;
  timestamp?: number;
  metadata?: Record<string, unknown> | null;
}

/**
 * 通话锁仅对当前正在运行的 JS 会话有效：手机杀后台意味着真实的
 * 通话 UI / 音频已终止，绝不能凭昨天 localStorage 里的 true 持续拦截。
 * 后台/锁屏没有重启 JS 时内存锁仍在，云端另有带 TTL 的低频心跳。
 */
const ACTIVE_CALL_KEY = 'sully_amsg2_call_active_v1'; // legacy marker, ignored as liveness proof
const activeCallsInThisRuntime = new Set<string>();
const ACTIVE_DATE_KEY = 'sully_amsg2_date_active_v1';
const ACTIVE_DATE_ENCOUNTER_KEY = 'sully_amsg2_date_encounter_v1';
const ACTIVE_DATE_ENDED_AT_KEY = 'sully_amsg2_date_ended_at_v1';
/** 本次 JS 运行中显式挂断时刻；用于离开提醒，而非恢复已经结束的通话锁。 */
const ACTIVE_CALL_ENDED_AT_KEY = 'sully_amsg2_call_ended_at_v1';

/** 见面会话的身份戳；旧任务不能在新一次见面中把锁解掉。 */
export function getAmsgActiveDateEncounterId(charId: string): string | null {
  try {
    if (!isAmsgActiveDate(charId)) return null;
    const value = (JSON.parse(localStorage.getItem(ACTIVE_DATE_ENCOUNTER_KEY) || '{}') as Record<string, unknown>)[charId];
    return typeof value === 'string' && value ? value : null;
  } catch { return null; }
}

/** 最近一次明确结束见面的时刻，供空闲节拍以此为最低起点；不伪造用户发言。 */
export function getAmsgDateEndedAt(charId: string): number | null {
  try {
    const value = (JSON.parse(localStorage.getItem(ACTIVE_DATE_ENDED_AT_KEY) || '{}') as Record<string, unknown>)[charId];
    return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null;
  } catch { return null; }
}

/** 最近一次明确挂断的时刻。重启不恢复通话锁，只读取历史挂断锚点。 */
export function getAmsgCallEndedAt(charId: string): number | null {
  try {
    const value = (JSON.parse(localStorage.getItem(ACTIVE_CALL_ENDED_AT_KEY) || '{}') as Record<string, unknown>)[charId];
    return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null;
  } catch { return null; }
}

/**
 * Worker 现有字段 awayDateEndedAt 兼容「最近一次真实线下分别」的时间；
 * 云端仍用原字段名，不变更 Worker 协议 / bundle。
 */
export function getAmsgLastSceneEndedAt(charId: string): number | null {
  const latest = Math.max(getAmsgDateEndedAt(charId) ?? 0, getAmsgCallEndedAt(charId) ?? 0);
  return latest > 0 ? latest : null;
}

export function setAmsgActiveDate(charId: string, active: boolean, encounterId?: string, endedAt = Date.now()): void {
  if (!charId) return;
  try {
    const old = JSON.parse(localStorage.getItem(ACTIVE_DATE_KEY) || '{}') as Record<string, boolean>;
    const encounters = JSON.parse(localStorage.getItem(ACTIVE_DATE_ENCOUNTER_KEY) || '{}') as Record<string, string>;
    const ended = JSON.parse(localStorage.getItem(ACTIVE_DATE_ENDED_AT_KEY) || '{}') as Record<string, number>;
    if (active) {
      old[charId] = true;
      if (encounterId) encounters[charId] = encounterId;
      else delete encounters[charId];
      delete ended[charId];
    } else {
      delete old[charId];
      delete encounters[charId];
      ended[charId] = Number.isFinite(endedAt) && endedAt > 0 ? endedAt : Date.now();
    }
    localStorage.setItem(ACTIVE_DATE_KEY, JSON.stringify(old));
    localStorage.setItem(ACTIVE_DATE_ENCOUNTER_KEY, JSON.stringify(encounters));
    localStorage.setItem(ACTIVE_DATE_ENDED_AT_KEY, JSON.stringify(ended));
  } catch { /* best effort */ }
}

/**
 * 正常线上用户消息成功落库后，才视为主动离开线下；不能在打开页面、开始输入时触发。
 * 不干预通话锁，也不伪造用户发言。返回 true 时调用方需马上同步云端 limits。
 */
export function endAmsgDateFromOnlineUserMessage(charId: string, sentAt: number): boolean {
  if (!charId || !isAmsgActiveDate(charId)) return false;
  setAmsgActiveDate(charId, false, undefined, sentAt);
  return true;
}

/** 只允许那次见面预约的、已经真正发出的线上消息结束同一次见面。 */
export function endAmsgDateFromScheduledMessage(charId: string, encounterId: string, sentAt: number): boolean {
  if (!charId || !encounterId || !isAmsgActiveDate(charId)) return false;
  if (getAmsgActiveDateEncounterId(charId) !== encounterId) return false;
  setAmsgActiveDate(charId, false, undefined, sentAt);
  return true;
}
export function isAmsgActiveDate(charId: string): boolean {
  try { return JSON.parse(localStorage.getItem(ACTIVE_DATE_KEY) || '{}')[charId] === true; }
  catch { return false; }
}
export function setAmsgActiveCall(charId: string, active: boolean, endedAt = Date.now()): void {
  if (!charId) return;
  const wasActive = activeCallsInThisRuntime.has(charId);
  if (active) activeCallsInThisRuntime.add(charId);
  else activeCallsInThisRuntime.delete(charId);
  // Keep the old best-effort marker solely for older clients; never read it back
  // as a live call after the app has restarted.
  try {
    const old = JSON.parse(localStorage.getItem(ACTIVE_CALL_KEY) || '{}') as Record<string, boolean>;
    if (active) old[charId] = true;
    else delete old[charId];
    localStorage.setItem(ACTIVE_CALL_KEY, JSON.stringify(old));
    // 只有真正由本运行时的通话转入挂断，才产生离开锚点。重复关闭和重启不伪造挂断。
    if (!active && wasActive) {
      const ended = JSON.parse(localStorage.getItem(ACTIVE_CALL_ENDED_AT_KEY) || '{}') as Record<string, number>;
      ended[charId] = Number.isFinite(endedAt) && endedAt > 0 ? endedAt : Date.now();
      localStorage.setItem(ACTIVE_CALL_ENDED_AT_KEY, JSON.stringify(ended));
    }
  } catch { /* 隐私浏览器回退为消息来源推断 */ }
}
export function isAmsgActiveCall(charId: string): boolean {
  return activeCallsInThisRuntime.has(charId)||isCompanionPresent(charId);
}

/**
 * 必须按持久化消息的顺序传入，最新在最后。
 * 过滤提示词和内部系统消息；通话结束系统标记用作明确解除。
 * 线下见面的结束不能从「超过几小时没有发言」推断，只有下一条线上互动
 * 或用户显式结束状态才可解除。
 */
export function resolveAmsgInteractionLock(
  messages: readonly AmsgInteractionMessage[],
  callStillActive: boolean,
  dateStillActive = false,
): AmsgInteractionLock {
  if (callStillActive) return 'call';
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (m.metadata?.proactiveHint || m.metadata?.hidden || m.metadata?.awayMessage) continue;
    const src = m.metadata?.source;
    if (src === 'call-end-popup') return null;
    if (m.role !== 'user' && m.role !== 'assistant') continue;
    if (m.metadata?.responseStatus || m.type?.endsWith('_card')) continue;
    if (src === 'active_msg_2' && (m.metadata?.activeMsg2 as { messageType?: string } | undefined)?.messageType !== 'instant') continue;
    if (src === 'date' || src === 'meeting' || src === 'story' || src === 'companionship') return dateStillActive ? 'date' : null;
    if (src === 'call') return callStillActive ? 'call' : null;
    // 正常私聊的下一条真实消息代表已切回线上。
    return null;
  }
  return dateStillActive ? 'date' : null;
}

/** Closing the independent Companion surface does not clear a real phone owner. */
export function noteAmsgCompanionSceneEnded(charId:string,at=Date.now()):void{
 if(!charId)return;
 try{const ended=JSON.parse(localStorage.getItem(ACTIVE_CALL_ENDED_AT_KEY)||'{}');ended[charId]=Math.max(Number(ended[charId])||0,at);localStorage.setItem(ACTIVE_CALL_ENDED_AT_KEY,JSON.stringify(ended));}catch{/* best effort scene anchor */}
}
