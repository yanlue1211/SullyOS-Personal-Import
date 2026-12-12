import React, { useEffect, useRef, useState } from "react";
import { loadMusicPlayback, loadMusicArchive, downloadMusicItem } from "../features/yiyu/musicPlayback";
import YiyuSinging from "./YiyuSinging";
import type { Item } from "../features/yiyu/schema";

/** Private playback inside the trusted host. No playback URL crosses the
 * theme sandbox, and no shared MusicContext/Char listening state changes. */
export default function YiyuMusicPlayer({item}: {item: Item}) {
  const [source, setSource] = useState<{url: string; revoke: boolean}>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [archive, setArchive] = useState<Awaited<ReturnType<typeof loadMusicArchive>>>();
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [extraBusy, setExtraBusy] = useState(false);
  const [status, setStatus] = useState("");
  const life = useRef(0);
  const epoch = useRef(0);
  const active = useRef<{url: string; revoke: boolean}>();
  const audio = useRef<HTMLAudioElement>(null);
  const dispose = () => {
    audio.current?.pause();
    if (active.current?.revoke) URL.revokeObjectURL(active.current.url);
    active.current = undefined;
  };
  useEffect(() => () => {
    epoch.current++;
    life.current++;
    dispose();
  }, []);
  const load = async () => {
    const token = ++epoch.current;
    setBusy(true);
    setError("");
    dispose();
    setSource(undefined);
    try {
      const next = await loadMusicPlayback(item.charId, item.id);
      if (token !== epoch.current) {
        if (next.revoke) URL.revokeObjectURL(next.url);
        return;
      }
      active.current = next;
      setSource(next);
    } catch (e) {
      if (token === epoch.current) setError(e instanceof Error ? e.message : "歌曲地址获取失败");
    } finally {
      if (token === epoch.current) setBusy(false);
    }
  };
  const showArchive = async () => {
    if (archiveOpen) { setArchiveOpen(false); return; }
    const token = life.current;
    setExtraBusy(true); setStatus("");
    try {
      const record = await loadMusicArchive(item.charId, item.id);
      if (token === life.current) { setArchive(record); setArchiveOpen(true); }
    } catch (e) {
      if (token === life.current) setStatus(e instanceof Error ? e.message : "音迹读取失败");
    } finally {
      if (token === life.current) setExtraBusy(false);
    }
  };
  const download = async () => {
    const token = life.current;
    setExtraBusy(true); setStatus("");
    try {
      const result = await downloadMusicItem(item.charId, item.id, () => token === life.current);
      if (token === life.current && result !== "cancelled")
        setStatus(result === "shared" ? "已打开系统文件分享" : "已发起下载");
    } catch (e) {
      if (token === life.current) setStatus(e instanceof Error ? e.message : "音频导出失败");
    } finally {
      if (token === life.current) setExtraBusy(false);
    }
  };
  return <section className="yy-music">
    <small>{[item.music?.artists, item.music?.album].filter(Boolean).join(" · ")}</small>
    {source && <audio ref={audio} src={source.url} controls preload="none"
      aria-label="歌曲播放" onError={() => setError("歌曲无法播放，可刷新地址重试。")} />}
    <button type="button" disabled={busy} onClick={() => void load()}>{busy ? "获取中…" : source ? "刷新播放地址" : "加载歌曲"}</button>
    <div className="yy-actions">
      <button type="button" disabled={extraBusy} onClick={() => void showArchive()}>{archiveOpen ? "收起音迹" : "查看音迹"}</button>
      <button type="button" disabled={extraBusy || busy} onClick={() => void download()}>下载歌曲</button>
    </div>
    {(source||item.singingTask||item.performance)&&item.author==="char"&&<YiyuSinging key={item.id} charId={item.charId} itemId={item.id} task={item.singingTask} plan={item.performance} position={()=>{audio.current?.pause();return audio.current?.currentTime||0}}/>}
    {archiveOpen && <div className="yy-detail"><small>{archive?.isTrial ? "音迹 · 仅试听片段" : "音迹 · 共享歌曲分析"}</small>{archive ? <p style={{whiteSpace:"pre-wrap"}}>{archive.description}</p> : <p>目前没有音迹存档，不会自动分析。</p>}</div>}
    {status && <p role="status">{status}</p>}
    {error && <p role="status">{error}</p>}
  </section>;
}
