/** Browser/Worker contract. One reservation represents one actual action or
 * external request. No browser clock decides which day's budget is charged. */
export const YIYU_QUOTA_VERSION = 1;
export const BUDGET_KINDS = ['activity', 'llm', 'voice', 'singing', 'paidMedia'] as const;
export type BudgetKind = typeof BUDGET_KINDS[number];
export type BudgetLimits = Record<BudgetKind, number>;
export const DEFAULT_BUDGET_LIMITS: BudgetLimits = { activity: 20, llm: 5, voice: 5, singing: 0, paidMedia: 0 };
const MAXIMUM: BudgetLimits = { activity: 200, llm: 100, voice: 200, singing: 50, paidMedia: 100 };
export const quotaNamespace = (charId: string) => `amsg:char:${charId}:yiyu`;
export const QUOTA_CONFIG = 'quota-config-v1';
export interface QuotaConfig {
  version: 1; revision: number; generation: string; enabled: boolean; tzId: string;
  limits: BudgetLimits; ownerGeneration: number;
}
export interface QuotaUsage { prompt?: number; completion?: number; cacheRead?: number; cacheWrite?: number }
export interface Reservation {
  id: string; fingerprint: string; generation: string; status: 'reserved' | 'success' | 'failed' | 'cancelled';
  at: number; finishedAt?: number; usage?: QuotaUsage;
}
interface Bucket { version: 1; day: string; kind: BudgetKind; used: number; reservations: Record<string, Reservation> }
/** This port must serialize all calls for the same user+character, and put a
 * whole bucket atomically. Counts and receipts are never separate writes. */
export interface QuotaPort { get(key: string): Promise<unknown>; put(key: string, value: unknown): Promise<void> }
export type QuotaCommand =
  | { operation: 'configure'; expectedRevision: number; config: Omit<QuotaConfig, 'version' | 'revision' | 'ownerGeneration'> }
  | { operation: 'inspect' }
  | { operation: 'reserve'; generation: string; kind: BudgetKind; id: string; fingerprint: string }
  | { operation: 'settle'; generation: string; kind: BudgetKind; id: string; fingerprint: string; status: 'success' | 'failed' | 'cancelled'; day: string; usage?: QuotaUsage };
function record(value: unknown): value is Record<string, any> { return !!value && typeof value === 'object' && !Array.isArray(value); }
function generation(v: unknown): v is string { return typeof v === 'string' && /^[\w-]{1,100}$/.test(v); }
export function quotaDay(at: number, tzId: string) {
  const parts = new Intl.DateTimeFormat('en', { timeZone: tzId, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(at));
  return ['year','month','day'].map(key => parts.find(p => p.type === key)!.value).join('-');
}
function validateConfig(value: unknown): asserts value is QuotaConfig {
  if (!record(value) || value.version !== 1 || !Number.isSafeInteger(value.revision) || value.revision < 1 ||
      !Number.isSafeInteger(value.ownerGeneration) || value.ownerGeneration < 0 || !generation(value.generation) ||
      typeof value.enabled !== 'boolean' || typeof value.tzId !== 'string' || value.tzId.length > 100 || !record(value.limits) ||
      BUDGET_KINDS.some(kind => !Number.isSafeInteger(value.limits[kind]) || value.limits[kind] < 0 || value.limits[kind] > MAXIMUM[kind]))
    throw Error('一隅额度配置无效');
  try { quotaDay(0, value.tzId); } catch { throw Error('一隅额度时区无效'); }
}
function requestTime(id: unknown): number {
  if (typeof id !== 'string' || !/^\d{13}:[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id)) throw Error('一隅额度请求编号无效');
  return Number(id.slice(0, 13));
}
function checkUsage(value: unknown): QuotaUsage | undefined {
  if (value === undefined) return undefined;
  if (!record(value) || Object.keys(value).some(k => !['prompt','completion','cacheRead','cacheWrite'].includes(k)) ||
      Object.values(value).some(n => !Number.isSafeInteger(n) || n < 0)) throw Error('一隅用量格式无效');
  return Object.fromEntries(['prompt','completion','cacheRead','cacheWrite'].filter(key => value[key] !== undefined).map(key => [key, value[key]]));
}
function bucketKey(kind: BudgetKind, day: string) { return `quota:${kind}:${day}`; }
function readBucket(value: unknown, kind: BudgetKind, day: string): Bucket {
  if (value === undefined || value === null) return { version: 1, kind, day, used: 0, reservations: {} };
  if (!record(value) || value.version !== 1 || value.kind !== kind || value.day !== day || !record(value.reservations) ||
      !Number.isSafeInteger(value.used) || value.used < 0 || value.used !== Object.keys(value.reservations).length || value.used > MAXIMUM[kind])
    throw Error('一隅额度账本异常，未执行请求');
  for (const [id, receipt] of Object.entries(value.reservations) as Array<[string, any]>) {
    requestTime(id);
    if (!record(receipt) || receipt.id !== id || typeof receipt.fingerprint !== 'string' || !/^[a-f0-9]{64}$/.test(receipt.fingerprint) ||
        !generation(receipt.generation) || !['reserved','success','failed','cancelled'].includes(receipt.status) || !Number.isFinite(receipt.at))
      throw Error('一隅额度回执异常，未执行请求');
  }
  return structuredClone(value) as Bucket;
}
/** A lost response consumes its reservation. A repeat always returns execute:false:
 * neither refreshing nor retrying an ambiguous request authorizes another charge. */
export async function applyQuota(port: QuotaPort, ownerGeneration: number, command: QuotaCommand, now: number) {
  if (!Number.isSafeInteger(ownerGeneration) || ownerGeneration < 0 || !Number.isFinite(now) || !record(command)) throw Error('一隅额度身份无效');
  const previous = await port.get(QUOTA_CONFIG);
  if (previous !== undefined && previous !== null) validateConfig(previous);
  const config = previous as QuotaConfig | undefined;
  if (command.operation === 'configure') {
    if (!Number.isSafeInteger(command.expectedRevision) || command.expectedRevision !== (config?.revision ?? 0)) throw Error('云端额度配置已变化，请重新读取');
    const input = command.config;
    if (!record(input) || !record(input.limits)) throw Error('一隅额度配置无效');
    const next: QuotaConfig = { version: 1, revision: (config?.revision ?? 0) + 1, ownerGeneration,
      generation: input.generation, enabled: input.enabled, tzId: input.tzId,
      limits: Object.fromEntries(BUDGET_KINDS.map(kind => [kind, input.limits[kind]])) as BudgetLimits };
    validateConfig(next);
    if (config && config.ownerGeneration !== ownerGeneration) throw Error('云端角色代次已变化，请重新接入');
    if (config && next.tzId !== config.tzId && next.generation === config.generation) throw Error('更改额度时区需要更换空间代次，旧请求不能获得新授权');
    await port.put(QUOTA_CONFIG, next);
    return { config: next };
  }
  if (!config || config.ownerGeneration !== ownerGeneration) throw Error('云端一隅尚未接入或角色代次已变化');
  if (command.operation === 'inspect') {
    const day = quotaDay(now, config.tzId), used = {} as BudgetLimits;
    for (const kind of BUDGET_KINDS) used[kind] = readBucket(await port.get(bucketKey(kind, day)), kind, day).used;
    return { config, day, used, remaining: Object.fromEntries(BUDGET_KINDS.map(kind => [kind, Math.max(0, config.limits[kind] - used[kind])])) };
  }
  if (!['reserve','settle'].includes(command.operation) || !BUDGET_KINDS.includes(command.kind) || !generation(command.generation) ||
      typeof command.fingerprint !== 'string' || !/^[a-f0-9]{64}$/.test(command.fingerprint)) throw Error('一隅额度请求无效');
  const issuedAt = requestTime(command.id);
  const day = command.operation === 'settle' ? command.day : quotaDay(issuedAt, config.tzId);
  if (typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day)) throw Error('一隅额度日期无效');
  const key = bucketKey(command.kind, day);
  if (issuedAt > now + 60000) throw Error('一隅额度请求时间尚未到达');
  if (command.operation === 'reserve' && (!config.enabled || command.generation !== config.generation)) throw Error('一隅活动授权已过期或接入已关闭');
  const bucket = readBucket(await port.get(key), command.kind, day), old = bucket.reservations[command.id];
  if (old && (old.fingerprint !== command.fingerprint || old.generation !== command.generation)) throw Error('同一额度请求不能修改内容或代次');
  if (command.operation === 'reserve') {
    if (old) return { execute: false, day, receipt: old, used: bucket.used, remaining: Math.max(0, config.limits[command.kind] - bucket.used) };
    if (day !== quotaDay(now, config.tzId)) throw Error('一隅额度请求已跨日，请重新提交尚未执行的请求');
    if (now - issuedAt > 15 * 60000) throw Error('一隅额度请求已过期，未执行请求');
    if (bucket.used >= config.limits[command.kind]) throw Error('今日一隅对应额度已用完');
    const receipt: Reservation = { id: command.id, fingerprint: command.fingerprint, generation: command.generation, status: 'reserved', at: now };
    bucket.reservations[command.id] = receipt; bucket.used++;
    await port.put(key, bucket);
    return { execute: true, day, receipt, used: bucket.used, remaining: config.limits[command.kind] - bucket.used };
  }
  if (!old) throw Error('额度预留不存在，不能补造已执行记录');
  if (!['success','failed','cancelled'].includes(command.status)) throw Error('一隅完成状态无效');
  const usage = checkUsage(command.usage);
  if (old.status !== 'reserved') {
    if (old.status !== command.status || JSON.stringify(old.usage) !== JSON.stringify(usage)) throw Error('额度结果已确认，不能覆盖旧回执');
    return { execute: false, day, receipt: old };
  }
  const receipt: Reservation = { ...old, status: command.status, finishedAt: now, ...(usage ? { usage } : {}) };
  bucket.reservations[command.id] = receipt;
  await port.put(key, bucket);
  return { execute: false, day, receipt };
}
