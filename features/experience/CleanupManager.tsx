import {inspectMusic} from '../../utils/downloadableMusic';
import { settingsMedia, type SettingsPlan } from '../yiyu/settingsMedia';
import CleanupProgress from '../../components/settings/CleanupProgress';
import { formatBytes } from '../../utils/storageStats';
import React, { useEffect, useState, useRef } from 'react';
import Modal from '../../components/os/Modal';
import { DB } from '../../utils/db';
import { useOS } from '../../context/OSContext';
import { scanArchivedMedia, clearArchivedMedia, type ArchivedMediaPreview } from './cleanup';
const size = formatBytes;
export default function CleanupManager({
  charId,
  onClose,
  onChanged,
}: {
  charId?: string;
  onClose: () => void;
  onChanged?: () => void;
}) {
  const [progress, setProgress] = useState('正在扫描图片与视频…');
  const [stories, setStories] = useState<any[]>([]);
  useEffect(() => {
    let active = true;
    void DB.getStoryTheaters()
      .then((rows) => {
        if (active) setStories(rows);
      })
      .catch(() => {
        if (active) setStories([]);
      });
    return () => {
      active = false;
    };
  }, []);
  const [cache,setCache]=useState<number>();
  const [photos, setPhotos] = useState<SettingsPlan>();
  const os = useOS(),
    [scope, setScope] = useState(charId || ''),
    [preview, setPreview] = useState<ArchivedMediaPreview | null>(null),
    [busy, setBusy] = useState(false),
    [confirm, setConfirm] = useState(false),
    [error, setError] = useState(''),
    [result, setResult] = useState('');
  const running = useRef(false);
  const [includeRecognized, setIncludeRecognized] = useState(false);
  const [revision, rescan] = useState(0);
  useEffect(() => {
    let active = true;
    setBusy(true);
    setProgress('正在扫描图片与视频…');
    setPreview(null);
    setPhotos(undefined);
    setConfirm(false);
    setError('');
    void Promise.all([
      scanArchivedMedia(scope || undefined, (label) => {
        if (active) setProgress(label);
      }, includeRecognized),
      settingsMedia('photo', scope || undefined),
      scope?undefined:inspectMusic().then(rows=>rows.reduce((n,r)=>n+r.bytes,0)).catch(()=>undefined),
    ])
      .then(([p, v, musicBytes]) => {
        if(active)setCache(musicBytes);
        if (active) {
          setPhotos(v);
          setPreview(p);
        }
      })
      .catch((e) => {
        if (active) setError(String(e));
      })
      .finally(() => {
        if (active) setBusy(false);
      });
    return () => {
      active = false;
    };
  }, [scope, revision, includeRecognized]);
  const clear = async () => {
    if (!preview || busy || running.current) return;
    running.current = true;
    setBusy(true);
    setResult('');
    setProgress('正在复核清理范围…');
    setError('');
    let committed = '';
    try {
      const out =
        preview.rows.length || preview.moments?.length || preview.orphans?.length
          ? await clearArchivedMedia(preview, setProgress)
          : { releasedFiles:0,momentCount: 0, unreadable: 0, cleared: 0, recovered: 0, freedBytes: 0, skipped: 0, retainedFiles: 0 };
      committed = `已释放文件 ${out.releasedFiles} 个，清理聊天及剧情附件 ${out.cleared} 条，朋友圈附件 ${out.momentCount} 个，回收无引用文件 ${out.recovered} 个，其他引用保护 ${out.retainedFiles} 个。`;
      if (out.unreadable) committed += '部分文本无法核实，本轮已保留共享媒体文件。';
      setProgress('正在核对一隅收藏并清理原图…');
      const v = photos?.targets.length
        ? await settingsMedia('photo', scope || undefined, photos)
        : { targets: [], bytes: 0 };
      const skipped = out.skipped + (photos?.targets.length || 0) - v.targets.length;
      setResult(
        committed +
          `一隅原图清理 ${v.targets.length} 张。共释放约 ${size(out.freedBytes + v.bytes)}。` +
          (skipped ? `另有 ${skipped} 项已变化或受保护，已跳过。` : ''),
      );
      rescan((n) => n + 1);
    } catch (e) {
      setResult(committed);
      setError('本轮未全部完成，请重新扫描。' + (e instanceof Error ? e.message : String(e)));
      setPreview(null);
    } finally {
      running.current = false;
      setBusy(false);
      setConfirm(false);
      onChanged?.();
    }
  };
  const residual = preview?.orphans ?? [];
  return (
    <Modal
      portal
      isOpen
      title="归档图片与视频清理"
      onClose={() => {
        if (!busy) onClose();
      }}
    >
      <div className="space-y-4 text-sm">
        <select
          aria-label="清理范围"
          value={scope}
          disabled={busy}
          onChange={(e) => {
            setPreview(null);
            setConfirm(false);
            setResult('');
            setIncludeRecognized(false);
            setScope(e.target.value);
          }}
          className="w-full p-3 rounded-xl border"
        >
          <option value="">全部角色、已归档剧情与朋友圈</option>
          {os.characters.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
          {stories.map((e) => (
            <option key={e.id} value={'story-theater:' + e.id}>
              剧情 · {e.title}
            </option>
          ))}
        </select>
        {!scope.startsWith('story-theater:') && <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" disabled={busy} checked={includeRecognized} onChange={e=>{
            setConfirm(false);setResult('');setPreview(null);setIncludeRecognized(e.target.checked);
          }}/>
          同时清理我发的已识别视频（含最近聊天，保留理解文字）
        </label>}
        <p className="text-xs text-stone-500">
          一隅会清理有识别文字的未收藏原图，保留识别文字。聊天默认只清理已完成记忆整理、并已退出原文上下文的聊天图片和真实图片／视频（含截帧）；独立剧情须已成功归档到事件盒或向量记忆。原生读图无需另存识别结果，哔哔只清理当时附带的图片。保留消息文字、已有画面描述和记忆总结，不清理表情包与相册。全部范围还会清理朋友圈已识别、未收藏的原图、视频和截帧，保留识别文字，并检查超过
          72 小时、能确认无引用的残留图片和视频。
        </p>
        {busy ? (
          <CleanupProgress label={progress} />
        ) : (
          preview && (
            <p>
              {!scope && <span className="block">朋友圈 {preview.moments?.filter(m => m.kind === 'image').length || 0} 张图片、{preview.moments?.filter(m => m.kind === 'video').length || 0} 段视频</span>}
              一隅 {photos?.targets.length || 0} 张原图，聊天及剧情 {preview.images} 张图片、{preview.videos}{' '}
              段视频，涉及 {preview.characters} 个角色／剧情空间。
              {preview.unreadable ? (
                <span className="block text-amber-700">
                  有 {preview.unreadable} 个文本文件无法完整核对，已暂停共享文件回收。仍可整理符合条件的附件。{preview.issue && <span className="block break-all">{preview.issue}</span>}
                </span>
              ) : (
                !scope && <>无引用残留 {residual.length} 个（{size(residual.reduce((n,f)=>n+f.bytes,0))}）。 </>
              )}
              {!scope && <span className="block">共用及受保护图片／视频 {preview.protectedFiles} 个（{size(preview.protectedBytes||0)}）。可清理历史媒体 {size(preview.bytes + (photos?.bytes || 0))}，含已识别的朋友圈活动和已归档的哔哔分享配图。临时音乐缓存候选 {cache===undefined?'未核实':size(cache)}，由音乐清理单独验证下载地址，不计入本次释放。</span>}
              预计释放 {size(preview.bytes + (photos?.bytes || 0) + residual.reduce((n, f) => n + f.bytes, 0))}
              ，共用文件保留，实际释放量以结果为准。
            </p>
          )
        )}
        {error && (
          <p role="alert" className="text-red-600">
            {error}{' '}
            <button disabled={busy} onClick={() => rescan((n) => n + 1)}>
              重新扫描
            </button>
          </p>
        )}
        {result && (
          <p role="status" className="text-emerald-700">
            {result}
          </p>
        )}
        {confirm ? (
          <div className="p-3 bg-amber-50 rounded-xl space-y-3">
            <p>
              {includeRecognized && <strong className="block">本次包含尚未归档的已识别视频，原件和截帧将移除。</strong>}
              确认移除上述附件、{!!preview?.moments?.length && "朋友圈原图与视频（含截帧）、"}一隅未收藏原图和 {residual.length}{' '}
              个无引用文件？已下载的旧备份不会随之缩小，清理后新导出的备份会按现存资源生成。未备份的原文件清理后无法恢复。
            </p>
            <div className="flex gap-3">
              <button disabled={busy} onClick={() => setConfirm(false)} className="p-2 rounded-lg bg-stone-100">
                取消
              </button>
              <button disabled={busy} onClick={() => void clear()} className="p-2 rounded-lg bg-amber-200">
                确认清理
              </button>
            </div>
          </div>
        ) : (
          <button
            disabled={busy || !preview || (!preview.rows.length && !preview.moments?.length && !photos?.targets.length && !residual.length)}
            onClick={() => setConfirm(true)}
            className="w-full p-3 rounded-xl bg-stone-800 text-white disabled:opacity-40"
          >
            一键清理符合条件的附件
          </button>
        )}
      </div>
    </Modal>
  );
}
