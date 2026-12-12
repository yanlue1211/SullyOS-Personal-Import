import { deriveUserEncryptionKey, decryptPayload, encryptPayload } from '@rei-standard/amsg-server/cloudflare';
import { constantTimeEqual, type InstantChatUpstream } from './instantChat';
import { applyQuota, quotaNamespace, type QuotaCommand, type QuotaPort } from '../../../features/yiyu/quota';
export interface QuotaEnv { AMSG_MASTER_KEY: string; AMSG_SERVER_TOKEN?: string; INSTANT_TICK?: any }
export interface YiyuQuotaArgs { userId: string; charId: string; ownerGeneration: number; command: QuotaCommand }
const validUser = (value: unknown): value is string => typeof value === 'string' && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(value);
const validChar = (value: unknown): value is string => typeof value === 'string' && value.length > 0 && value.length <= 200 && !/[\x00-\x1f]/.test(value);
/** Encrypted SDK client_state remains the ONLY persistent store. DO supplies
 * the short exclusive section, so cloud cleanup can still see and retire every
 * quota row. No hidden DO copy or direct unencrypted D1 write is introduced. */
export async function ownedYiyuPort(args: YiyuQuotaArgs, env: QuotaEnv, upstream: InstantChatUpstream): Promise<QuotaPort> {
  const key = await deriveUserEncryptionKey(args.userId, env.AMSG_MASTER_KEY);
  const namespace = quotaNamespace(args.charId);
  const call = async (path: string, method: string, body?: unknown) => {
    const response = await upstream.fetch(new Request('https://internal/' + path, {
      method, headers: { 'Content-Type': 'application/json', 'X-User-Id': args.userId, 'X-Payload-Encrypted': 'true',
        'X-Encryption-Version': '1', ...(env.AMSG_SERVER_TOKEN ? { 'X-Client-Token': env.AMSG_SERVER_TOKEN } : {}) },
      ...(body === undefined ? {} : { body: JSON.stringify(await encryptPayload(body, key)) }),
    }), env);
    const result: any = await response.json();
    if (!response.ok || result.success !== true || result.data?.rejected?.length || result.data?.unknown)
      throw Error('云端额度读写未确认，角色可能已停用或代次已变化；本次不得执行付费请求');
    return result.encrypted ? decryptPayload(result.data, key) : result.data;
  };
  return {
    async get(name) {
      const data: any = await call('client-state?namespace=' + encodeURIComponent(namespace) + '&key=' + encodeURIComponent(name), 'GET');
      if (data?.undecryptable?.length) throw Error('一隅云端记录无法解密，未覆盖原数据');
      if (!Array.isArray(data?.entries)) throw Error('云端额度读取不完整，未执行请求');
      const rows = data.entries.filter((r: any) => r.key === name);
      if (rows.length > 1) throw Error('云端额度记录冲突');
      if (!rows.length) return undefined;
      try { return JSON.parse(rows[0].value); } catch { throw Error('云端额度记录损坏，未执行请求'); }
    },
    async put(name, value) {
      const text = JSON.stringify(value);
      // Bound every logical quota/content row; the SDK owns encryption and chunking.
      if (new TextEncoder().encode(text).length > 512000) throw Error('额度账本超过单次安全预算，未执行请求');
      const data: any = await call('client-state', 'PUT', { entries: [{ namespace, key: name, value: text, updatedAt: Date.now(),
        owner: { type: 'character', id: args.charId }, kind: name.startsWith('quota') ? 'yiyu-quota' : 'yiyu-space', ownerGeneration: args.ownerGeneration }] });
      if (data?.upserted !== 1 || data?.skipped || data?.deleted || data?.rejected?.length || data?.unknown) throw Error('额度预留未确认，未执行请求');
    },
  };
}
/** All foreground/background budget calls for one character use this same DO.
 * One durable bucket write owns both the counter and its immutable receipts. */
export async function withYiyuQuota(ctx: { blockConcurrencyWhile<T>(fn: () => Promise<T>): Promise<T> }, env: QuotaEnv,
  upstream: InstantChatUpstream, args: YiyuQuotaArgs, now = Date.now()) {
  if (!validUser(args.userId) || !validChar(args.charId) || !Number.isSafeInteger(args.ownerGeneration) || args.ownerGeneration < 0)
    throw Error('一隅额度身份无效');
  // Throwing out of blockConcurrencyWhile resets a DO. Validation failures are
  // ordinary results here and only become errors after leaving the lock.
  const outcome = await ctx.blockConcurrencyWhile(async () => {
    try { return { data: await applyQuota(await ownedYiyuPort(args, env, upstream), args.ownerGeneration, args.command, now) }; }
    catch (error) { return { error: error instanceof Error ? error.message : '一隅额度操作未确认' }; }
  });
  if ('error' in outcome) throw Error(outcome.error);
  return outcome.data;
}
export function yiyuQuotaAuthority(env: QuotaEnv, userId: string, charId: string, ownerGeneration: number) {
  if (!env.INSTANT_TICK || !validUser(userId) || !validChar(charId)) throw Error('一隅后台额度通道尚未就绪');
  const stub = env.INSTANT_TICK.get(env.INSTANT_TICK.idFromName('yiyu-quota:' + JSON.stringify([userId, charId])));
  return (command: QuotaCommand) => stub.yiyuQuota({ userId, charId, ownerGeneration, command });
}
export async function readYiyuBody(request: Request, limit = 16384) {
  let stream = request.body;
  if (!stream) throw Error('一隅额度请求为空');
  const encoding = request.headers.get('content-encoding');
  if (encoding && encoding !== 'gzip') throw Error('额度请求编码不支持');
  if (encoding === 'gzip') stream = stream.pipeThrough(new DecompressionStream('gzip'));
  const reader = stream.getReader(), chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) { await reader.cancel(); throw Error('一隅额度请求过大'); }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  const bytes = new Uint8Array(size); let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
  try { return JSON.parse(new TextDecoder().decode(bytes)); } catch { throw Error('一隅额度请求不是有效JSON'); }
}
export async function handleYiyuQuota(request: Request, env: QuotaEnv, json: (status: number, body: unknown) => Response) {
  if (request.method !== 'POST') return json(405, { success: false, error: { message: 'POST required' } });
  const token = env.AMSG_SERVER_TOKEN?.trim();
  if (!token || !await constantTimeEqual(request.headers.get('X-Client-Token') || '', token))
    return json(401, { success: false, error: { message: '一隅云端额度需要有效共享密钥' } });
  const userId = request.headers.get('X-User-Id') || '';
  if (!validUser(userId)) return json(400, { success: false, error: { message: '用户编号无效' } });
  if (!env.INSTANT_TICK) return json(503, { success: false, error: { message: '请先更新Worker并接好Durable Object绑定' } });
  try {
    const body = await readYiyuBody(request);
    if (!validChar(body?.charId) || !Number.isSafeInteger(body.ownerGeneration) || body.ownerGeneration < 0) throw Error('一隅额度身份无效');
    const data = await yiyuQuotaAuthority(env, userId, body.charId, body.ownerGeneration)(body.command);
    return json(200, { success: true, data });
  } catch (error) {
    return json(409, { success: false, error: { message: error instanceof Error ? error.message : '一隅额度操作未确认' } });
  }
}
