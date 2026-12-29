import { JournalSky } from "../../components/chat/JournalCard";
import React, { useEffect, useRef, useState } from "react";
import { useOS } from "../../context/OSContext";
import { useLocalBackHandler } from "../../hooks/useLocalBackHandler";
const Journal = React.lazy(() => import("../../apps/AnyuApp"));
type Item = { id: string; text: string; visit?: string };
export function AnyuPopup() {
  const os = useOS(),
    [items, set] = useState<Item[]>([]),
    [journal, open] = useState(""),
    [busy, wait] = useState(false),
    [error, warn] = useState(""),
    lock = useRef<AbortController | null>(null);
  const item = items[0];
  const currentOS=useRef(os);
  currentOS.current=os;
  useEffect(() => {
    const receive = (ev: Event) => {
      const d = (ev as CustomEvent<Item>).detail;
      const {characters,userProfile,groups,realtimeConfig}=currentOS.current;
      const char=characters?.find(c=>c.id===d.id);
      if(char && (char.activeMsg2Config?.enabled || char.awayMessage?.enabled)){
        void import("../../utils/amsgStateSync").then(m=>m.markAmsgStateDirty({
          char,userProfile,groups,realtimeConfig
        })).catch(()=>console.warn("安愈等待下一次主动消息同步"));
      }
      if (d.text) set((old) => [...old, d]);
    };
    const show = (ev: Event) => open((ev as CustomEvent<string>).detail);
    window.addEventListener("anyu-open", show);
    window.addEventListener("anyu-change", receive);
    return () => {
      lock.current?.abort();
      window.removeEventListener("anyu-open", show);
      window.removeEventListener("anyu-change", receive);
    };
  }, []);
  const close = () => {
    if (!lock.current) {
      set((old) => old.slice(1));
      warn("");
    }
    return true;
  };
  useLocalBackHandler(close, 90, !!item);
  async function report() {
    if (lock.current || !item.visit) return;
    const ctrl = new AbortController();
    lock.current = ctrl;
    wait(true);
    warn("");
    try {
      const [{ read, write }, { generate, attachReport }] = await Promise.all([
        import("./store"),
        import("./report"),
      ]);
      const b = await read(item.id),
        e = b.events.find((x) => x.id === item.visit);
      if (!e || (!e.source && !e.remoteId)) throw Error("这次就诊已撤销");
      if (e.report) {
        set((old) => [
          { ...item, text: e.report!, visit: undefined },
          ...old.slice(1),
        ]);
        return;
      }
      const raw = await generate(os, b, ctrl.signal, false, [], e);
      Object.assign(e, attachReport(b, e, raw));
      ctrl.signal.throwIfAborted();
      await write(b, [e]);
      set((old) => old.slice(1));
    } catch (err) {
      warn((err as Error).message);
    } finally {
      lock.current = null;
      wait(false);
    }
  }
  return (
    <>
      {journal && (
        <div className="absolute inset-0" style={{ zIndex: 99998 }}>
          <React.Suspense
            fallback={<button onClick={() => open("")}>返回剧情</button>}
          >
            <Journal initialId={journal} dismiss={() => open("")} />
          </React.Suspense>
        </div>
      )}
      {item && (
        <div
          className="absolute inset-0 flex items-center justify-center p-5 bg-black/30 backdrop-blur-sm"
          style={{ zIndex: 99999 }}
        >
          <section
            role="dialog"
            aria-label="安愈记录"
            className="journal-dialog w-full max-w-sm max-h-[85%] flex flex-col"
          >
            <div className="journal-cover">
              <JournalSky/>
              <div className="journal-kicker">安愈 · {item.visit ? "就诊已记录" : "健康手账"}</div>
              <strong>{os.characters.find(c => c.id === item.id)?.name || "安愈记录"}</strong>
            </div>
            <div className="flex flex-col min-h-0 p-5 overflow-y-auto">
            <div className="whitespace-pre-wrap break-words min-h-0 overflow-y-auto text-sm leading-7 select-text">
              {item.text}
            </div>
            {error && <p className="text-sm text-red-200">{error}</p>}
            {item.visit && (
              <>
                <small className="mt-3">
                  普通记录已保存。完整报告会把相关病历和上下文发给角色对话 API。
                </small>
                <button
                  disabled={busy}
                  className="mt-3 bg-orange-200 text-stone-900 rounded-full min-h-12"
                  onClick={report}
                >
                  {busy ? "正在生成…" : "生成完整报告 · 1 次 API"}
                </button>
              </>
            )}
            <button
              disabled={busy}
              className="mt-3 bg-white/10 text-white border border-white/20 rounded-full min-h-12"
              onClick={close}
            >
              {item.visit ? "保留普通记录，继续剧情" : "收好记录"}
            </button>
            </div>
          </section>
        </div>
      )}
    </>
  );
}
