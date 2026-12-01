import { DB } from '../../../utils/db';
import { deleteBlobRefIfUnreferenced, getBlobForRef, isBlobRef, putImageBlob } from '../../../utils/blobRef';
import { withAssetReferenceLock } from '../../../utils/assetReferenceLock';

// Existing assets + blob_assets: full/media backups and GC already traverse both stores.
export const VOICE_REFERENCE_KEY = 'personal_voice_reference_v1';
export const VOICE_REFERENCE_CHANGED = 'personal-voice-reference-changed';
export interface VoiceReference {
  version: 1;
  audioRef: string;
  enabled: boolean;
  seconds: number;
  updatedAt: number;
}
function changed() {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(VOICE_REFERENCE_CHANGED));
}
export async function getVoiceReference(): Promise<VoiceReference | null> {
  const raw = await DB.getAsset(VOICE_REFERENCE_KEY);
  if (!raw) return null;
  let value: VoiceReference;
  try { value = JSON.parse(raw); } catch { throw new Error('平常语气参照记录损坏，请重新录制'); }
  if (value?.version !== 1 || !isBlobRef(value.audioRef) || typeof value.enabled !== 'boolean'
    || !Number.isFinite(value.seconds) || value.seconds <= 0 || value.seconds > 30) {
    throw new Error('平常语气参照记录无效，请重新录制');
  }
  return value;
}
export async function loadEnabledVoiceReference(): Promise<{ record: VoiceReference; blob: Blob } | null> {
  const record = await getVoiceReference();
  if (!record?.enabled) return null;
  const blob = await getBlobForRef(record.audioRef);
  if (!blob?.size) throw new Error('已开启的平常语气参照音频缺失，请到音频设置重录或关闭参照后重试');
  return { record, blob };
}
export async function saveVoiceReference(blob: Blob, seconds: number): Promise<VoiceReference> {
  if (!Number.isFinite(seconds) || seconds < 1 || seconds > 30 || !blob.size || blob.size > 2 * 1024 * 1024
    || !['audio/wav', 'audio/x-wav'].includes(blob.type)) throw new Error('请录制1～30秒的普通语音后保存');
  let previousRef: string | undefined;
  let audioRef: string | undefined;
  let saved!: VoiceReference;
  try {
    await withAssetReferenceLock('exclusive', async () => {
      // A damaged reference can be replaced explicitly; other DB failures must preserve it.
      const raw = await DB.getAsset(VOICE_REFERENCE_KEY);
      try { previousRef = raw ? JSON.parse(raw).audioRef : undefined; } catch { previousRef = undefined; }
      audioRef = await putImageBlob(blob);
      saved = { version: 1, audioRef, enabled: true, seconds, updatedAt: Date.now() };
      await DB.saveAsset(VOICE_REFERENCE_KEY, JSON.stringify(saved));
    });
  } catch (error) {
    if (audioRef) await deleteBlobRefIfUnreferenced(audioRef);
    throw error;
  }
  changed();
  if (previousRef) await deleteBlobRefIfUnreferenced(previousRef);
  return saved;
}
export async function setVoiceReferenceEnabled(enabled: boolean): Promise<void> {
  await withAssetReferenceLock('exclusive', async () => {
    const record = await getVoiceReference();
    if (!record) throw new Error('请先录制并保存平常语气');
    if (enabled && !(await getBlobForRef(record.audioRef))?.size) throw new Error('参照音频缺失，请重新录制');
    await DB.saveAsset(VOICE_REFERENCE_KEY, JSON.stringify({ ...record, enabled }));
  });
  changed();
}
export async function deleteVoiceReference(): Promise<void> {
  let audioRef: string | undefined;
  await withAssetReferenceLock('exclusive', async () => {
    const raw = await DB.getAsset(VOICE_REFERENCE_KEY);
    try { audioRef = raw ? JSON.parse(raw).audioRef : undefined; } catch { /* Explicit deletion can remove a damaged entry. */ }
    await DB.deleteAsset(VOICE_REFERENCE_KEY);
  });
  changed();
  if (audioRef) await deleteBlobRefIfUnreferenced(audioRef);
}
