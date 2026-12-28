import { Overview, ExamView, Glyph, Trend } from "../features/anyu/Sunrise";
import { adopt, parseExam, type Finding } from "../features/anyu/exam";
import React, { useEffect, useRef, useState } from "react";
import { useOS } from "../context/OSContext";
import { useLocalBackHandler } from "../hooks/useLocalBackHandler";
import {
  draft,
  kinds,
  examples,
  entry,
  status,
  summary,
  DAY,
  type Book,
  type Case,
  type Entry,
} from "../features/anyu/model";
import { read, current, write } from "../features/anyu/store";
import { undo } from "../features/anyu/rollback";
import { generate } from "../features/anyu/report";
import "./Anyu.css";
const date = (t: number) => new Date(t).toLocaleString("zh-CN");
const tabs = ["今日", "诊疗", "趋势", "档案"];
const local = (t: number) =>
  new Date(t - new Date(t).getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 16);
export default function AnyuApp() {
  const os = useOS();
  const [id, choose] = useState(
    os.activeCharacterId || os.characters[0]?.id || "",
  );
  return (
    <div className="anyu">
      <header>
        <button onClick={() => os.closeApp()} aria-label="退出">
          <Glyph n={7} />
        </button>
        <strong>安愈</strong>
        <select value={id} onChange={(e) => choose(e.target.value)}>
          {os.characters.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </header>
      {id ? <Journal key={id} id={id} /> : <p>请先添加角色</p>}
    </div>
  );
}
function Journal({ id }: { id: string }) {
  const os = useOS(),
    char = os.characters.find((x) => x.id === id);
  const [book, set] = useState<Book>(),
    [tab, go] = useState(0),
    [cid, select] = useState(""),
    [edit, form] = useState<Case>(),
    [error, warn] = useState(""),
    [busy, wait] = useState(false),
    [short, compact] = useState(false),
    [picks, pick] = useState<string[]>([]),
    [api, config] = useState({ baseUrl: "", model: "", apiKey: "" }),
    [custom, toggle] = useState(false);
  const [view, open] = useState(""),
    [detail, describe] = useState(""),
    [label, action] = useState("陪同复查"),
    [effect, adjust] = useState(0),
    [time, when] = useState(""),
    [focus, show] = useState("");
  const lock = useRef(false),
    ctrl = useRef(new AbortController());
  useEffect(() => {
    ctrl.current = new AbortController();
    const load = () =>
      current(id)
        .then(set)
        .catch((e) => warn(e.message));
    void load();
    const listener = (ev: Event) => {
      if ((ev as CustomEvent).detail.id === id && !lock.current) void load();
    };
    const timer = setInterval(() => {
      if (!lock.current && !document.hidden) void load();
    }, 60000);
    window.addEventListener("anyu-change", listener);
    return () => {
      clearInterval(timer);
      ctrl.current.abort();
      window.removeEventListener("anyu-change", listener);
    };
  }, [id]);
  useLocalBackHandler(
    () => {
      if (edit) {
        form(undefined);
        return true;
      }
      if (view) {
        open("");
        return true;
      }
      if (tab) {
        go(0);
        return true;
      }
      return false;
    },
    20,
    true,
  );
  if (!book || !char) return <p>{error || "正在翻开手账…"}</p>;
  const b = book,
    exam =
      view === "pending" ? b.pendingExam : b.exams?.find((x) => x.id === view),
    c = b.cases.find((x) => x.id === cid) || b.cases[0],
    s = c && status(b, c);
  const events = b.events
    .filter((e) => e.cid === c?.id)
    .sort((x, y) => y.at - x.at);
  async function run(fn: () => Promise<void>) {
    if (lock.current) return;
    lock.current = true;
    wait(true);
    warn("");
    try {
      await fn();
    } catch (e) {
      warn((e as Error).message);
      set(await read(id).catch(() => b));
    } finally {
      lock.current = false;
      wait(false);
    }
  }
  function save(next: Book, updates: Entry[] = [], removed?: Entry) {
    return run(async () => {
      set(await write(next, updates, removed));
      form(undefined);
    });
  }
  function change(f: Finding) {
    if (!b.pendingExam) return;
    save({
      ...b,
      pendingExam: {
        ...b.pendingExam,
        findings: b.pendingExam.findings.map((v) =>
          v.item.id === f.item.id ? f : v,
        ),
      },
    });
  }
  function apply() {
    if (!b.pendingExam) return;
    run(async () => {
      const { next, receipt } = adopt(
        b,
        b.pendingExam!,
        char?.systemPrompt || "",
      );
      set(await write(next, [receipt]));
      open("");
      go(0);
    });
  }
  function patch(ch: Partial<Case>) {
    form({ ...edit!, ...ch });
  }
  function commit() {
    if (!edit) return;
    const x = {
      ...edit,
      name: edit.name.trim(),
      original: edit.original.trim(),
    };
    if (
      view === "pending" &&
      b.pendingExam?.findings.some(
        (f) => f.item.id !== x.id && f.item.name === x.name,
      )
    )
      return warn("草稿已有同名病项");
    if (!x.name || b.cases.some((v) => v.id !== x.id && v.name === x.name))
      return warn("请填写不重复的名称");
    if (x.original && !char?.systemPrompt?.includes(x.original))
      return warn("请粘贴人设中需要接管的原文");
    if (x.start > Date.now() || !Number.isFinite(x.start) || x.cap < x.base)
      return warn("请检查开始时间和恢复上限");
    if (x.plan && !x.next) x.next = Date.now() + x.interval * DAY;
    if (!x.plan) x.next = 0;
    x.goals = [...new Set(x.goals.map((g) => g.trim()).filter(Boolean))];
    if (
      x.original &&
      b.cases.some(
        (v) =>
          v.id !== x.id &&
          v.original &&
          (v.original.includes(x.original) || x.original.includes(v.original)),
      )
    )
      return warn("接管片段与另一项重叠，请分开选择");
    const finding =
      view === "pending" &&
      b.pendingExam?.findings.find((f) => f.item.id === x.id);
    if (finding) return change({ ...finding, item: x, selected: true });
    const exists = b.cases.some((v) => v.id === x.id);
    const next = {
      ...b,
      enabled: true,
      cases: exists
        ? b.cases.map((v) => (v.id === x.id ? x : v))
        : [...b.cases, x],
    };
    select(x.id);

    if (exists) return save(next);
    const e = entry(x.id, "建档", x.limit, 0, x.start);
    save({ ...next, events: [...b.events, e] }, [e]);
  }
  function report(e?: Entry, reply = false) {
    if (custom && (!api.model || !api.baseUrl))
      return warn("请补全独立 API 配置");
    if (
      !confirm(
        "本次将向" +
          (custom ? api.baseUrl : "角色对话 API") +
          "发送相关上下文和病历，独立调用一次。继续？",
      )
    )
      return;
    run(async () => {
      const raw = await generate(
        os,
        b,
        ctrl.current.signal,
        short,
        picks,
        e,
        custom ? api : undefined,
        reply,
      );
      if (!e) {
        const pendingExam = parseExam(raw, char!.name, char!.systemPrompt);
        set(await write({ ...b, pendingExam }));
        open("pending");
        go(0);
        return;
      }
      const update = reply
        ? { ...e, notes: [...e.notes, { visibility: "角色", text: raw }] }
        : { ...e, report: raw };
      set(
        await write(
          { ...b, events: b.events.map((v) => (v.id === e.id ? update : v)) },
          [update],
        ),
      );
    });
  }
  function add(title: string, text: string, delta: number, goal?: string) {
    const at =
      time && !goal && title !== "康复完成"
        ? new Date(time).getTime()
        : Date.now();
    if (at < c.start || at > Date.now())
      return warn("记录时间应在建档起点与现在之间");
    const e = { ...entry(c.id, title, text, delta, at), goal };
    const next = structuredClone(b),
      target = next.cases.find((v) => v.id === c.id)!;
    if (c.next && c.next <= at && ["自主康复", "陪同康复"].includes(title)) {
      e.formerly = c.next;
      e.accompanied = c.accompany;
      target.next = at + c.interval * DAY;
      target.accompany = false;
    }
    next.events.push(e);
    save(next, [e]);
    describe("");
    when("");
    show(e.id);
    go(3);
  }
  function note(e: Entry, visibility: string) {
    const text = prompt("写给这次记录的话")?.trim();
    if (!text) return;
    const update = { ...e, notes: [...e.notes, { visibility, text }] };
    save(
      { ...b, events: b.events.map((v) => (v.id === e.id ? update : v)) },
      visibility === "私人" ? [] : [update],
    );
  }
  const number = (
    key: "base" | "days" | "pain" | "ability" | "cap" | "interval",
    name: string,
    max = 100,
    min = 0,
  ) => (
    <label>
      {name}
      <input
        type="number"
        min={min}
        max={max}
        value={edit![key]}
        onChange={(e) =>
          patch({ [key]: Math.max(min, Math.min(max, Number(e.target.value))) })
        }
      />
    </label>
  );
  const panel = (
    <details>
      <summary>报告设置 · {short ? "精简" : "完整"}上下文</summary>
      <label>
        <input
          type="checkbox"
          checked={short}
          onChange={(e) => compact(e.target.checked)}
        />
        仅人设、近期对话及病历
      </label>
      <label>
        <input
          type="checkbox"
          checked={custom}
          onChange={(e) => toggle(e.target.checked)}
        />
        独立 API（本次打开期间有效）
      </label>
      {custom &&
        Object.keys(api).map((k) => (
          <input
            key={k}
            type={k === "apiKey" ? "password" : "text"}
            placeholder={k}
            value={api[k as keyof typeof api]}
            onChange={(e) => config({ ...api, [k]: e.target.value })}
          />
        ))}
    </details>
  );
  return (
    <>
      <main key={edit ? "edit" : view || tab}>
        <fieldset disabled={busy}>
          {edit ? (
            <section>
              <h2>{view === "pending" ? "调整体检草稿" : "健康设定"}</h2>
              <input
                placeholder="病名或单独症状，也可自由填写"
                value={edit.name}
                onChange={(e) => patch({ name: e.target.value })}
              />
              <select
                value={edit.kind}
                onChange={(e) =>
                  patch({
                    kind: e.target.value,
                    days: draft("", e.target.value).days,
                  })
                }
              >
                {kinds.map((k) => (
                  <option key={k}>{k}</option>
                ))}
              </select>
              <details>
                <summary>短期举例 · 不限于这些</summary>
                {examples.map((x) => (
                  <p key={x}>{x}</p>
                ))}
                仅作虚构设定。发烧等可以单独记录，无须推断病名。
              </details>
              <textarea
                placeholder="当前症状、活动限制与建档依据"
                value={edit.limit}
                onChange={(e) => patch({ limit: e.target.value })}
              />
              <label>
                开始时间
                <input
                  type="datetime-local"
                  value={local(edit.start)}
                  onChange={(e) =>
                    e.target.value &&
                    patch({ start: +new Date(e.target.value) })
                  }
                />
              </label>
              {number("days", "模拟周期（天，0 为仅按事件）", 3650)}
              {number("base", "初始恢复 %")}
              {number("cap", "恢复上限 %")}
              {number("pain", "初始疼痛", 10)}
              {number("ability", "初始活动能力 %")}
              <label>
                <input
                  type="checkbox"
                  checked={edit.recur}
                  onChange={(e) => patch({ recur: e.target.checked })}
                />
                允许手动记录复发
              </label>
              <textarea
                value={edit.original}
                placeholder="可选 · 粘贴需动态接管的一段健康人设原文，保留原卡"
                onChange={(e) => patch({ original: e.target.value })}
              />
              <textarea
                value={edit.goals.join("\n")}
                placeholder="动作与约定，每行一个"
                onChange={(e) => patch({ goals: e.target.value.split("\n") })}
              />
              <h3>康复计划</h3>
              <input
                value={edit.plan}
                placeholder="常规项目，留空不执行"
                onChange={(e) => patch({ plan: e.target.value })}
              />
              {number("interval", "间隔天数", 365, 1)}
              <select
                value={edit.mode}
                onChange={(e) => patch({ mode: e.target.value })}
              >
                {["手动", "自主", "自动"].map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </select>
              <small>
                自动仅用于已约定的训练，按真实时间补记。复查可在诊疗页单独记录。
              </small>
              <label>
                下次安排
                <input
                  type="datetime-local"
                  value={edit.next ? local(edit.next) : ""}
                  onChange={(e) =>
                    patch({
                      next: e.target.value ? +new Date(e.target.value) : 0,
                    })
                  }
                />
              </label>
              <button className="primary" onClick={commit}>
                {view === "pending" ? "返回审核" : "确认并保存"}
              </button>
              <button onClick={() => form(undefined)}>取消</button>
            </section>
          ) : exam ? (
            <ExamView
              exam={exam}
              b={b}
              back={() => open("")}
              edit={form}
              change={view === "pending" ? change : undefined}
              apply={apply}
              discard={() => {
                if (confirm("放弃未保存的体检结果？"))
                  run(async () => {
                    set(await write({ ...b, pendingExam: undefined }));
                    open("");
                  });
              }}
            />
          ) : (
            <>
              {tab !== 0 && (
                <h2 className="ay-heading">
                  {["", "照护记录", "恢复轨迹", "我的档案"][tab]}
                </h2>
              )}
              {tab !== 0 && b.cases.length > 0 && (
                <select
                  value={c.id}
                  onChange={(e) => {
                    select(e.target.value);
                    pick([]);
                    describe("");
                    when("");
                  }}
                >
                  {b.cases.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.name} · {status(b, v).phase}
                    </option>
                  ))}
                </select>
              )}
              {tab === 0 && (
                <>
                  <Overview
                    b={b}
                    name={char.name}
                    report={() => (b.pendingExam ? open("pending") : report())}
                    manual={() => form(draft())}
                    enable={() =>
                      save({ ...b, enabled: true, checked: Date.now() })
                    }
                    manage={form}
                    open={(v) => {
                      if (v.startsWith("case:")) {
                        select(v.slice(5));
                        go(1);
                        pick([]);
                        describe("");
                        when("");
                      } else open(v);
                    }}
                  />
                  {panel}
                </>
              )}
              {(tab === 1 || tab === 2) && !c && (
                <section>从今日页添加第一份健康档案。</section>
              )}
              {tab === 1 && c && (
                <section>
                  <h2>记录一次照顾</h2>
                  <select
                    value={label}
                    onChange={(e) => {
                      action(e.target.value);
                      adjust(
                        ["自主康复", "陪同康复", ...b.care].includes(
                          e.target.value,
                        )
                          ? 2
                          : 0,
                      );
                    }}
                  >
                    {[
                      "陪同复查",
                      "自主就诊",
                      "陪同康复",
                      "自主康复",
                      "日常调理",
                      "居家休息",
                      "自定义治疗",
                      ...b.care,
                    ].map((v) => (
                      <option key={v}>{v}</option>
                    ))}
                  </select>
                  <textarea
                    value={detail}
                    placeholder="地点、陪同人、做了什么、感受如何…"
                    onChange={(e) => describe(e.target.value)}
                  />
                  <label>
                    补录时间（默认现在）
                    <input
                      type="datetime-local"
                      value={time}
                      onChange={(e) => when(e.target.value)}
                    />
                  </label>
                  <label>
                    本次恢复变化 {effect > 0 ? "+" : ""}
                    {effect}%
                    <input
                      type="range"
                      min="-10"
                      max="10"
                      value={effect}
                      onChange={(e) => adjust(+e.target.value)}
                    />
                  </label>
                  <button
                    className="primary"
                    disabled={!b.enabled || s.done || !!c.paused}
                    onClick={() => add(label, detail, effect)}
                  >
                    保存并弹卡
                  </button>
                  <button
                    onClick={() => {
                      const v = prompt("专属护理名称")?.trim();
                      if (v && !b.care.includes(v))
                        save({ ...b, care: [...b.care, v] });
                    }}
                  >
                    ＋ 专属护理
                  </button>
                  <button onClick={() => form(c)}>康复计划</button>
                  {!!c.next && (
                    <button
                      onClick={() =>
                        save({
                          ...b,
                          cases: b.cases.map((x) =>
                            x === c ? { ...x, accompany: !x.accompany } : x,
                          ),
                        })
                      }
                    >
                      {c.accompany ? "取消留给我的安排" : "下次我陪同"}
                    </button>
                  )}
                </section>
              )}
              {tab === 2 && c && (
                <>
                  <section>
                    <h2>恢复历程</h2>
                    <p>{summary(b, c)}</p>
                    <Trend book={b} item={c} />
                    {events
                      .filter((e) => e.at >= c.start)
                      .slice(0, 30)
                      .map((e) => (
                        <div className="ay-log" key={e.id}>
                          <span>
                            {e.label}
                            <br />
                            <small>{date(e.at)}</small>
                          </span>
                          <b>{status(b, c, e.at).progress}%</b>
                        </div>
                      ))}
                    <button onClick={() => form(c)}>设置动作目标</button>
                    {c.goals.filter(Boolean).map((g, i) => {
                      const found = events.find((e) => e.goal === g);
                      return (
                        <p key={i}>
                          {g}　{found?.label || "尚未解锁"}{" "}
                          {found?.label !== "实际达成" && (
                            <button
                              onClick={() =>
                                add(found ? "实际达成" : "能力解锁", g, 0, g)
                              }
                            >
                              {found ? "记录达成" : "确认解锁"}
                            </button>
                          )}
                        </p>
                      );
                    })}
                  </section>
                  <section>
                    <h3>管理特权</h3>
                    <button
                      onClick={() =>
                        save({
                          ...b,
                          cases: b.cases.map((x) =>
                            x === c
                              ? {
                                  ...c,
                                  paused: c.paused ? undefined : Date.now(),
                                  idle:
                                    (c.idle || 0) +
                                    (c.paused ? Date.now() - c.paused : 0),
                                  next:
                                    c.paused && c.next
                                      ? c.next + Date.now() - c.paused
                                      : c.next,
                                }
                              : x,
                          ),
                        })
                      }
                    >
                      {c.paused ? "继续" : "暂停"}
                    </button>
                    {!s.done && c.cap === 100 && (
                      <button
                        onClick={() => add("康复完成", "已恢复正常活动", 200)}
                      >
                        确认康复
                      </button>
                    )}
                    {s.done && c.recur && (
                      <button
                        onClick={() =>
                          form({
                            ...c,
                            start: Date.now(),
                            idle: 0,
                            base: 0,
                            paused: undefined,
                            next: 0,
                          })
                        }
                      >
                        审核复发状态
                      </button>
                    )}
                  </section>
                </>
              )}
              {tab === 3 && (
                <>
                  {b.exams?.map((x) => (
                    <button
                      key={x.id}
                      className="ay-link"
                      onClick={() => open(x.id)}
                    >
                      全面体检 · {date(x.at)}
                      <Glyph n={5} />
                    </button>
                  ))}
                  {panel}
                  <section>
                    <h3>偏好与权限</h3>
                    <label>
                      <input
                        type="checkbox"
                        checked={b.enabled}
                        onChange={() =>
                          save({
                            ...b,
                            enabled: !b.enabled,
                            checked: Date.now(),
                          })
                        }
                      />
                      动态接管与病程
                    </label>
                    <label>
                      <input
                        type="checkbox"
                        checked={b.auto}
                        onChange={() => save({ ...b, auto: !b.auto })}
                      />
                      允许角色自主护理和就诊
                    </label>
                    <label>
                      偶发轻微不适
                      <select
                        value={b.rate}
                        onChange={(e) =>
                          save({
                            ...b,
                            rate: +e.target.value,
                            checked: Date.now(),
                          })
                        }
                      >
                        <option value="0">关闭（默认）</option>
                        <option value="0.001">极低</option>
                        <option value="0.004">低</option>
                      </select>
                    </label>
                    <small>不会随机确诊。长期离线不补抽。</small>
                  </section>
                  {events.map((e) => (
                    <section key={e.id}>
                      <h3>{e.label}</h3>
                      <small>{date(e.at)}</small>
                      <p>{e.detail}</p>
                      {e.report ? (
                        <>
                          <details open={focus === e.id}>
                            <summary>完整报告</summary>
                            <p>{e.report}</p>
                          </details>
                          <label>
                            <input
                              type="checkbox"
                              checked={picks.includes(e.id)}
                              onChange={() =>
                                pick(
                                  picks.includes(e.id)
                                    ? picks.filter((x) => x !== e.id)
                                    : [...picks, e.id],
                                )
                              }
                            />
                            下次携带全文
                          </label>
                        </>
                      ) : (
                        <button
                          onClick={() => {
                            show(e.id);
                            report(e);
                          }}
                        >
                          详细报告 · 1 次 API
                        </button>
                      )}
                      {e.notes.map((n, i) => (
                        <p key={i}>
                          {n.visibility} · {n.text}
                        </p>
                      ))}
                      {e.notes.some((n) =>
                        ["重要", "公开"].includes(n.visibility),
                      ) && (
                        <button onClick={() => report(e, true)}>
                          请他回复 · 1 次 API
                        </button>
                      )}
                      {["私人", "公开", "重要"].map((v) => (
                        <button key={v} onClick={() => note(e, v)}>
                          {v}批注
                        </button>
                      ))}
                      <button
                        onClick={() => {
                          if (
                            confirm(
                              "撤销本条记录和关联卡片？已提取的记忆不会改写。",
                            )
                          ) {
                            const next = structuredClone(b);
                            undo(next, e.id);
                            save(next, [], e);
                          }
                        }}
                      >
                        撤销记录
                      </button>
                    </section>
                  ))}
                </>
              )}
            </>
          )}
        </fieldset>
      </main>
      {(error || busy) && (
        <button className="notice" onClick={() => warn("")}>
          {busy ? "正在处理…" : error + " ×"}
        </button>
      )}
      {!edit && !exam && (
        <nav>
          {tabs.map((v, i) => (
            <button key={v} aria-current={tab === i} onClick={() => go(i)}>
              <Glyph n={i} />
              {v}
            </button>
          ))}
        </nav>
      )}
    </>
  );
}
