import React, { useEffect, useState } from "react";
import { useOS } from "../../context/OSContext";
import { pendingNotices, dismissNotice } from "../../features/yiyu/activities";
import { YIYU_CHANGED, type Activity } from "../../features/yiyu/schema";
/** Only explicit character reads of User content create a notice; ordinary space events are silent. */
export default function YiyuNotice() {
  const os = useOS(),
    [rows, setRows] = useState<Activity[]>([]),
    [error, setError] = useState("");
  useEffect(() => {
    let alive = true,
      seq = 0;
    const update = () => {
      const token = ++seq;
      void pendingNotices()
        .then((v) => {
          if (alive && token === seq) setRows(v);
        })
        .catch(() => {
          if (alive) setError("读取提示暂未加载");
        });
    };
    update();
    window.addEventListener("yiyu-notices", update);
    window.addEventListener(YIYU_CHANGED, update);
    window.addEventListener("focus", update);
    const channel =
      typeof BroadcastChannel !== "undefined"
        ? new BroadcastChannel(YIYU_CHANGED)
        : undefined;
    if (channel) channel.onmessage = update;
    return () => {
      alive = false;
      window.removeEventListener("yiyu-notices", update);
      window.removeEventListener(YIYU_CHANGED, update);
      window.removeEventListener("focus", update);
      channel?.close();
    };
  }, []);
  const row = rows[0];
  if (!row) return null;
  const name = os.characters.find((c) => c.id === row.charId)?.name || "TA";
  const count = Array.isArray((row.result as any)?.items)
    ? (row.result as any).items.filter((i: any) => i.author === "user").length
    : 1;
  return (
    <aside
      role="status"
      aria-label="一隅读取提示"
      className="absolute top-16 inset-x-4 z-[90] rounded-2xl border border-green-200 bg-white p-4 shadow-lg text-stone-700"
    >
      <strong>
        {name}看到了你留在一隅里的{count > 1 ? count + "件内容" : "东西"}。
      </strong>
      <button
        className="mt-3 text-sm"
        onClick={() => {
          void dismissNotice(row.id).catch(() =>
            setError("提示未能收起，请重试"),
          );
        }}
      >
        知道了
      </button>
      {error && <p>{error}</p>}
    </aside>
  );
}
