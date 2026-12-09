import React, { useEffect, useRef, useState } from "react";
import { loadMusicPlayback } from "../features/yiyu/musicPlayback";
import type { Item } from "../features/yiyu/schema";

/** Private playback inside the trusted host. No playback URL crosses the
 * theme sandbox, and no shared MusicContext/Char listening state changes. */
export default function YiyuMusicPlayer({item}: {item: Item}) {
  const [source, setSource] = useState<{url: string; revoke: boolean}>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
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
  return <section className="yy-music">
    <small>{[item.music?.artists, item.music?.album].filter(Boolean).join(" · ")}</small>
    {source && <audio ref={audio} src={source.url} controls preload="none"
      aria-label="歌曲播放" onError={() => setError("歌曲无法播放，可刷新地址重试。")} />}
    <button type="button" disabled={busy} onClick={() => void load()}>{busy ? "获取中…" : source ? "刷新播放地址" : "加载歌曲"}</button>
    {error && <p role="status">{error}</p>}
  </section>;
}
