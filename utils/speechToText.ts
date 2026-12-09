/**
 * Unified speech-to-text (STT) — used by the Call app for voice input.
 *
 * API STT plus a separate Capacitor-only native speech bridge:
 *   - 'minimax'    → MiniMax official ASR (`POST /v1/speech_to_text`, model `asr-1.0`)
 *   - 'fishaudio'  → Fish Audio official ASR (`POST /v1/asr`, model `transcribe-1-pro`)
 *   - 'elevenlabs' → ElevenLabs official Scribe (`POST /v1/speech-to-text`, model `scribe_v2`)
 *   - legacy 'browser' → Capacitor native speech recognition only (no web fallback)
 *
 * Strict policy:
 *   - Paid STT providers are only selectable/usable when the corresponding official platform
 *     API Key is configured.
 *   - Never fall back to unrelated third-party dialogue LLM endpoints or non-MiniMax keys.
 */
import { Capacitor } from '@capacitor/core';
import type { APIConfig, SttProvider } from '../types';
import { normalizeApiKey } from './minimaxApiKey';
import { getMinimaxRegion, normalizeMinimaxRegion } from './minimaxEndpoint';
import { getProxyWorkerUrl } from './proxyWorker';
import { isStaticWebDeployment } from './staticWebDeployment';

export interface SttCallbacks {
  /** Fired repeatedly with the best-so-far transcript (interim + final, native system mode). */
  onPartial?: (text: string) => void;
  /** Optional actual PCM level for the call UI; system recognition exposes no PCM. */
  onAudioLevel?: (rms: number) => void;
  /** Native speech events, independent of the speed of transcript delivery. */
  onSpeechActivity?: (speaking: boolean) => void;
  /** Fired once with the final transcript when recognition settles. */
  onFinal?: (text: string) => void;
  /** Explicit archive consumers receive the actual WAV and successful transcript together. */
  onRecordedTranscript?: (blob: Blob, text: string) => void;
  beforeTranscribe?: () => Promise<void>;
  /** Fired when an API provider starts/finishes uploading & transcribing recorded audio. */
  onTranscribing?: (transcribing: boolean) => void;
  /** Fired on any recognition error (already turned into a friendly message). */
  onError?: (message: string) => void;
  /** Fired when the session ends for any reason (success, error, or stop). */
  onEnd?: () => void;
}

export interface SttSession {
  /** Stop listening (and trigger transcription for API providers). Safe to call multiple times. */
  stop: () => void;
  cancel?:()=>void;
}

export interface SttProviderOption {
  id: SttProvider;
  label: string;
  shortLabel: string;
  desc: string;
  keyHint: string;
}

const isNative = (): boolean => {
  try { return Capacitor.isNativePlatform(); } catch { return false; }
};

export const STT_PROVIDER_OPTIONS: SttProviderOption[] = ([
  {
    id: 'minimax',
    label: 'MiniMax ASR',
    shortLabel: 'MiniMax',
    desc: '海螺官方 asr-1.0 · 支持中/粤/英/日等多语种与中英混说',
    keyHint: '需先填写 MiniMax API Key',
  },
  {
    id: 'fishaudio',
    label: '鱼声 Fish ASR',
    shortLabel: '鱼声 Fish',
    desc: '官方 transcribe-1-pro · 口语与多语种转写准确',
    keyHint: '需先填写鱼声 Fish Audio Key',
  },
  {
    id: 'elevenlabs',
    label: 'ElevenLabs Scribe',
    shortLabel: 'ElevenLabs',
    desc: '官方 Scribe v2 · 90+ 语种高精度语音转写',
    keyHint: '需先填写 ElevenLabs API Key',
  },
  {
    id: 'browser', // Legacy persisted ID; only offered in a Capacitor native app.
    label: 'App 系统语音识别',
    shortLabel: '系统语音',
    desc: '使用当前原生 App 的系统语音桥，不调用网页浏览器识别',
    keyHint: '',
  },
] as SttProviderOption[]).filter(option => option.id !== 'browser' || isNative());

const useStaticWorker = (): boolean => {
  if (typeof window === 'undefined') return false;
  return isStaticWebDeployment(window.location.protocol, window.location.hostname);
};

/**
 * Check whether a baseUrl explicitly points to an official MiniMax API domain.
 * Prevents accidentally treating a third-party OpenAI/DeepSeek dialogue key as a MiniMax key.
 */
export const isOfficialMiniMaxBaseUrl = (baseUrl?: string | null): boolean => {
  const raw = (baseUrl || '').trim();
  if (!raw) return false;
  try {
    const parsed = new URL(raw.includes('://') ? raw : `https://${raw}`);
    return /(^|\.)(minimaxi\.com|minimax\.io|minimax\.cn|minimax\.chat)$/i.test(parsed.hostname);
  } catch {
    return /(minimaxi\.com|minimax\.io|minimax\.cn|minimax\.chat)/i.test(raw);
  }
};

/**
 * Strictly resolve MiniMax API Key for STT:
 * Only accepts dedicated `minimaxApiKey`, or main `apiKey` when `baseUrl` is an official MiniMax domain.
 */
export const resolveMiniMaxSttApiKey = (apiConfig?: Partial<APIConfig> | null): string => {
  if (!apiConfig) return '';
  const dedicated = normalizeApiKey(apiConfig.minimaxApiKey || '');
  if (dedicated) return dedicated;
  if (isOfficialMiniMaxBaseUrl(apiConfig.baseUrl)) {
    return normalizeApiKey(apiConfig.apiKey || '');
  }
  return '';
};

export const resolveFishAudioSttApiKey = (apiConfig?: Partial<APIConfig> | null): string =>
  normalizeApiKey(apiConfig?.fishAudioApiKey || '');

export const resolveElevenLabsSttApiKey = (apiConfig?: Partial<APIConfig> | null): string =>
  normalizeApiKey(apiConfig?.elevenLabsApiKey || '');

export const isSttProviderConfigured = (
  provider: SttProvider,
  apiConfig?: Partial<APIConfig> | null,
): boolean => {
  if (provider === 'browser') return isNative();
  if (provider === 'minimax') return Boolean(resolveMiniMaxSttApiKey(apiConfig));
  if (provider === 'fishaudio') return Boolean(resolveFishAudioSttApiKey(apiConfig));
  if (provider === 'elevenlabs') return Boolean(resolveElevenLabsSttApiKey(apiConfig));
  return false;
};

export const getConfiguredApiSttProviders = (
  apiConfig?: Partial<APIConfig> | null,
): Array<'minimax' | 'fishaudio' | 'elevenlabs'> => {
  const providers: Array<'minimax' | 'fishaudio' | 'elevenlabs'> = ['elevenlabs', 'fishaudio', 'minimax'];
  return providers.filter((p) => isSttProviderConfigured(p, apiConfig));
};

export const hasAnyApiSttConfigured = (apiConfig?: Partial<APIConfig> | null): boolean =>
  getConfiguredApiSttProviders(apiConfig).length > 0;

/**
 * Resolve the active STT provider:
 * 1. Use the configured explicit API, or legacy system bridge only in a native app.
 * 2. Otherwise, if the current `ttsProvider` has its STT Key configured, follow `ttsProvider`.
 * 3. Otherwise, pick the first configured API STT provider (`elevenlabs` -> `fishaudio` -> `minimax`).
 * 4. Native apps may use their existing system bridge; web returns null and asks for configuration.
 */
export const resolveSttProvider = (apiConfig?: Partial<APIConfig> | null): SttProvider | null => {
  const explicit = apiConfig?.sttProvider;
  if (explicit === 'browser' && isNative()) return 'browser';
  if (explicit && isSttProviderConfigured(explicit, apiConfig)) {
    return explicit;
  }

  const tts = apiConfig?.ttsProvider;
  if (tts === 'elevenlabs' || tts === 'fishaudio' || tts === 'minimax') {
    if (isSttProviderConfigured(tts, apiConfig)) {
      return tts;
    }
  }

  const configured = getConfiguredApiSttProviders(apiConfig);
  if (configured.length > 0) return configured[0];

  return isNative() ? 'browser' : null;
};

export const getSttProviderLabel = (provider: SttProvider | null): string =>
  STT_PROVIDER_OPTIONS.find((o) => o.id === provider)?.shortLabel || provider || '未配置';

/** Whether microphone audio capture (`getUserMedia`) is available for API STT. */
export const isAudioRecordingSupported = (): boolean =>
  typeof navigator !== 'undefined' &&
  !!navigator.mediaDevices &&
  typeof navigator.mediaDevices.getUserMedia === 'function';

/** Whether voice input is usable in the current environment. */
export const isSttSupported = (apiConfig?: Partial<APIConfig> | null): boolean => {
  if (hasAnyApiSttConfigured(apiConfig) && isAudioRecordingSupported()) return true;
  return isNative();
};

const friendlyNativeError = (raw: string, hasPaidConfigured: boolean): string => {
  const suffix = hasPaidConfigured
    ? '可在「通话偏好」或「设置 → 其他 API」切换为已配置的付费语音识别'
    : '可在「设置 → 其他 API」配置 ElevenLabs、鱼声 Fish 或 MiniMax Key 开启高精度语音转文字';
  if (/not-allowed|permission|denied/i.test(raw)) return '麦克风权限被拒绝，请在浏览器或系统设置里放行';
  if (/no-speech/i.test(raw)) return '没听清，再试一次？';
  if (/audio-capture/i.test(raw)) return '找不到可用麦克风';
  if (/network|service-not-allowed/i.test(raw)) return `当前系统语音服务不可用，${suffix}`;
  return `语音识别不可用（${raw || 'unknown'}），${suffix}`;
};

/**
 * Downsample mono Float32 PCM samples to targetSampleRate (default 16kHz)
 * and encode as a 16-bit PCM WAV Blob (`audio/wav`).
 */
export const encodeWavFromFloat32 = (
  samples: Float32Array,
  sourceSampleRate: number,
  targetSampleRate = 16000,
): Blob => {
  const srcRate = Math.max(1, Math.floor(sourceSampleRate || targetSampleRate));
  const dstRate = Math.max(1, Math.floor(targetSampleRate));

  let resampled: Float32Array;
  if (srcRate === dstRate || samples.length === 0) {
    resampled = samples;
  } else {
    const ratio = srcRate / dstRate;
    const newLength = Math.max(1, Math.round(samples.length / ratio));
    resampled = new Float32Array(newLength);
    for (let i = 0; i < newLength; i += 1) {
      const start = Math.floor(i * ratio);
      const end = Math.min(samples.length, Math.max(start + 1, Math.floor((i + 1) * ratio)));
      let sum = 0;
      for (let j = start; j < end; j += 1) {
        sum += samples[j];
      }
      resampled[i] = sum / (end - start);
    }
  }

  const numSamples = resampled.length;
  const buffer = new ArrayBuffer(44 + numSamples * 2);
  const view = new DataView(buffer);

  const writeString = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i += 1) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeString(0, 'RIFF');
  view.setUint32(4, 36 + numSamples * 2, true);
  writeString(8, 'WAVE');
  writeString(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true);  // PCM format = 1
  view.setUint16(22, 1, true);  // Mono = 1 channel
  view.setUint32(24, dstRate, true);
  view.setUint32(28, dstRate * 2, true); // byte rate (sampleRate * blockAlign)
  view.setUint16(32, 2, true);  // block align (1 channel * 2 bytes)
  view.setUint16(34, 16, true); // bits per sample = 16
  writeString(36, 'data');
  view.setUint32(40, numSamples * 2, true);

  let offset = 44;
  for (let i = 0; i < numSamples; i += 1) {
    const clamped = Math.max(-1, Math.min(1, resampled[i]));
    view.setInt16(offset, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true);
    offset += 2;
  }

  return new Blob([buffer], { type: 'audio/wav' });
};

const shouldRetryWithWorker = (res: Response): boolean => {
  if (res.status === 404 || res.status === 405) return true;
  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  return contentType.includes('text/html') || contentType.includes('application/xhtml+xml');
};

const postSttMultipart = async (
  localProxyPath: string,
  workerPath: string,
  buildFormData: () => FormData,
  headers: Record<string, string>,
  noRetry = false,
): Promise<Response> => {
  const workerUrl = `${getProxyWorkerUrl()}${workerPath}`;
  if (isNative() || useStaticWorker()) {
    return fetch(workerUrl, {
      method: 'POST',
      headers,
      body: buildFormData(),
    });
  }

  if(noRetry) return fetch(localProxyPath,{method:'POST',headers,body:buildFormData()});
  try {
    const res = await fetch(localProxyPath, {
      method: 'POST',
      headers,
      body: buildFormData(),
    });
    if (shouldRetryWithWorker(res)) {
      return fetch(workerUrl, {
        method: 'POST',
        headers,
        body: buildFormData(),
      });
    }
    return res;
  } catch {
    return fetch(workerUrl, {
      method: 'POST',
      headers,
      body: buildFormData(),
    });
  }
};

const extractApiErrorDetail = (rawText: string): string => {
  const trimmed = (rawText || '').trim();
  if (!trimmed) return '';
  try {
    const parsed = JSON.parse(trimmed);
    const msg =
      parsed?.error?.message ||
      parsed?.base_resp?.status_msg ||
      parsed?.detail?.message ||
      (typeof parsed?.detail === 'string' ? parsed.detail : '') ||
      parsed?.message ||
      parsed?.error;
    if (typeof msg === 'string' && msg.trim()) return msg.trim();
  } catch {
    // plain text
  }
  return trimmed.slice(0, 180);
};

const formatSttHttpError = (providerLabel: string, status: number, rawText: string): string => {
  const detail = extractApiErrorDetail(rawText);
  const lower = detail.toLowerCase();
  if (status === 401 || lower.includes('invalid api key') || lower.includes('unauthorized') || lower.includes('authorized_error')) {
    return `${providerLabel} API Key 无效或未开通语音识别权限，请前往「设置 → 其他 API」检查`;
  }
  if (status === 402 || lower.includes('insufficient_balance') || lower.includes('quota') || lower.includes('credits') || lower.includes('payment')) {
    return `${providerLabel} 账户余额或配额不足`;
  }
  if (status === 403) {
    return `${providerLabel} 拒绝访问，请检查 Key 权限`;
  }
  if (status === 429 || lower.includes('rate_limit') || lower.includes('too many requests')) {
    return `${providerLabel} 请求过于频繁，请稍后再试`;
  }
  return `${providerLabel} 语音转写失败 (HTTP ${status})${detail ? `：${detail}` : ''}`;
};

/**
 * Strip Fish Audio `transcribe-1-pro` speaker turn prefixes such as `<|speaker:0|>`.
 */
export const cleanFishAsrText = (raw: string): string =>
  (raw || '').replace(/<\|speaker:\d+\|>/gi, '').replace(/\s+/g, ' ').trim();

/**
 * Send a recorded WAV blob to the specified paid STT provider and return the transcript.
 */
export async function transcribeAudioWithProvider(
  wavBlob: Blob,
  provider: 'minimax' | 'fishaudio' | 'elevenlabs',
  lang: string,
  apiConfig?: Partial<APIConfig> | null,
  options?: {noRetry?:boolean},
): Promise<string> {
  const normalizedLang = (lang || '').trim().toLowerCase();

  if (provider === 'minimax') {
    const apiKey = resolveMiniMaxSttApiKey(apiConfig);
    if (!apiKey) {
      throw new Error('未配置官方 MiniMax API Key，请在「设置 → 其他 API」填写，或切换至 ElevenLabs / 鱼声 Fish');
    }
    const region = normalizeMinimaxRegion(apiConfig?.minimaxRegion || getMinimaxRegion());
    const headers: Record<string, string> = {
      Authorization: `Bearer ${apiKey}`,
      'X-MiniMax-Region': region,
    };
    if (normalizedLang === 'yue') {
      headers['language'] = 'yue';
    }

    const res = await postSttMultipart(
      '/api/minimax/stt',
      `/minimax/stt?region=${encodeURIComponent(region)}`,
      () => {
        const form = new FormData();
        form.append('model', 'asr-1.0');
        form.append('response_format', 'json');
        form.append('file', wavBlob, 'speech.wav');
        return form;
      },
      headers,
      options?.noRetry,
    );

    const rawText = await res.text();
    if (!res.ok) {
      throw new Error(formatSttHttpError('MiniMax ASR', res.status, rawText));
    }

    let data: any;
    try {
      data = JSON.parse(rawText);
    } catch {
      throw new Error('MiniMax ASR 返回格式异常');
    }
    if (data?.type === 'error' || data?.error) {
      throw new Error(formatSttHttpError('MiniMax ASR', Number(data?.error?.http_code) || 400, rawText));
    }
    if (data?.base_resp?.status_code && data.base_resp.status_code !== 0) {
      throw new Error(formatSttHttpError('MiniMax ASR', 400, rawText));
    }
    return String(data?.text || '').trim();
  }

  if (provider === 'fishaudio') {
    const apiKey = resolveFishAudioSttApiKey(apiConfig);
    if (!apiKey) {
      throw new Error('未配置鱼声 Fish Audio API Key，请在「设置 → 其他 API」填写');
    }
    const model = 'transcribe-1-pro';
    const res = await postSttMultipart(
      '/api/fishaudio/stt',
      `/fishaudio/stt?model=${encodeURIComponent(model)}`,
      () => {
        const form = new FormData();
        form.append('audio', wavBlob, 'speech.wav');
        form.append('ignore_timestamps', 'true');
        form.append('tag_audio_events', 'false');
        if (normalizedLang === 'yue') {
          form.append('language', 'yue');
        }
        return form;
      },
      {
        Authorization: `Bearer ${apiKey}`,
        model,
      },
      options?.noRetry,
    );

    const rawText = await res.text();
    if (!res.ok) {
      throw new Error(formatSttHttpError('鱼声 Fish ASR', res.status, rawText));
    }

    let data: any;
    try {
      data = JSON.parse(rawText);
    } catch {
      throw new Error('鱼声 Fish ASR 返回格式异常');
    }
    return cleanFishAsrText(String(data?.text || ''));
  }

  // provider === 'elevenlabs'
  const apiKey = resolveElevenLabsSttApiKey(apiConfig);
  if (!apiKey) {
    throw new Error('未配置 ElevenLabs API Key，请在「设置 → 其他 API」填写');
  }

  const res = await postSttMultipart(
    '/api/elevenlabs/stt',
    '/elevenlabs/stt',
    () => {
      const form = new FormData();
      form.append('model_id', 'scribe_v2');
      form.append('tag_audio_events', 'false');
      if (normalizedLang === 'yue') {
        form.append('language_code', 'yue');
      }
      form.append('file', wavBlob, 'speech.wav');
      return form;
    },
    {
      'xi-api-key': apiKey,
    },
    options?.noRetry,
  );

  const rawText = await res.text();
  if (!res.ok) {
    throw new Error(formatSttHttpError('ElevenLabs Scribe', res.status, rawText));
  }

  let data: any;
  try {
    data = JSON.parse(rawText);
  } catch {
    throw new Error('ElevenLabs Scribe 返回格式异常');
  }
  return String(data?.text || '').trim();
}

const MAX_RECORDING_MS = 60_000;
const MIN_RECORDING_SAMPLES_AT_16K = 3200; // ~0.2s

const startApiStt = async (
  provider: 'minimax' | 'fishaudio' | 'elevenlabs',
  lang: string,
  apiConfig: Partial<APIConfig> | null | undefined,
  cb: SttCallbacks,
): Promise<SttSession> => {
  if (!isAudioRecordingSupported()) {
    cb.onError?.('当前环境不支持麦克风录音，请检查浏览器权限或改用 HTTPS 访问');
    cb.onEnd?.();
    return { stop: () => {} };
  }

  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
    });
  } catch (e: any) {
    cb.onError?.(friendlyNativeError(e?.name || e?.message || 'permission-denied', true));
    cb.onEnd?.();
    return { stop: () => {} };
  }

  const AudioCtx = (window as any).AudioContext || (window as any).webkitAudioContext;
  if (!AudioCtx) {
    stream.getTracks().forEach((t) => t.stop());
    cb.onError?.('当前浏览器不支持 WebAudio 录音');
    cb.onEnd?.();
    return { stop: () => {} };
  }

  const audioCtx: AudioContext = new AudioCtx();
  if (audioCtx.state === 'suspended') {
    await audioCtx.resume().catch(() => {});
  }

  const source = audioCtx.createMediaStreamSource(stream);
  const processor = audioCtx.createScriptProcessor(4096, 1, 1);
  const recordedChunks: Float32Array[] = [];
  let totalSamples = 0;
  let stopped = false;

  processor.onaudioprocess = (event: AudioProcessingEvent) => {
    if (stopped) return;
    const input = event.inputBuffer.getChannelData(0);
    const copy = new Float32Array(input.length);
    copy.set(input);
    recordedChunks.push(copy);
    totalSamples += copy.length;
    if (cb.onAudioLevel) {
      let sum = 0, squares = 0;
      for (const value of copy) { sum += value; squares += value * value; }
      cb.onAudioLevel(Math.sqrt(Math.max(0, squares / copy.length - (sum / copy.length) ** 2)));
    }
  };

  source.connect(processor);
  processor.connect(audioCtx.destination);

  let cancelled=false;
  const stopRecordingAndTranscribe = async () => {
    if (stopped) return;
    stopped = true;
    window.clearTimeout(autoStopTimer);

    try {
      processor.disconnect();
      source.disconnect();
    } catch { /* ignore */ }
    stream.getTracks().forEach((t) => t.stop());
    const sampleRate = audioCtx.sampleRate || 48000;
    audioCtx.close().catch(() => {});

    if(cancelled){recordedChunks.length=0;return;}
    const merged = new Float32Array(totalSamples);
    let offset = 0;
    for (const chunk of recordedChunks) {
      merged.set(chunk, offset);
      offset += chunk.length;
    }

    const estimated16kSamples = Math.round((totalSamples / sampleRate) * 16000);
    if (estimated16kSamples < MIN_RECORDING_SAMPLES_AT_16K) {
      cb.onError?.('录音时间太短啦，点一下麦克风开始说话，说完再点一下结束识别');
      cb.onEnd?.();
      return;
    }

    cb.onTranscribing?.(true);
    try {
      const wavBlob = encodeWavFromFloat32(merged, sampleRate, 16000);
      await cb.beforeTranscribe?.();
      if(cancelled)return;
      const transcript = await transcribeAudioWithProvider(wavBlob, provider, lang, apiConfig, cb.beforeTranscribe ? {noRetry:true}:undefined);
      if(cancelled)return;
      if (transcript) {
        cb.onRecordedTranscript?.(wavBlob,transcript);
        cb.onFinal?.(transcript);
      } else {
        cb.onError?.('没听清刚才那句话，请靠近麦克风再试一次');
      }
    } catch (err: any) {
      cb.onError?.(err?.message || '语音转写失败');
    } finally {
      cb.onTranscribing?.(false);
      cb.onEnd?.();
    }
  };

  const autoStopTimer = window.setTimeout(() => {
    void stopRecordingAndTranscribe();
  }, MAX_RECORDING_MS);

  return {
    cancel:()=>{cancelled=true;void stopRecordingAndTranscribe();},
    stop: () => {
      void stopRecordingAndTranscribe();
    },
  };
};

const startNative = async (lang: string, cb: SttCallbacks, hasPaidConfigured: boolean): Promise<SttSession> => {
  const { SpeechRecognition } = await import('@capacitor-community/speech-recognition');

  const perm = await SpeechRecognition.checkPermissions().catch(() => ({ speechRecognition: 'prompt' as const }));
  if (perm.speechRecognition !== 'granted') {
    const req = await SpeechRecognition.requestPermissions();
    if (req.speechRecognition !== 'granted') throw new Error('麦克风权限被拒绝');
  }

  let lastPartial = '';
  let ended = false;
  const handle = await SpeechRecognition.addListener('partialResults', (data: any) => {
    const m = data?.matches?.[0];
    if (m) { lastPartial = m; cb.onPartial?.(m); }
  });

  const finish = (finalText: string, errMsg?: string) => {
    if (ended) return;
    ended = true;
    handle.remove();
    if (errMsg) cb.onError?.(friendlyNativeError(errMsg, hasPaidConfigured));
    else if (finalText) cb.onFinal?.(finalText);
    cb.onEnd?.();
  };

  SpeechRecognition.start({ language: lang, partialResults: true, popup: false, maxResults: 1 })
    .then((res: any) => finish((res?.matches?.[0] || lastPartial || '').trim()))
    .catch((e: any) => finish('', e?.message || 'native-error'));

  return { stop: () => { SpeechRecognition.stop().catch(() => { /* ignore */ }); } };
};

/**
 * Start a speech-to-text session using a configured API, or the existing Capacitor system bridge.
 */
export const startStt = async (
  lang: string,
  cb: SttCallbacks,
  apiConfig?: Partial<APIConfig> | null,
): Promise<SttSession> => {
  const language = lang || 'zh-CN';
  const provider = resolveSttProvider(apiConfig);
  if (provider === 'minimax' || provider === 'fishaudio' || provider === 'elevenlabs') {
    return startApiStt(provider, language, apiConfig, cb);
  }
  const hasPaid = hasAnyApiSttConfigured(apiConfig);
  if (isNative()) return startNative(language, cb, hasPaid);
  cb.onError?.('请先在设置中配置 ElevenLabs、鱼声 Fish 或 MiniMax 语音转文字；网页不再使用浏览器自带识别');
  cb.onEnd?.();
  return { stop: () => {} };
};
