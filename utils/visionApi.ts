import { normalizeReasoningEffort, withReasoningEffort } from './reasoningEffort';
import { prepareStickerVisionImage } from './stickerVisionImage';
import {readRealMedia} from '../features/experience/format';
import { getShareCardImageUrls } from './shareCardImages';
import type { ApiPreset, Message, VisionApiConfig } from '../types';
import { createOutputLimitError, isEmptyCompletionAtOutputLimit, MIN_FIXED_OUTPUT_TOKENS } from './outputLimit';
import { DB } from './db';
import { extractContent, safeFetchJson } from './safeApi';
import { extractApiTokenUsage } from './apiCallLog';
import { normalizeApiBaseUrl, normalizeApiCredential, normalizeApiModel } from './apiConfigNormalize';
import { isBlobRef } from './blobRef';

export const VISION_DESCRIPTION_METADATA_KEY = 'visionDescription';

/** 设置页测试识图能力时发送的 48×48 白底紫色圆点 PNG。 */
export const VISION_API_TEST_IMAGE_DATA_URL = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAADAAAAAwCAYAAABXAvmHAAAAAXNSR0IArs4c6QAAAARnQU1BAACxjwv8YQUAAAAJcEhZcwAADsMAAA7DAcdvqGQAAADKSURBVGhD7Y+5DQMxDASvLtfmll2DDQYHHDYwfxGCdoBJFGg513dzLnzYDQZMw4BpGDANA568Xx+zVZQE4HEes6QC8JiMUcIBeECFEUIBOFypF3cADnbowRWAQ51aOScAB1Zo4YwA/HilGgzoVoMB3WqoAfjhajXUAAE/XakGA7rVYEC3GqYAAT9eoYVzAgQc6NTKWQECDnXowR0g4GClXkIBAg5XGCEcIOABGaOkAm7wGI9ZSgJu8Lh/VlEaMAEDpmHANAyYZvuAH2hIrK7auxVfAAAAAElFTkSuQmCC';

const VISION_PROMPT = `请准确、具体地描述图片中实际可见的内容，供另一个无法看图的对话模型理解。
请覆盖主体、动作、场景、重要物品、画面中的文字或界面信息；不要猜测画面外的信息，不要寒暄，只输出描述正文。`;

/**
 * 这个值还能拿去识图吗。三种形态都算数：内嵌的 data URL、网络地址，以及本机存的
 * 图片令牌（`blobref:`，二进制在 blob_assets 里，见 utils/blobRef.ts）——令牌发出去
 * 之前会由网络出口统一还原成 data URL（utils/apiBlobRefs.ts），这里只负责别把它
 * 误判成「图没了」。
 *
 * 判漏的后果是静默的：图明明在，识图这步却直接跳过或报「图片数据不可用」，
 * 界面上一点征兆都没有。
 */
const canDescribeImage = (value: unknown): value is string =>
  typeof value === 'string' && (/^(data:image\/|https?:\/\/)/i.test(value) || isBlobRef(value));

const inFlightDescriptions = new Map<string, Promise<string>>();

/** 把一份通用模型预设填入独立识图配置，不改变主 API 当前选择。 */
export const visionApiConfigFromPreset = (preset: ApiPreset, enabled = true): VisionApiConfig => ({
  enabled,
  reasoningEffort: normalizeReasoningEffort(preset.config.reasoningEffort),
  stream: preset.config.stream === true,
  baseUrl: normalizeApiBaseUrl(preset.config.baseUrl),
  apiKey: normalizeApiCredential(preset.config.apiKey),
  model: normalizeApiModel(preset.config.model),
});

export function isLocalVisionEndpoint(url: string): boolean {
  try {
    const { protocol, hostname } = new URL(url);
    if (protocol !== 'http:' && protocol !== 'https:') return false;
    if (['localhost', '127.0.0.1', '[::1]', '0.0.0.0'].includes(hostname) || hostname.endsWith('.local')) return true;
    // 只匹配完整的局域网 IPv4，不能仅凭域名前缀放行。
    return /^(?:192\.168|10\.\d+|172\.(?:1[6-9]|2\d|3[01]))\.\d+\.\d+$/.test(hostname);
  } catch {
    return false;
  }
}

export const isVisionApiReady = (config?: VisionApiConfig | null): config is VisionApiConfig =>
  config?.enabled === true
  && !!config.baseUrl?.trim()
  && (!!config.apiKey?.trim() || isLocalVisionEndpoint(config.baseUrl))
  && !!config.model?.trim();

export const readVisionDescription = (message: Message): string => {
  const value = message.metadata?.[VISION_DESCRIPTION_METADATA_KEY];
  return typeof value === 'string' ? value.trim() : '';
};

const cleanDescription = (value: string): string => value
  .replace(/^\s*\[?图片\s*[：:]\s*/i, '')
  .replace(/\]\s*$/i, '')
  .replace(/\s+/g, ' ')
  .trim()
  .slice(0, 4000);

/** 调用 OpenAI 兼容视觉端点，把一张图片变成可交给纯文本模型的描述。 */
export async function describeImageWithVisionApi(
  imageUrl: string,
  config: VisionApiConfig,
  options?: { appId?: 'settings'|'groupchat'; appName?: string; purpose?: string; noRetry?: boolean; signal?: AbortSignal; charId?: string; beforeRequest?: () => Promise<void>; onUsage?: (usage: ReturnType<typeof extractApiTokenUsage>) => void },
): Promise<string> {
  if (!isVisionApiReady(config)) {
    throw new Error('识图 API 已开启，但 URL、Key 或 Model 尚未填写完整');
  }
  if (!canDescribeImage(imageUrl)) {
    throw new Error('图片数据不可用，无法调用识图 API');
  }

  const existing = options ? undefined : inFlightDescriptions.get(imageUrl);
  if (existing) return existing;

  const request = (async () => {
    await options?.beforeRequest?.();
    options?.signal?.throwIfAborted();
    const baseUrl = config.baseUrl.trim().replace(/\/+$/, '');
    const stream = config.stream === true;
    const meta = options?.appId === 'groupchat' ? {appId:'groupchat', appName:'群聊', purpose:'群聊识图'}
      : options?.appId === 'settings' ? {appId:'settings', appName:options.appName || '设置', purpose:options.purpose || '测试连接'}
      : options ? {appId:'yiyu', appName:'一隅', charId:options.charId, purpose:'照片描述'}
      : {appName:'消息', purpose:'识图'};
    const data = await safeFetchJson(`${baseUrl}/chat/completions`, {
      method: 'POST',
      ...(options?.signal ? {signal: options.signal} : {}),
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${config.apiKey?.trim() || 'sk-none'}`,
      },
      body: JSON.stringify(withReasoningEffort({
        model: config.model.trim(),
        messages: [{
          role: 'user',
          content: [
            { type: 'text', text: VISION_PROMPT },
            { type: 'image_url', image_url: { url: imageUrl } },
          ],
        }],
        temperature: 0,
        max_tokens: MIN_FIXED_OUTPUT_TOKENS,
        stream,
      }, config)),
    }, 0, 60_000, { ...meta, slotStream: stream });

    options?.onUsage?.(extractApiTokenUsage(data));
    if (isEmptyCompletionAtOutputLimit(data)) {
      throw createOutputLimitError({ maxTokens: MIN_FIXED_OUTPUT_TOKENS, fixed: true });
    }
    const description = cleanDescription(extractContent(data));
    if (!description) throw new Error('识图 API 没有返回图片描述');
    return description;
  })();

  if (!options) inFlightDescriptions.set(imageUrl, request);
  try {
    return await request;
  } finally {
    if (!options) inFlightDescriptions.delete(imageUrl);
  }
}

/**
 * 为聊天历史里的图片补齐识图描述。
 *
 * 描述写回消息 metadata，因此同一条图片消息后续聊天、重 roll、主动消息都只识别一次；
 * 同一批里内容完全相同的图片也会复用第一次结果。
 */
export async function materializeVisionDescriptions(
  messages: Message[],
  config?: VisionApiConfig | null,
  options?: {includeEmojis?: boolean; appId?:'groupchat';appName?:string;purpose?:string},
): Promise<Message[]> {
  if (config?.enabled !== true) return messages;
  if (!isVisionApiReady(config)) {
    throw new Error('识图 API 已开启，但 URL、Key 或 Model 尚未填写完整');
  }

  const descriptionByImage = new Map<string, string>();
  const prepared: Message[] = [];

  for (const message of messages) {
    if(readRealMedia(message.metadata?.realMedia)){
      if(readVisionDescription(message)){prepared.push(message);continue;}
      const media=readRealMedia(message.metadata!.realMedia)!;const descriptions:string[]=[];for(const f of media.frames){const description=descriptionByImage.get(f.image)||await describeImageWithVisionApi(f.image,config,options?.appId?options:undefined);descriptionByImage.set(f.image,description);descriptions.push(`${f.timeSeconds.toFixed(1)}秒：${description}`);}
      const metadata={...message.metadata,visionDescription:descriptions.join('\n'),visionRecognizedAt:Date.now(),visionModel:config.model.trim()};await DB.updateMessageMetadata(message.id,prev=>({...prev,...metadata}));prepared.push({...message,metadata});continue;
    }
    if(message.type==='friend_feed_share_card') {
      const share=message.metadata?.friendFeedShare;
      if(!share?.imagesEnabled || !Array.isArray(share.imageRefs) || readVisionDescription(message)) {prepared.push(message);continue;}
      const refs=share.imageRefs.filter((r:unknown)=>typeof r==='string'&&(isBlobRef(r)||r.startsWith('data:image/'))).slice(0,18);
      const descriptions:string[]=[];
      for(const [index,ref] of refs.entries()){
        const description=descriptionByImage.get(ref)||await describeImageWithVisionApi(ref,config,options?.appId?options:undefined);
        descriptionByImage.set(ref,description);descriptions.push(`配图 ${index+1}：${description}`);
      }
      if(!descriptions.length){prepared.push(message);continue;}
      const metadata={...message.metadata,visionDescription:descriptions.join('\n'),visionRecognizedAt:Date.now(),visionModel:config.model.trim()};
      await DB.updateMessageMetadata(message.id,prev=>({...prev,...metadata}));prepared.push({...message,metadata});continue;
    }
    if (message.type === 'xhs_card' || message.type === 'webpage_card') {
      if (readVisionDescription(message)) { prepared.push(message); continue; }
      const refs = getShareCardImageUrls(message);
      if (!refs.length) { prepared.push(message); continue; }
      const descriptions: string[] = [];
      for (const [index, ref] of refs.entries()) {
        try {
          const description = descriptionByImage.get(ref) || await describeImageWithVisionApi(ref, config);
          descriptionByImage.set(ref, description);
          descriptions.push(`配图 ${index + 1}：${description}`);
        } catch (error) {
          console.warn('[share vision] Unable to describe shared image', index + 1, error);
        }
      }
      if (!descriptions.length) { prepared.push(message); continue; }
      const metadata = { ...message.metadata, visionDescription: descriptions.join('\n'), visionRecognizedAt: Date.now(), visionModel: config.model.trim() };
      await DB.updateMessageMetadata(message.id, prev => ({ ...(prev || {}), ...metadata }));
      prepared.push({ ...message, metadata });
      continue;
    }
    if (message.type !== 'image' && !(options?.includeEmojis && message.type === 'emoji')) {
      prepared.push(message);
      continue;
    }

    const cached = readVisionDescription(message);
    if (cached) {
      descriptionByImage.set(message.content, cached);
      prepared.push(message);
      continue;
    }

    const imageUrl = typeof message.content === 'string' ? message.content : '';
    // 纯文字备份会保留 image 消息但移除原图数据；这种历史沿用“图片已不可用”占位，
    // 不能因为新开了识图 API 就让整轮聊天失败。
    if (!canDescribeImage(imageUrl)) {
      prepared.push(message);
      continue;
    }
    const cachedImage = descriptionByImage.get(imageUrl);
    const requestUrl = message.type === 'emoji' && !cachedImage ? await prepareStickerVisionImage(imageUrl) : imageUrl;
    if (!requestUrl) {
      prepared.push(message);
      continue;
    }
    const description = cachedImage || await describeImageWithVisionApi(requestUrl,config,options?.appId?options:undefined);
    descriptionByImage.set(imageUrl, description);

    const metadata = {
      ...(message.metadata || {}),
      [VISION_DESCRIPTION_METADATA_KEY]: description,
      visionRecognizedAt: Date.now(),
      visionModel: config.model.trim(),
    };
    // 先写回 DB 再调用主模型：下一轮与刷新页面后都会直接命中，不重复扣识图额度。
    await DB.updateMessageMetadata(message.id, prev => ({ ...(prev || {}), ...metadata }));
    prepared.push({ ...message, metadata });
  }

  return prepared;
}
