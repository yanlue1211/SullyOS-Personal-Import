import React, { useEffect, useRef, useState } from "react";
import { loadMusicArchive, downloadMusicItem } from "../features/yiyu/musicPlayback";
import YiyuCardPlayer from './YiyuCardPlayer';
import type { Item } from "../features/yiyu/schema";

/** Private playback inside the trusted host. No playback URL crosses the
 * theme sandbox, and no shared MusicContext/Char listening state changes. */
export default function YiyuMusicPlayer({item}: {item: Item}) {
  const [archive, setArchive] = useState<Awaited<ReturnType<typeof loadMusicArchive>>>();
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [extraBusy, setExtraBusy] = useState(false);
  const [status, setStatus] = useState("");
  const life = useRef(0);
  useEffect(()=>()=>{life.current++},[]);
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
    <YiyuCardPlayer key={item.id} item={item}/>
    <div className="yy-actions">
      <button type="button" disabled={extraBusy} onClick={() => void showArchive()}>{archiveOpen ? "收起音迹" : "查看音迹"}</button>
      <button type="button" disabled={extraBusy} onClick={() => void download()}>下载原曲</button>
    </div>
    {archiveOpen && <div className="yy-detail"><small>{archive?.isTrial ? "音迹 · 仅试听片段" : "音迹 · 共享歌曲分析"}</small>{archive ? <p style={{whiteSpace:"pre-wrap"}}>{archive.description}</p> : <p>目前没有音迹存档，不会自动分析。</p>}</div>}
    {status && <p role="status">{status}</p>}
  </section>;
}
