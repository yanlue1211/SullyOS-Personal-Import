import type {APIConfig, CharacterProfile, CompanionVideoApiConfig} from '../../types';
import type {ListeningDiagnostics} from './listening';
import {safeFetchJson,extractContent} from '../safeApi';
import {blobDataUrl} from './capture';
import {companionVideoEndpoint,videoRequestParameters,isOfficialCompanionMiniMax} from './videoProviders';
import {companionTestVideo} from './testMedia';
import referenceClipUrl from './reference-shapes.mp4?url';
type Endpoint = Pick<APIConfig,'baseUrl'|'apiKey'|'model'>;
export interface CompanionTestResult { summary: string; detail?: string }
export type CompanionTestProgress = (message: string, diagnostics?: ListeningDiagnostics) => void;
export type CompanionTestRun = (signal: AbortSignal, progress: CompanionTestProgress) => Promise<CompanionTestResult>;
async function probe(api: Endpoint, body: object, signal: AbortSignal, char?: CharacterProfile, endpoint?: string) {
  const url = new URL(api.baseUrl.trim());
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new Error('请填写有效的 HTTP(S) API 地址');
  if (!api.model.trim()) throw new Error('请填写模型 ID');
  const response = await safeFetchJson(endpoint ?? `${api.baseUrl.trim().replace(/\/+$/, '')}/chat/completions`, {
    method: 'POST', signal, ...(endpoint ? { redirect: 'error' as const, credentials: 'omit' as const } : {}),
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${api.apiKey}` },
    body: JSON.stringify({ model: api.model, ...body }),
  }, 0, 60_000, { appId: 'companion', appName: '同行', charId: char?.id, charName: char?.name, purpose: '测试连接' });
  signal.throwIfAborted();
  const text = extractContent(response).trim();
  if (!text) throw new Error('接口已响应，但没有返回正文；请检查模型、输出额度或思考参数');
  return text;
}

export async function testCompanionVideo(api: CompanionVideoApiConfig, signal: AbortSignal, progress: (text: string) => void, char?: CharacterProfile) {
  progress('正在生成 2 秒图形样片，不使用摄像头');
  const clip = await companionTestVideo(signal), url = await blobDataUrl(clip.blob, signal);
  progress('样片已生成，正在请求视频模型');
  return sendVideoTest(api, signal, url, clip.blob.size, char);
}

export async function testMiniMaxReferenceVideo(api: CompanionVideoApiConfig, signal: AbortSignal, progress: (text: string) => void) {
  if (!isOfficialCompanionMiniMax(api)) {
    throw new Error('MiniMax 共享 Key 仅用于所选地区的官方视频地址');
  }
  // The bundled H.264 clip has four seconds per scene and regular keyframes.
  signal.throwIfAborted();
  const response = await fetch(referenceClipUrl, { signal });
  if (!response.ok) throw new Error('无法读取标准样片，请刷新测试站后重试');
  const clip = await response.blob();
  const url = await blobDataUrl(clip.slice(0, clip.size, 'video/mp4'), signal);
  progress('正在向 MiniMax 发送 8 秒标准样片');
  return sendVideoTest(api, signal, url, clip.size);
}

async function sendVideoTest(api: CompanionVideoApiConfig, signal: AbortSignal, url: string, bytes: number, char?: CharacterProfile) {
  signal.throwIfAborted();
  const endpoint = companionVideoEndpoint(api);
  const checkMiniMax = isOfficialCompanionMiniMax(api);
  const started = performance.now();
  const receipt = () => {
    if (!checkMiniMax) return '';
    const observed = performance.getEntriesByName?.(endpoint, 'resource').some(entry => entry.startTime >= started);
    return `样片 ${bytes} 字节 · ${observed ? '浏览器网络记录' : '请求目标（浏览器未提供网络记录）'} api.minimax.cn · 禁止重定向`;
  };
  let detail: string;
  try { detail = await probe(api, { stream: false, ...videoRequestParameters(api), messages: [{ role: 'user', content: [
    { type: 'video_url', video_url: { url, ...(['doubao', 'minimax'].includes(api.provider ?? '') ? { fps: 1 } : {}) } },
    { type: 'text', text: '请按先后顺序，简短描述这段视频中形状和颜色的变化。' },
  ] }] }, signal, char, endpoint); }
  catch (error) {
    signal.throwIfAborted();
    if (!checkMiniMax) throw error;
    throw new Error(`${error instanceof Error ? error.message : '视频请求失败'} · ${receipt()}`);
  }
  return { summary: '已收到视频描述，请核对是否为红色圆形 → 蓝色方形', detail: [detail, receipt()].filter(Boolean).join('\n\n') };
}

/** Provider errors can echo credentials. Redact before rendering, copying or keeping results in UI state. */
export function redactCompanionTestText(text: string, config: unknown) {
  const secrets: string[] = [];
  const scan = (value: unknown) => {
    if (!value || typeof value !== 'object') return;
    for (const [key, item] of Object.entries(value)) {
      if (typeof item === 'string' && /key|token|secret|password/i.test(key) && item.trim()) secrets.push(item, encodeURIComponent(item));
      else if (item && typeof item === 'object') scan(item);
    }
  };
  scan(config);
  for (const secret of secrets.sort((a, b) => b.length - a.length)) text = text.split(secret).join('[已隐藏凭据]');
  return text.replace(/https?:\/\/[^\s<>"']+/g, '[接口地址]').slice(0, 1600);
}
