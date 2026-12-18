/**
 * 离开后消息的纯逻辑：本地版判「这次上线要不要补」、怎么分时刻、怎么切模型输出，
 * 以及云端任务要不要往后推。不碰 DB / 网络，方便单测。说明见 docs/away-message.md。
 */
import type { CharacterProfile } from '../types';

export const AWAY_DELAY_OPTIONS = [30, 60, 90, 120, 180, 240, 360] as const;
export const DEFAULT_AWAY_DELAY_MINUTES = 90;

/** 云端 B 模式依赖新 Worker 的续排/禁发门槛，版本不明时绝不创建任务。 */
export const isCloudAwayWorkerCompatible = (state: 'current' | 'outdated' | 'ahead' | 'unknown'): boolean =>
  state === 'current';

/** 本地版一次最多补几次（每次可以是好几个气泡）。 */
export const MAX_AWAY_SEGMENTS = 3;

/** 模型输出里分隔「不同时刻发的消息」的标记，单独占一行。 */
export const AWAY_SEGMENT_MARK = '[[NEXT]]';

/** 精度只宽限 1 分钟的 Cron 抖动，不能把用户新互动后的十分钟视为无需改期。 */
export const AWAY_RENEW_SLACK_MS = 60_000;

export const resolveAwayDelayMinutes = (char: Pick<CharacterProfile, 'awayMessage'>): number => {
  const minutes = char.awayMessage?.delayMinutes;
  return typeof minutes === 'number' && minutes > 0 ? minutes : DEFAULT_AWAY_DELAY_MINUTES;
};

interface MessageLike {
  role: string;
  timestamp: number;
  metadata?: Record<string, any> | null;
}

/**
 * 本地版：消息按时间升序传入。对方最后一次开口已经超过等待时长、且那之后还没补过
 * 离开后消息时，返回那次开口的时刻；否则 null。一次离开只补一次，对方开口才重新计时。
 */
export const findAwayGapStart = (messages: MessageLike[], delayMs: number, nowMs: number): number | null => {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (m.metadata?.awayMessage) return null;
    if (m.role === 'user' && !m.metadata?.proactiveHint) {
      return nowMs - m.timestamp >= delayMs ? m.timestamp : null;
    }
  }
  return null;
};

/**
 * 本地版：离开期间角色「发过消息」的几个时刻。离开越久次数越多（每过一个等待时长一次，
 * 最多 MAX_AWAY_SEGMENTS 次），第一次落在等待时长刚满的时候，其余均匀铺到现在之前。
 */
export const planAwaySlots = (lastUserAt: number, delayMs: number, nowMs: number): number[] => {
  const start = lastUserAt + delayMs;
  const end = Math.max(start, nowMs - 60_000);
  const count = Math.min(MAX_AWAY_SEGMENTS, Math.max(1, Math.floor((nowMs - lastUserAt) / delayMs)));
  return Array.from({ length: count }, (_, i) => Math.round(start + ((end - start) * i) / count));
};

/**
 * B 模式：只认固定节拍（最后一条真实用户消息 + N * 等待间隔）。
 * Worker 晚到时跳过已经错过的节拍，不补发、不排出过去的任务。
 */
export const nextAwayTickMs = (occurrenceMs: number, intervalMs: number, nowMs: number): number => {
  if (!Number.isFinite(occurrenceMs) || !Number.isFinite(nowMs)
      || !Number.isFinite(intervalMs) || intervalMs <= 0) throw new Error('Invalid away tick');
  return occurrenceMs + (Math.floor(Math.max(0, nowMs - occurrenceMs) / intervalMs) + 1) * intervalMs;
};

/** 过期的离开提醒绝不补发；正常 cron 有分钟级偏差，给 10 分钟宽限。 */
export const isStaleAwayTick = (occurrenceMs: number, nowMs: number): boolean =>
  nowMs - occurrenceMs > 10 * 60_000;

/** 本地补发也只发当前最新一个节拍，不伪造睡眠期间的多条聊天记录。 */
export const latestAwayTickMs = (lastUserAt: number, intervalMs: number, nowMs: number): number | null => {
  if (intervalMs <= 0 || nowMs < lastUserAt + intervalMs) return null;
  return lastUserAt + Math.floor((nowMs - lastUserAt) / intervalMs) * intervalMs;
};

/** 按 AWAY_SEGMENT_MARK 切开模型输出：去掉空段，多出来的并进最后一段。 */
export const splitAwaySegments = (raw: string, maxSegments: number): string[] => {
  const parts = raw.split(AWAY_SEGMENT_MARK).map(s => s.trim()).filter(Boolean);
  if (parts.length <= maxSegments) return parts;
  return [...parts.slice(0, maxSegments - 1), parts.slice(maxSegments - 1).join('\n')];
};

/**
 * 云端版：这一轮该怎么处理已有的那条任务。
 * - 'keep'：排期已经够晚（离目标不到 AWAY_RENEW_SLACK_MS），不发请求；
 * - 'renew'：有记录但排早了，原地改期；
 * - 'create'：没有记录。
 */
export const decideAwayTaskAction = (
  recordSendAtMs: number | null,
  targetMs: number,
  nowMs: number,
): 'keep' | 'renew' | 'create' => {
  if (recordSendAtMs == null) return 'create';
  // B模式中晚到整整一轮也是错误排期：应接续用户最新一次开口重新对齐。
  if (recordSendAtMs > nowMs && Math.abs(recordSendAtMs - targetMs) <= AWAY_RENEW_SLACK_MS) return 'keep';
  return 'renew';
};
