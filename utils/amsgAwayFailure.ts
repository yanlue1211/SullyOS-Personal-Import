// Only persist matched public error vocabulary. Upstream messages may echo prompts and URLs.
const signals = [
  'context_length_exceeded', 'maximum context length', 'prompt is too long',
  'model_not_found', 'invalid_api_key', 'insufficient_quota', 'rate_limit_exceeded',
  'overloaded_error', 'no available channel', '无可用渠道', 'upstream timeout',
  'not valid JSON', 'no choices', 'TimeoutError', 'AbortError', 'Failed to fetch',
  'Network connection lost', 'D1_ERROR', 'PUSH_PAYLOAD_TOO_LARGE', 'PUSH_SUBSCRIPTION_MISSING',
  'CREDENTIAL_NOT_FOUND', 'LLM_CALL_FAILED',
];
export const failureLabels = {
  context: '模型输入超出上下文限制',
  model: '模型不可用或渠道未配置该模型',
  channel: '中转没有可用渠道',
  gateway: '网关异常，可能是中转或上游服务故障',
  auth: '接口鉴权或权限异常',
  quota: '接口额度不足',
  limit: '接口限流，中转或模型端均可能',
  response: '接口返回格式异常，未拿到有效模型回复',
  api: '模型接口报错，无法区分中转与模型端',
  timeout: '请求超时，无法确定卡在哪一端',
  network: '网络连接失败',
  storage: '云端数据库报错',
  push: '推送环节报错',
  credentials: '云端缺少接口凭据',
  after: '已收到模型响应，后续处理失败',
  unknown: '原因未明',
};
export interface AwayFailure {
  kind: keyof typeof failureLabels;
  status?: number;
  signal?: string;
  elapsedMs?: number;
  retry?: boolean;
}
export function readAwayFailure(value: unknown): AwayFailure | undefined {
  const v = value as AwayFailure;
  if (!v || typeof v.kind !== 'string' || !Object.hasOwn(failureLabels, v.kind)) return;
  return {
    kind: v.kind,
    ...(Number.isInteger(v.status) && v.status! >= 100 && v.status! <= 599 ? {status:v.status} : {}),
    ...(v.signal && signals.includes(v.signal) ? {signal:v.signal} : {}),
    ...(Number.isSafeInteger(v.elapsedMs) && v.elapsedMs! >= 0 ? {elapsedMs:v.elapsedMs} : {}),
    ...(typeof v.retry === 'boolean' ? {retry:v.retry} : {}),
  };
}
export function diagnoseAwayFailure(error: unknown, elapsedMs: number, retry: unknown, received: boolean) {
  const e = error as {code?:string; providerCode?:string; message?:string; name?:string; llmStatus?:number; status?:number; statusCode?:number};
  const message = String(e?.message ?? error ?? '').replace(/https?:\/\/\S+/gi, '');
  const status = e?.llmStatus ?? e?.statusCode ?? e?.status;
  const api = e?.code === 'LLM_CALL_FAILED' || e?.llmStatus != null || /^AI API error/i.test(message);
  const detail = [e?.providerCode, e?.name, e?.code, message].join(' ').toLowerCase();
  const signal = signals.find(s => detail.includes(s.toLowerCase()));
  const kind: AwayFailure['kind'] =
    e?.code?.startsWith?.('PUSH_') ? 'push' :
    e?.code === 'CREDENTIAL_NOT_FOUND' ? 'credentials' :
    !api && detail.includes('d1_error') ? 'storage' :
    /no available channel|无可用渠道/.test(detail) ? 'channel' :
    /context_length_exceeded|maximum context length|prompt is too long/.test(detail) ? 'context' :
    signal === 'model_not_found' ? 'model' :
    signal === 'invalid_api_key' || (api && (status === 401 || status === 403)) ? 'auth' :
    signal === 'insufficient_quota' || (api && status === 402) ? 'quota' :
    signal === 'rate_limit_exceeded' || (api && status === 429) ? 'limit' :
    api && [502,504,520,521,522,523,524].includes(status ?? 0) ? 'gateway' :
    /timeout|timed out|超时/.test(detail) ? 'timeout' :
    /failed to fetch|network connection lost|fetch failed/.test(detail) ? 'network' :
    api && status && status >= 200 && status < 300 ? 'response' :
    api ? 'api' : received ? 'after' : 'unknown';
  return readAwayFailure({kind, signal, status, elapsedMs, retry});
}
