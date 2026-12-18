import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import JSZip from 'jszip';
import { DB } from './db';
import { audioBlobToPayload, buildTestToneWav, describeAudioWithAudioApi, recognizeUserRecording } from './audioApi';
import { getBlobForRef, restoreBlobRef, deleteBlobRef } from './blobRef';
import { collectBlobRefs, readBlobsIndex, restoreBlobsFromZip, writeBlobsToZip } from './backupBlobs';
import { assembleV2Backup, writeV2Backup, type ZipFileReader, type ZipFileWriter } from './backupFormat';
import { exportActivityTextAsset } from './activityBackup';
import {
  VOICE_REFERENCE_KEY, deleteVoiceReference, getVoiceReference, loadEnabledVoiceReference,
  saveVoiceReference, setVoiceReferenceEnabled,
} from '../features/personal/chatMedia/voiceReference';
const config = { enabled: true, baseUrl: 'https://audio.test/v1', apiKey: 'test', model: 'test-audio' };
beforeEach(async () => { vi.restoreAllMocks(); localStorage.clear(); await DB.deleteDB(); });
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it('sends reference and current audio with distinct labels, keeps both exact byte sequences, and never applies it to music', async () => {
  const reference = buildTestToneWav();
  await saveVoiceReference(reference, 15);
  const current = new Blob([await reference.arrayBuffer(), new Uint8Array([7,8,9])], {type:'audio/wav'});
  const requests: any[] = [];
  vi.stubGlobal('fetch', vi.fn(async (_url, options) => {
    const body = JSON.parse(String(options.body)); requests.push(body);
    const speech = body.messages[0].content.includes('transcript');
    return Response.json({choices:[{message:{content: speech ? JSON.stringify({transcript:'本次原话',analysis:'带明显撒娇语气。'}) : '整体音乐风格轻快。'}}]});
  }));
  const payload = await audioBlobToPayload(current);
  expect(await recognizeUserRecording(payload, config)).toEqual({transcript:'本次原话',analysis:'带明显撒娇语气。'});
  const parts = requests[0].messages[1].content;
  expect(parts[0].text).toContain('平常语气参照录音'); expect(parts[2].text).toContain('本次录音');
  expect(Buffer.from(parts[1].input_audio.data, 'base64')).toEqual(Buffer.from(await reference.arrayBuffer()));
  expect(Buffer.from(parts[3].input_audio.data, 'base64')).toEqual(Buffer.from(await current.arrayBuffer()));
  expect(requests[0].messages[0].content).toContain('不转写、不引用其中的话');
  expect(requests[0].messages[0].content).toContain('带明显撒娇语气');
  await describeAudioWithAudioApi(payload, config);
  expect(requests[1].messages[1].content.filter((p:any) => p.type==='input_audio')).toHaveLength(1);
  expect(requests[1].messages[0].content).toContain('先描述整体音乐风格');
  expect(requests[1].messages[0].content).toContain('再按播放顺序逐段分析');
  expect(requests[1].max_tokens).toBe(3000);
  await setVoiceReferenceEnabled(false);
  await recognizeUserRecording(payload, config);
  expect(requests[2].messages[1].content.filter((p:any) => p.type==='input_audio')).toHaveLength(1);
  expect(requests[2].messages[1].content[0].text).toContain('本次录音');
  expect(await getVoiceReference()).toMatchObject({enabled:false});
  expect(await loadEnabledVoiceReference()).toBeNull();
});

it('blocks missing enabled reference before any model request and preserves the stored record', async () => {
  const record = await saveVoiceReference(buildTestToneWav(), 15);
  await DB.saveAsset(VOICE_REFERENCE_KEY, JSON.stringify({...record,audioRef:'blobref:missing-test'}));
  const request = vi.fn(); vi.stubGlobal('fetch', request);
  await expect(recognizeUserRecording(await audioBlobToPayload(buildTestToneWav()), config)).rejects.toThrow('参照音频缺失');
  expect(request).not.toHaveBeenCalled();
  expect((await getVoiceReference())?.enabled).toBe(true);
  await setVoiceReferenceEnabled(false);
  expect(await loadEnabledVoiceReference()).toBeNull();
});

it('preserves the previous reference on quota failure and deletes only the explicitly removed reference', async () => {
  const record = await saveVoiceReference(buildTestToneWav(), 15);
  vi.spyOn(DB, 'saveAsset').mockRejectedValueOnce(new DOMException('full', 'QuotaExceededError'));
  await expect(saveVoiceReference(buildTestToneWav(), 20)).rejects.toThrow('full');
  expect(await getVoiceReference()).toEqual(record);
  expect((await loadEnabledVoiceReference())?.blob.size).toBeGreaterThan(0);
  // Same bytes can be independently saved elsewhere; its unrelated reference must survive.
  await DB.saveAsset('voice-protected-history', JSON.stringify({audioRef:record.audioRef}));
  await deleteVoiceReference();
  expect(await getVoiceReference()).toBeNull();
  expect(await getBlobForRef(record.audioRef)).not.toBeNull();
});

it('round-trips actual reference bytes and enabled state through the existing full ZIP and excludes them from text-only assets', async () => {
  const original = buildTestToneWav();
  const record = await saveVoiceReference(original, 15);
  await setVoiceReferenceEnabled(false);
  const raw = (await DB.getAsset(VOICE_REFERENCE_KEY))!;
  expect(exportActivityTextAsset({id:VOICE_REFERENCE_KEY,data:raw})).toBeUndefined();
  const zip = new JSZip(), refs = new Set<string>();
  await writeV2Backup(zip as unknown as ZipFileWriter, {assets:[{id:VOICE_REFERENCE_KEY,data:raw}]} as any,
    {onSerialized: text => collectBlobRefs(text,refs)});
  expect(refs.has(record.audioRef)).toBe(true);
  await writeBlobsToZip(zip as any, refs, getBlobForRef);
  const loaded = await JSZip.loadAsync(await zip.generateAsync({type:'uint8array'}));
  const restored = await assembleV2Backup(loaded as unknown as ZipFileReader, JSON.parse(await loaded.file('manifest.json')!.async('string')));
  await DB.deleteAsset(VOICE_REFERENCE_KEY); await deleteBlobRef(record.audioRef);
  await restoreBlobsFromZip(loaded as any, await readBlobsIndex(loaded as any), restoreBlobRef);
  await DB.importFullData(restored as any);
  expect(await getVoiceReference()).toMatchObject({audioRef:record.audioRef,enabled:false,seconds:15});
  expect(new Uint8Array(await (await getBlobForRef(record.audioRef))!.arrayBuffer())).toEqual(new Uint8Array(await original.arrayBuffer()));
});

it('surfaces multi-audio rejection without retrying as music or silently dropping the reference', async () => {
  await saveVoiceReference(buildTestToneWav(), 15);
  const request = vi.fn(async () => Response.json({error:{message:'multiple audio unsupported'}},{status:422}));
  vi.stubGlobal('fetch',request);
  await expect(recognizeUserRecording(await audioBlobToPayload(buildTestToneWav()),config)).rejects.toThrow();
  expect(request).toHaveBeenCalledOnce();
  expect((await getVoiceReference())?.enabled).toBe(true);
});
