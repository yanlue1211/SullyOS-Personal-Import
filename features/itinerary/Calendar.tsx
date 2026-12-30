import React, { useEffect, useRef, useState } from "react";
import { useOS } from "../../context/OSContext";
import {
  check,
  clock,
  conflicts,
  day,
  occurs,
  team,
  travels,
  unique,
  valid,
  type Entry,
  type Plan,
} from "./model";
import { readPlan, savePlan } from "./store";
import { simulate } from "./plan";
import { importMonth } from "./import";
const card = "p-3 rounded-2xl bg-white border border-stone-200 space-y-2";
const btn =
  "rounded-xl bg-stone-100 px-3 py-2 text-xs font-bold disabled:opacity-40";
const gold = btn + " !bg-amber-300";
const input =
  "block w-full min-w-0 box-border rounded-xl bg-stone-100 p-2 text-sm";
const toggle = (ids: string[], id: string) =>
  ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id];
export default function Calendar({ date }: { date: string }) {
  const { characters, apiPresets, apiConfig, userProfile, addToast } = useOS();
  const [p, set] = useState<Plan>(),
    [d, select] = useState(date || clock().slice(0, 10)),
    [filter, filterBy] = useState<string[]>([]);
  const [type, kind] = useState("全部"),
    [editing, edit] = useState<Entry>(),
    [raw, text] = useState(""),
    [preset, pick] = useState("");
  const [batch, preview] = useState<Entry[]>(),
    [info, describe] = useState(""),
    [busy, lock] = useState(false),
    [problem, error] = useState("");
  const abort = useRef<AbortController | null>(null);
  const month = d.slice(0, 7),
    role = (id: string) =>
      characters.find((c) => c.id === id)?.name || "已移除成员";
  useEffect(() => {
    let stop = false;
    readPlan()
      .then((plan) => {
        if (!plan.rev)
          plan.members = team.flatMap((name) => {
            const matches = characters.filter((c) => c.name.trim() === name);
            return matches.length === 1 ? [matches[0].id] : [];
          });
        if (!stop) set(plan);
      })
      .catch(() => error("无法读取行程，请重新打开"));
    return () => {
      stop = true;
      abort.current?.abort();
    };
  }, []);
  useEffect(() => {
    if (date) select(date);
  }, [date]);
  const editor = useRef<HTMLFieldSetElement>(null);
  useEffect(() => {
    if (editing) editor.current?.scrollIntoView?.({ block: "start" });
  }, [editing?.id]);
  if (!p) return <p>{problem || "正在读取行程…"}</p>;
  const plan = p;
  const list = batch
    ? [
        ...p.entries,
        ...unique([...p.entries, ...batch]).filter((e) => batch.includes(e)),
      ]
    : p.entries;
  const roster = characters.filter((c) => p.members.includes(c.id));
  const visible = list.filter(
    (e) =>
      (!filter.length || filter.some((id) => e.members.includes(id))) &&
      (type === "全部" || type === e.kind),
  );
  const today = visible
    .filter((e) => occurs(e, d))
    .sort((a, b) => a.start.localeCompare(b.start));
  async function commit(next: Plan) {
    if (busy) return;
    lock(true);
    error("");
    try {
      set(
        await savePlan({
          ...next,
          names: Object.fromEntries(
            characters
              .filter(
                (c) =>
                  next.members.includes(c.id) ||
                  next.entries.some((e) => e.members.includes(c.id)),
              )
              .map((c) => [c.id, c.name]),
          ),
        }),
      );
      edit(undefined);
      preview(undefined);
      describe("");
      addToast("行程已保存", "success");
    } catch (e) {
      error(String(e));
      addToast("未保存，请检查行程或重新打开", "error");
    } finally {
      lock(false);
    }
  }
  function add() {
    edit({
      id: crypto.randomUUID(),
      members: filter.length ? filter : plan.members,
      title: "",
      kind: "工作",
      place: "北京",
      state: "确定",
      notice: clock(),
      start: d + "T10:00",
      end: d + "T12:00",
    });
  }
  async function parse() {
    if (busy || abort.current) return;
    lock(true);
    error("");
    const controller = (abort.current = new AbortController());
    try {
      const api = preset
        ? apiPresets.find((x) => x.id === preset)?.config
        : apiConfig;
      if (!api) throw Error("预设已变更");
      const parsed = await importMonth(
        month,
        raw,
        plan.members,
        api,
        userProfile.name,
        controller.signal,
      );
      if (controller.signal.aborted) return;
      const entries = [
        ...plan.entries,
        ...unique([...plan.entries, ...parsed.entries]).filter((e) =>
          parsed.entries.includes(e),
        ),
      ];
      const random = plan.months.includes(month)
        ? []
        : simulate(month, { ...plan, entries }, parsed.releases);
      preview([...entries.slice(plan.entries.length), ...random]);
      describe(
        [
          "已读取相关世界书 " + parsed.bookCount + " 条",
          "发行记录 " +
            parsed.releases.map((r) => r.date + " " + r.title).join("、"),
          ...parsed.warnings,
        ].join(" · "),
      );
    } catch (e) {
      if (!controller.signal.aborted)
        error(e instanceof Error ? e.message : "解析失败");
    } finally {
      abort.current = null;
      lock(false);
    }
  }
  const row = (e: Entry) => {
    const clash = conflicts(e, list);
    return (
      <div key={e.id} className={card}>
        <p className="text-xs text-stone-500">
          {e.start.replace("T", " ")} ～{" "}
          {e.end.slice(0, 10) === e.start.slice(0, 10)
            ? e.end.slice(11)
            : e.end.replace("T", " ")}
        </p>
        <b className={e.state === "取消" ? "line-through opacity-60" : ""}>
          {e.title}
        </b>
        <p className="text-xs">
          {e.kind} · {e.state} · {e.place || "地点待定"} ·{" "}
          {e.members.map(role).join("、")}
        </p>
        <p className="text-xs text-stone-500">
          知情 {e.notice.replace("T", " ")} {e.note}
        </p>
        {!!clash.length && (
          <p className="text-xs text-red-700">
            时间或交通可能冲突 · {clash.map((x) => x.title).join("、")}
          </p>
        )}
        <button className={btn} onClick={() => edit(e)}>
          编辑 / 取消
        </button>
        {!!batch && (
          <button
            className={btn}
            onClick={() => preview(batch.filter((x) => x.id !== e.id))}
          >
            移出草稿
          </button>
        )}
      </div>
    );
  };
  const chips = (
    ids: string[],
    change: (ids: string[]) => void,
    all = roster,
  ) => (
    <div className="flex gap-1 flex-wrap">
      {all.map((c) => (
        <button
          key={c.id}
          className={ids.includes(c.id) ? gold : btn}
          aria-pressed={ids.includes(c.id)}
          onClick={() => change(toggle(ids, c.id))}
        >
          {c.name}
        </button>
      ))}
    </div>
  );
  const e = editing,
    patch = (v: Partial<Entry>) => e && edit({ ...e, ...v });
  return (
    <section className="rounded-3xl bg-amber-50 text-stone-900 p-3 text-sm space-y-3 break-words">
      <header className="flex justify-between items-center">
        <b>团体行程</b>
        <small>北京时间</small>
      </header>
      {problem && (
        <p role="alert" className="text-red-700">
          {problem}
        </p>
      )}
      {e ? (
        <fieldset ref={editor} disabled={busy} className={card + " min-w-0"}>
          <input
            className={input}
            aria-label="行程名称"
            placeholder="工作或约定名称"
            value={e.title}
            onChange={(a) => patch({ title: a.target.value })}
          />
          {chips(e.members, (members) => patch({ members }), characters)}
          <button className={btn} onClick={() => patch({ members: p.members })}>
            全团
          </button>
          {(["kind", "state"] as const).map((k) => (
            <select
              key={k}
              aria-label={k === "kind" ? "行程类型" : "状态"}
              value={e[k]}
              className={input}
              onChange={(a) => patch({ [k]: a.target.value })}
            >
              {(k === "kind"
                ? ["工作", "播出", "模拟", "私人", "休假"]
                : ["确定", "暂定", "取消"]
              ).map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
          ))}
          {(["start", "end", "notice"] as const).map((k, i) => (
            <label key={k} className="block">
              {["开始", "结束", "成员知情"][i]}
              <input
                type="datetime-local"
                className={input}
                value={e[k]}
                onChange={(a) => patch({ [k]: a.target.value })}
              />
            </label>
          ))}
          <input
            className={input}
            aria-label="地点"
            placeholder="城市或地点"
            value={e.place}
            onChange={(a) => patch({ place: a.target.value })}
          />
          {travels(e) &&
            valid(e.start) &&
            valid(e.end) &&
            (["arrival", "back"] as const).map((k, i) => (
              <label key={k} className="block">
                {i ? "返京" : "到达"}
                <input
                  type="date"
                  className={input}
                  value={e[k] || day(i ? e.end : e.start, i ? 1 : -1)}
                  onChange={(a) => patch({ [k]: a.target.value })}
                />
              </label>
            ))}
          <textarea
            className={input}
            aria-label="备注"
            placeholder="录制身份、妆发或其他备注"
            value={e.note || ""}
            onChange={(a) => patch({ note: a.target.value })}
          />
          {conflicts(e, list).map((x) => (
            <p key={x.id} className="text-red-700">
              可能冲突 · {x.title}，保存不会调整其他安排
            </p>
          ))}
          <div className="flex gap-2 flex-wrap">
            <button
              className={gold}
              onClick={() => {
                try {
                  check(e);
                  error("");
                } catch (x) {
                  error(String(x));
                  return;
                }
                if (batch) {
                  preview(batch.map((x) => (x.id === e.id ? e : x)));
                  edit(undefined);
                  return;
                }
                select(e.start.slice(0, 10));
                void commit({
                  ...p,
                  entries: [...p.entries.filter((x) => x.id !== e.id), e],
                });
              }}
            >
              {batch ? "更新草稿" : "保存安排"}
            </button>
            <button
              className={btn}
              onClick={() => {
                edit(undefined);
                error("");
              }}
            >
              返回
            </button>
            {!batch &&
              e.kind === "模拟" &&
              p.entries.some((x) => x.id === e.id && x.kind === "模拟") && (
                <button
                  className={btn}
                  onClick={() => {
                    if (window.confirm("删除这项模拟工作？"))
                      void commit({
                        ...p,
                        entries: p.entries.filter((x) => x.id !== e.id),
                      });
                  }}
                >
                  删除模拟工作
                </button>
              )}
          </div>
        </fieldset>
      ) : batch ? (
        <fieldset disabled={busy} className="min-w-0 space-y-2">
          <p>
            {month} · 待添加 {batch.length} 项
          </p>
          <p className="text-xs">{info}</p>
          <button
            className={gold}
            disabled={!batch.length}
            onClick={() =>
              void commit({
                ...p,
                entries: list,
                months: [...new Set([...p.months, month])],
              })
            }
          >
            确认合并到日历
          </button>
          <button className={btn} onClick={() => preview(undefined)}>
            放弃草稿
          </button>
          {batch.map(row)}
        </fieldset>
      ) : (
        <fieldset disabled={busy} className="min-w-0 space-y-3">
          <details className={card}>
            <summary>成员与模拟频次 · {roster.length} 人</summary>
            <label className="block my-2">
              <input
                type="checkbox"
                checked={!!p.enableInvites}
                onChange={(a) => set({ ...p, enableInvites: a.target.checked })}
              />{" "}
              允许成员私下约队友
            </label>
            <p className="text-xs">
              每天每人最多发起一次，可约今天或明天在北京见面。只在已有的日程、本地私聊、彼方或朋友圈请求里顺便处理。对方答应后才写进日历。在查手机的「联系人」里查看双方记录。
            </p>
            {chips(p.members, (members) => set({ ...p, members }), characters)}
            {p.members
              .filter((id) => !characters.some((c) => c.id === id))
              .map((id) => (
                <button
                  key={id}
                  className={btn}
                  onClick={() => set({ ...p, members: toggle(p.members, id) })}
                >
                  移除失效成员
                </button>
              ))}
            <p className="text-xs">
              每月最少 / 最多尝试次数，设为 0 可关闭。已排工作不会重新分配。
            </p>
            <label className="flex items-center gap-2">
              每人写歌、练歌或练舞合计上限
              <input
                className="w-12 ml-auto bg-stone-100 rounded-lg p-1"
                type="number"
                min={0}
                max={31}
                value={p.practice ?? 4}
                onChange={(e) =>
                  set({
                    ...p,
                    practice: Math.max(
                      0,
                      Math.min(31, Math.floor(+e.target.value || 0)),
                    ),
                  })
                }
              />
            </label>
            {(Object.keys(p.limits) as (keyof Plan["limits"])[]).map((k) => (
              <div key={k} className="flex items-center gap-2">
                <span className="flex-1">{k}</span>
                {p.limits[k].map((v, i) => (
                  <input
                    key={i}
                    aria-label={k + (i ? "最大" : "最小")}
                    className="w-12 bg-stone-100 rounded-lg p-1"
                    type="number"
                    min={0}
                    max={31}
                    value={v}
                    onChange={(a) => {
                      const pair = p.limits[k].slice(),
                        n = Math.min(
                          31,
                          Math.max(0, Math.floor(Number(a.target.value) || 0)),
                        );
                      pair[i] = n;
                      pair[1 - i] = i
                        ? Math.min(pair[0], n)
                        : Math.max(pair[1], n);
                      set({ ...p, limits: { ...p.limits, [k]: pair } });
                    }}
                  />
                ))}
              </div>
            ))}
            <button className={gold} onClick={() => void commit(p)}>
              保存成员、邀约和频次
            </button>
          </details>
          <input
            className={input}
            aria-label="行程日期"
            type="date"
            min="2000-01-01"
            max="2099-12-31"
            value={d}
            onChange={(a) => {
              if (valid(a.target.value + "T00:00")) select(a.target.value);
            }}
          />
          {chips(filter, filterBy)}
          <div className="flex flex-wrap gap-1">
            {["全部", "工作", "模拟", "私人", "播出", "休假"].map((x) => (
              <button
                className={x === type ? gold : btn}
                key={x}
                onClick={() => kind(x)}
              >
                {x}
              </button>
            ))}
          </div>
          <div className="flex justify-between">
            <button className={gold} onClick={add}>
              ＋ 当日行程
            </button>
            <button
              className={btn}
              onClick={() => {
                select(clock().slice(0, 10));
                filterBy([]);
                kind("全部");
              }}
            >
              今天 · 全员
            </button>
          </div>
          <details className={card}>
            <summary>{month} 月度导入</summary>
            <p className="text-xs">
              {p.months.includes(month)
                ? "已排程，只追加新记录，不重抽。"
                : "首次导入同时安排剩余日期的模拟工作。"}{" "}
              将发送原文和成员挂载的日程相关世界书。
            </p>
            <select
              className={input}
              aria-label="解析预设"
              value={preset}
              onChange={(a) => pick(a.target.value)}
            >
              <option value="">当前 API</option>
              {apiPresets.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name}
                </option>
              ))}
            </select>
            <textarea
              rows={6}
              className={input}
              placeholder="粘贴整月行程原文"
              value={raw}
              onChange={(a) => text(a.target.value)}
            />
            <button
              className={gold}
              disabled={!raw.trim() || !roster.length}
              onClick={() => void parse()}
            >
              {busy ? "正在解析…" : "解析并预览 · 1 次调用"}
            </button>
          </details>
          <p className="text-xs">
            全天未排工作 ·{" "}
            {roster
              .filter(
                (c) =>
                  !list.some(
                    (e) =>
                      e.state !== "取消" &&
                      e.kind !== "播出" &&
                      e.members.includes(c.id) &&
                      occurs(e, d),
                  ),
              )
              .map((c) => c.name)
              .join("、") || "无"}
          </p>
          <b className="block">当日 · {today.length} 项</b>
          {today.map(row)}
          <details>
            <summary>当月其他行程</summary>
            {visible
              .filter(
                (x) =>
                  !occurs(x, d) &&
                  x.start.slice(0, 7) <= month &&
                  x.end.slice(0, 7) >= month,
              )
              .sort((a, b) => a.start.localeCompare(b.start))
              .map(row)}
          </details>
        </fieldset>
      )}
    </section>
  );
}
