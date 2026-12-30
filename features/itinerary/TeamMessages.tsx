import React, { useEffect, useState } from "react";
import { readPlan } from "./store";
import { type Plan } from "./model";
import { status, visibleThreads } from "./invite";
export default function TeamMessages({ id }: { id: string }) {
  const [plan, set] = useState<Plan>();
  useEffect(() => {
    let active = true;
    const refresh = () =>
      void readPlan()
        .then((p) => {
          if (active) set(p);
        })
        .catch(() => {});
    refresh();
    window.addEventListener("teammate-changed", refresh);
    return () => {
      active = false;
      window.removeEventListener("teammate-changed", refresh);
    };
  }, [id]);
  if (!plan) return null;
  const threads = visibleThreads(plan, id);
  if (!threads.length) return null;
  const label = (uid: string) =>
    uid === id ? "我" : plan.names?.[uid] || "队友";
  return (
    <section className="rounded-2xl p-3 bg-white/5 text-xs text-white/90 break-words">
      <h3 className="font-semibold mb-2">队友私约 · 日历记录</h3>
      {threads.map((t) => (
        <details key={t.id} className="py-2 border-t border-white/10">
          <summary>
            {t.event.members
              .filter((m) => m !== id)
              .map(label)
              .join("、")}{" "}
            · {t.event.title} · {status(t, plan)}
          </summary>
          <p className="my-2 text-white/60">
            约定时间 {t.event.start.replace("T", " ")} 至{" "}
            {t.event.end.slice(11)}
          </p>
          {t.messages.map((m, i) => (
            <p key={i} className="my-2">
              <span className="block text-white/60">
                {label(m.from)}　{m.at.replace("T", " ")}
              </span>
              {m.text}
            </p>
          ))}
        </details>
      ))}
    </section>
  );
}
