import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { synthesizeSpeechFishDetailed } from './fishAudioTts';
import { getCachedTts, saveCachedTts } from './ttsCache';
vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => false }, CapacitorHttp: {} }));
vi.mock('./ttsCache', () => ({ hashTtsParams: () => 'fish-test', getCachedTts: vi.fn(), saveCachedTts: vi.fn(async () => {}) }));
vi.mock('./proxyWorker', () => ({ getProxyWorkerUrl: () => 'https://proxy.friedsully.com' }));
const char = { id: 'c', voiceProfile: { fishReferenceId: 'test-reference', fishModel: 's2-pro' } } as any;
const api = { fishAudioApiKey: 'test-only', fishAudioModel: 's2.1-pro', ttsProvider: 'fishaudio' } as any;
beforeEach(() => { vi.clearAllMocks(); vi.mocked(getCachedTts).mockResolvedValue(null); });
afterEach(() => vi.unstubAllGlobals());

it.each([
  ['s3-pro-free', undefined, undefined],
  ['s3-pro-free', 0.85, undefined],
  ['s2.1-pro-free', 0.85, undefined],
  ['s3-pro', undefined, { speed: 0.9 }],
  ['s3-pro', 0.85, { speed: 0.85 }],
])('sends custom speed only to models that accept it: %s with %s', async (fishModel, speed, prosody) => {
  vi.stubGlobal('window', { location: { protocol: 'https:', hostname: 'friedsully.com' } });
  const transport = vi.fn(async (_url: string, _init: RequestInit) => new Response(new Blob(['audio'], { type: 'audio/mpeg' })));
  vi.stubGlobal('fetch', transport);
  const result = await synthesizeSpeechFishDetailed('固定测试短句', { ...char, voiceProfile: { ...char.voiceProfile, fishModel, speed } }, api);
  expect(JSON.parse(String(transport.mock.calls[0][1].body)).prosody).toEqual(prosody);
  URL.revokeObjectURL(result.url);
});
