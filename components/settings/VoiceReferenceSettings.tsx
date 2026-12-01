import React, { useEffect, useRef, useState } from 'react';
import { Microphone, Stop, Trash, ArrowCounterClockwise } from '@phosphor-icons/react';
import { useConfirmDialog } from '../../hooks/useConfirmDialog';
import { recordingToWav } from '../../features/personal/chatMedia/recording';
import { getBlobForRef } from '../../utils/blobRef';
import {
  deleteVoiceReference, getVoiceReference, saveVoiceReference, setVoiceReferenceEnabled,
  VOICE_REFERENCE_CHANGED, type VoiceReference,
} from '../../features/personal/chatMedia/voiceReference';

export default function VoiceReferenceSettings() {
  const [saved, setSaved] = useState<VoiceReference | null>(null);
  const [savedUrl, setSavedUrl] = useState('');
  const [draft, setDraft] = useState<Blob | null>(null);
  const [draftUrl, setDraftUrl] = useState('');
  const [seconds, setSeconds] = useState(0);
  const [recording, setRecording] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [loaded, setLoaded] = useState(false);
  const recorder = useRef<MediaRecorder>();
  const stream = useRef<MediaStream>();
  const timer = useRef<ReturnType<typeof setInterval>>();
  const generation = useRef(0);
  const { requestConfirm, confirmDialog } = useConfirmDialog();

  useEffect(() => {
    let live = true;
    const load = async () => {
      try { const value = await getVoiceReference(); if (live) setSaved(value); }
      catch (error) { if (live) setStatus(error instanceof Error ? error.message : '参照读取失败'); }
      finally { if (live) setLoaded(true); }
    };
    void load();
    const refresh = () => { void load(); };
    window.addEventListener(VOICE_REFERENCE_CHANGED, refresh);
    return () => { live = false; window.removeEventListener(VOICE_REFERENCE_CHANGED, refresh); };
  }, []);
  useEffect(() => {
    let live = true;
    let url = '';
    setSavedUrl('');
    if (saved) void getBlobForRef(saved.audioRef).then(blob => {
      if (!live) return;
      if (!blob) { setStatus('参照音频缺失，请重新录制或关闭参照。'); return; }
      url = URL.createObjectURL(blob); setSavedUrl(url);
    }).catch(() => { if (live) setStatus('参照音频读取失败，请重试。'); });
    return () => { live = false; if (url) URL.revokeObjectURL(url); };
  }, [saved?.audioRef]);
  useEffect(() => {
    if (!draft) { setDraftUrl(''); return; }
    const url = URL.createObjectURL(draft); setDraftUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [draft]);
  const release = () => {
    clearInterval(timer.current);
    stream.current?.getTracks().forEach(track => track.stop());
    stream.current = undefined;
  };
  useEffect(() => () => {
    generation.current++;
    if (recorder.current?.state === 'recording') recorder.current.stop();
    release();
  }, []);
  const stop = () => {
    if (recorder.current?.state === 'recording') recorder.current.stop();
  };
  const start = async () => {
    if (busy || recording) return;
    const token = ++generation.current;
    setBusy(true); setStatus('');
    let mic: MediaStream | undefined;
    try {
      if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') throw new Error('当前环境不支持录音，请使用HTTPS并允许麦克风权限');
      mic = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (token !== generation.current) { mic.getTracks().forEach(track => track.stop()); return; }
      stream.current = mic;
      const mimeType = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus'].find(type => MediaRecorder.isTypeSupported(type));
      const rec = new MediaRecorder(mic, mimeType ? { mimeType } : undefined);
      recorder.current = rec;
      const chunks: Blob[] = [];
      const started = performance.now();
      rec.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
      rec.onstop = () => {
        mic?.getTracks().forEach(track => track.stop()); clearInterval(timer.current);
        if (token !== generation.current) return;
        stream.current = undefined;
        setRecording(false); setSeconds(Math.min(30, (performance.now() - started) / 1000));
        const audio = new Blob(chunks, { type: rec.mimeType });
        if (audio.size) { setDraft(audio); setStatus('录制完成，试听后点击保存并启用。'); }
        else setStatus('录音为空，请重试。');
      };
      rec.onerror = () => {
        if (token !== generation.current) return;
        generation.current++; release(); setRecording(false); setBusy(false); setStatus('录音中断，旧参照仍保留，请重新录制。');
      };
      rec.start(); setDraft(null); setSeconds(0); setRecording(true);
      timer.current = setInterval(() => {
        const elapsed = Math.min(30, (performance.now() - started) / 1000);
        setSeconds(elapsed);
        if (elapsed >= 30) stop();
      }, 150);
    } catch (error) {
      mic?.getTracks().forEach(track => track.stop());
      if (token === generation.current) setStatus(error instanceof Error ? error.message : '无法访问麦克风');
    } finally { if (token === generation.current) setBusy(false); }
  };
  const save = async () => {
    if (!draft || busy || recording) return;
    const token = generation.current;
    setBusy(true); setStatus('正在保存…');
    try {
      const wav = await recordingToWav(draft);
      if (token !== generation.current) return;
      const value = await saveVoiceReference(wav, seconds);
      if (token !== generation.current) return;
      setSaved(value); setDraft(null); setStatus('平常语气已保存并启用，下次日常录音识别时使用。');
    } catch (error) { if (token === generation.current) setStatus('保存失败，旧参照未改变：' + (error instanceof Error ? error.message : String(error))); }
    finally { if (token === generation.current) setBusy(false); }
  };
  const toggle = async (enabled: boolean) => {
    const previous = saved;
    // Controlled native checkboxes must reflect the click before asynchronous storage finishes.
    setSaved(value => value ? { ...value, enabled } : value);
    setBusy(true);
    try { await setVoiceReferenceEnabled(enabled); setSaved(value => value ? { ...value, enabled } : value); setStatus(enabled ? '语气参照已开启。' : '语气参照已关闭，录音仍保留。'); }
    catch (error) { setSaved(value => previous && value?.audioRef === previous.audioRef ? { ...value, enabled: previous.enabled } : value); setStatus(error instanceof Error ? error.message : '开关保存失败'); }
    finally { setBusy(false); }
  };
  const remove = async () => {
    if (!await requestConfirm({title: '删除平常语气参照', message: '仅删除这段参照录音，不影响聊天语音和字幕。', confirmText: '删除参照'})) return;
    setBusy(true);
    try { await deleteVoiceReference(); setSaved(null); setStatus('平常语气参照已删除。'); }
    catch (error) { setStatus(error instanceof Error ? error.message : '删除失败'); }
    finally { setBusy(false); }
  };
  return <section aria-label="我的平常语气" className="rounded-2xl border border-slate-200 bg-slate-50/80 p-4 space-y-3">
    {confirmDialog}
    <div><h4 className="text-sm font-bold text-slate-700">我的平常语气</h4><p className="text-xs text-slate-500 leading-relaxed mt-1">自然说上15～30秒，像平时聊天就好，不用刻意压平语气。识别日常语音时，用它对比你的声音变化。</p></div>
    <label className="flex items-center justify-between gap-3 text-xs text-slate-700"><span>识别时使用参照</span><input aria-label="识别时使用参照" type="checkbox" checked={!!saved?.enabled} disabled={!saved || busy || recording || !loaded} onChange={event => void toggle(event.target.checked)}/></label>
    {saved && <div className="space-y-2"><p className="text-xs text-slate-500">已保存 · {Math.round(saved.seconds)}秒</p>{savedUrl && <audio aria-label="已保存的平常语气" className="w-full max-w-full" controls preload="metadata" src={savedUrl}/>}</div>}
    <div className="flex flex-wrap gap-2">
      {recording ? <button type="button" onClick={stop} className="flex items-center gap-1 rounded-xl bg-rose-100 text-rose-700 px-3 py-2 text-xs"><Stop size={16}/>停止录制（{Math.floor(seconds)}秒）</button>
        : <button type="button" disabled={busy || !loaded} onClick={() => void start()} className="flex items-center gap-1 rounded-xl bg-white border border-slate-200 px-3 py-2 text-xs disabled:opacity-50"><Microphone size={16}/>{saved || draft ? '重新录制' : '录制平常语气'}</button>}
      {saved && <button type="button" disabled={busy || recording} onClick={() => void remove()} className="flex items-center gap-1 rounded-xl bg-white border border-slate-200 px-3 py-2 text-xs text-rose-600 disabled:opacity-50"><Trash size={16}/>删除参照</button>}
    </div>
    {draft && !recording && <div className="space-y-2 rounded-xl bg-white p-3 border border-slate-200"><p className="text-xs text-slate-500">新录音预览 · {Math.round(seconds)}秒 · 尚未替换旧参照</p><audio aria-label="新录音预览" className="w-full max-w-full" controls src={draftUrl}/><div className="flex flex-wrap gap-2"><button type="button" disabled={busy || seconds < 1} onClick={() => void save()} className="rounded-xl bg-slate-700 text-white px-3 py-2 text-xs disabled:opacity-50">保存并启用</button><button type="button" disabled={busy} onClick={() => setDraft(null)} className="flex items-center gap-1 rounded-xl border px-3 py-2 text-xs"><ArrowCounterClockwise size={14}/>放弃新录音</button></div></div>}
    <p className="text-[11px] text-slate-500 leading-relaxed">参照保存在本机。开启后会随日常录音发送给你配置的音频接口，每次增加一段短音频的输入费用；音乐识别不使用它。保存和试听不会调用模型，旧语音不会自动重新识别。</p>
    {status && <p role="status" className="text-xs text-slate-600 break-words leading-relaxed">{status}</p>}
  </section>;
}
