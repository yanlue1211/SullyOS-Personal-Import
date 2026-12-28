import React, { useEffect, useState } from "react";
import { useLocalBackHandler } from "../../hooks/useLocalBackHandler";
export function AnyuPopup() {
  const [items, set] = useState<string[]>([]);
  useEffect(() => {
    const receive = (ev: Event) => {
      const text = (ev as CustomEvent).detail.text;
      if (text) set((old) => [...old, text]);
    };
    window.addEventListener("anyu-change", receive);
    return () => window.removeEventListener("anyu-change", receive);
  }, []);
  const close = () => {
    set((old) => old.slice(1));
    return true;
  };
  useLocalBackHandler(close, 90, !!items.length);
  return items.length ? (
    <div
      className="absolute inset-0 flex items-center justify-center p-5 bg-black/30 backdrop-blur-sm"
      style={{ zIndex: 99999 }}
    >
      <section
        role="dialog"
        aria-label="安愈记录"
        className="w-full max-w-md max-h-[75%] flex flex-col bg-white rounded-3xl p-5 text-indigo-950 border-t-4 border-orange-200"
      >
        <strong className="mb-3 text-lg">安愈 · 新记录</strong>
        <div className="whitespace-pre-wrap break-words overflow-y-auto text-sm leading-7 select-text">
          {items[0]}
        </div>
        <button
          className="mt-4 bg-indigo-800 text-white rounded-full min-h-12"
          onClick={close}
        >
          收好记录
        </button>
      </section>
    </div>
  ) : null;
}
