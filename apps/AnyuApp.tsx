import { ThreadPicker, nativePickerFocus } from '../features/personal/Thread';
import { CollectionPatch, usePersonalTheme, type PersonalTheme } from '../features/personal/appearance';
import {IncidentForm, PlanEditor, PlanView} from "../features/anyu/Plans";
import {compatible,defaultTrack,atTime,revise,parseProposal,observations,type Program} from "../features/anyu/management";
import {assessInjury,type Injury} from "../features/anyu/exam";
import { setEnabled } from "../features/anyu/model";
import { overlapsSleep, sleepMinutes, impact, routine, display, staged } from "../features/anyu/rhythm";
import { Overview, ExamView, Glyph, Trend } from "../features/anyu/Sunrise";
import {
  retractExam,
  adopt,
  parseExam,
  type Finding,
} from "../features/anyu/exam";
import React, { useEffect, useRef, useState } from "react";
import { useOS } from "../context/OSContext";
import { useLocalBackHandler } from "../hooks/useLocalBackHandler";
import {
  draft,
  ongoing,
  trait,
  goalsFor,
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
import { generate, attachReport } from "../features/anyu/report";
import "./Anyu.css";
const date = (t: number) => new Date(t).toLocaleString("zh-CN");
const tabs = ["今日", "身体", "趋势", "档案"];
const local = (t: number) =>
  new Date(t - new Date(t).getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 16);
export default function AnyuApp({
  initialId,
  dismiss,
}: { initialId?: string; dismiss?: () => void } = {}) {
  const os = useOS();
  useLocalBackHandler(
    () => {
      dismiss?.();
      return true;
    },
    19,
    !!dismiss,
  );
  const [id, choose] = useState(
    initialId || os.activeCharacterId || os.characters[0]?.id || "",
  );
  const [color, setColor] = usePersonalTheme('anyu', id);
  return (
    <div className="anyu" data-thread={color}>
      <header>
        <button onClick={dismiss || (() => os.closeApp())} aria-label="退出">
          <Glyph n={7} />
        </button>
        <strong>安愈</strong>
        <select {...nativePickerFocus} aria-label="安愈角色" value={id} onChange={(e) => choose(e.target.value)}>
          {os.characters.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        <ThreadPicker label="安愈主题" theme={color} onChange={setColor}/>
      </header>
      {id ? <Journal color={color} key={id} id={id} /> : <p>请先添加角色</p>}
    </div>
  );
}
function Journal({ id, color }: { id: string; color: PersonalTheme }) {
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
    [effect, adjust] = useState<number | null>(null),
    [time, when] = useState(""),
    [focus, show] = useState("");
  const [incident,startIncident]=useState<{origin?:Entry}>();
  const [editor,setEditor]=useState<{item:Case;initial?:Program;revision:number}>();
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
      if(editor){setEditor(undefined);return true;}
      if(incident){startIncident(undefined);return true;}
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
    selectable = tab === 1 || tab === 2 ? b.cases.filter((x) => !routine(x)) : b.cases,
    c = selectable.find((x) => x.id === cid) || selectable[0],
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
    if(b.pendingExam.targeted && !b.pendingExam.findings.some(f=>f.selected)) return warn("请先核对并勾选这次伤病");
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
    if((x.programs?.length && !compatible(x,atTime(x,Date.now())?.track||defaultTrack(x))))
      return warn("请先在身体页核对原管理方案，分类不能与方案冲突");
    if (routine(x))
      Object.assign(x, {
        kind: "日常特征",
        original: "",
        plan: "",
        days: 0,
        goals: [],
        accompany: false,
      });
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
    const next = setEnabled({
      ...b,
      cases: exists
        ? b.cases.map((v) => (v.id === x.id ? x : v))
        : [...b.cases, x],
    },true);
    select(x.id);

    if (exists) return save(next);
    const e = entry(x.id, "建档", x.limit, 0, x.start);
    save({ ...next, events: [...b.events, e] }, [e]);
  }
  function launchIncident(origin?:Entry){
    if(b.pendingExam)return warn("还有待审核的体检，请先处理原草稿");
    startIncident({origin});
  }
  function applyPlan(item:Case,value:Program|undefined,revision:number) {
    if(b.revision!==revision)return warn("档案已更新，请返回重新核对");
    run(async()=>{
      const next=revise(item,value);
      set(await write({...b,cases:b.cases.map(x=>x.id===item.id?next:x)}));
      setEditor(undefined);
    });
  }
  function report(e?: Entry, reply = false, target?:Case, injury?:Injury) {
    if(injury && (b.pendingExam || b.cases.some(x=>x.name===injury.name)))
      return warn("有未审核草稿或同名病项，请先核对已有记录");
    if(injury?.onset && (injury.onset>local(Date.now()).slice(0,10) || !Number.isFinite(Date.parse(injury.onset))))
      return warn("请核对发生日期");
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
        target?.id,
        injury,
      );
      if(target){
        setEditor({item:target,initial:parseProposal(raw,target),revision:b.revision});
        return;
      }
      if(injury){
        const pendingExam=assessInjury(raw,char!.name,injury,b);
        set(await write({...b,pendingExam}));
        startIncident(undefined);open("pending");go(0);return;
      }
      if (!e) {
        const pendingExam = parseExam(raw, char!.name, char!.systemPrompt);
        for(const f of pendingExam.findings){
          const old=b.cases.find(x=>x.name===f.item.name);
          if(old && !staged(old) && f.item.kind===old.kind && atTime(f.item,Date.now())) f.fill=true;
        }
        set(await write({ ...b, pendingExam }));
        open("pending");
        go(0);
        return;
      }
      const update = reply
        ? { ...e, notes: [...e.notes, { visibility: "角色", text: raw }] }
        : attachReport(b, e, raw);
      set(
        await write(
          { ...b, events: b.events.map((v) => (v.id === e.id ? update : v)) },
          [update],
        ),
      );
    });
  }
  function add(
    title: string,
    text: string,
    delta: number | null,
    goal?: string,
  ) {
    const at =
      time && !goal && title !== "康复完成"
        ? new Date(time).getTime()
        : Date.now();
    if (at < c.start || at > Date.now())
      return warn("记录时间应在建档起点与现在之间");
    if (routine(c)) return warn("日常特征无需治疗");
    const category = ["自主康复", "陪同康复"].includes(title)
      ? "康复"
      : title === "日常调理" || b.care.includes(title)
        ? "护理"
        : title === "居家休息"
          ? "休息"
          : title === "自定义治疗"
            ? "治疗"
            : title;
    if (category === "休息" && sleepMinutes(text) === 0)
      return warn("醒来再记录实际睡眠时长，例如「已醒，实睡7小时」。");
    if (!b.enabled || c.paused) return warn("请先恢复病程再记录");
    if (category==="休息" && overlapsSleep(b,at,sleepMinutes(text)||0))return warn("这段睡眠已经记录过了");
    const result = impact(
      b,
      c,
      category,
      b.care.includes(title) ? "专属" + text : text,
      at,
    );
    const e = {
      ...entry(c.id, title, text, 0, at),
      ...result,
      delta: delta ?? result.delta,
      goal,
    };
    adjust(null);
    const next = structuredClone(b),
      target = next.cases.find((v) => v.id === c.id)!;
    if (
      c.next &&
      c.next <= at &&
      ["自主康复", "陪同康复", "陪同复查", "自主就诊"].includes(title)
    ) {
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
  const incidents = b.events.filter(e=>e.incident && (tab===3 || !e.incident.resolved)).slice().reverse().map(e=>
                    <section key={e.id}>
                      <small>{e.incident!.past?"既往补述":"当次提及"} · {date(e.at)} 记下</small>
                      <h3>{e.incident!.name}</h3><p>{e.detail}</p><small>提及依据 · {e.incident!.basis}</small>
                      {e.incident!.resolved ? <small>{e.incident!.resolved==="history"?"仅存病史":"已关联档案"}</small> :
                      <><small>对话摘记，未计入当前病程</small>
                        <div className="ay-plan-actions">
                        <button onClick={()=>launchIncident(e)}>评估建档</button>
                        <button onClick={()=>save({...b,events:b.events.map(v=>v===e?{...e,incident:{...e.incident!,resolved:"history"}}:v)})}>仅留病史</button>
                        <button onClick={()=>{if(confirm("移除这条摘记？原对话保留。"))save({...b,events:b.events.filter(v=>v!==e)},[],e)}}>移除</button>
                        </div></>}
                    </section>);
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
      <main key={editor?"program":incident?"injury":edit ? "edit" : view || tab}>
        <fieldset disabled={busy}>
          {editor ? <PlanEditor item={editor.item} initial={editor.initial}
            cancel={()=>setEditor(undefined)} apply={v=>applyPlan(editor.item,v,editor.revision)}/>
          : incident ? <IncidentForm origin={incident.origin} assess={input=>report(undefined,false,undefined,input)} cancel={()=>startIncident(undefined)}/>
          : edit ? (
            <section>
              <h2>{view === "pending" ? "调整体检草稿" : "健康设定"}</h2>
              <input
                placeholder="病名或单独症状，也可自由填写"
                value={edit.name}
                onChange={(e) => patch({ name: e.target.value })}
              />
              <select
                value={routine(edit) ? "日常特征" : edit.kind}
                onChange={(e) =>
                  patch({
                    kind: e.target.value,
                    explicitKind: true,
                    days: draft("", e.target.value).days,
                  })
                }
              >
                {kinds.map((k) => (
                  <option key={k}>{k}</option>
                ))}
              </select>
              {routine(edit) && (
                <small>
                  日常特征仅作存档，不参与护理、复查、长期关注或每轮状态提示。
                </small>
              )}
              <details hidden={routine(edit)}>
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
              {!routine(edit) && (
                <>
                  {" "}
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
                  <details>
                    <summary>高级调整 · 病程、数值与人设接管</summary>
                    {staged(edit) ? (
                      <small>长期康复随阶段和疲劳自动推进</small>
                    ) : (
                      number("days", "模拟周期（天，0 为仅按事件）", 3650)
                    )}
                    {number("base", ongoing(edit) ? "初始稳定度 %" : "初始恢复 %")}
                    {number("cap", ongoing(edit) ? "稳定度上限 %" : "恢复上限 %")}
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
                  </details>
                  <textarea
                    value={edit.goals.join("\n")}
                    placeholder="动作与约定，每行一个"
                    onChange={(e) =>
                      patch({ goals: e.target.value.split("\n") })
                    }
                  />
                  <h3>谁来安排下一次？</h3>
                  <input
                    value={edit.plan}
                    placeholder="常规项目，留空不执行"
                    onChange={(e) => patch({ plan: e.target.value })}
                  />
                  {number("interval", "间隔天数", 365, 1)}
                  <select
                    value={edit.accompany ? "陪同" : edit.mode}
                    onChange={(e) =>
                      patch({
                        accompany: e.target.value === "陪同",
                        mode:
                          e.target.value === "陪同" ? "自主" : e.target.value,
                      })
                    }
                  >
                    {[
                      ["手动", "我来记录"],
                      ["自主", "让角色自己安排"],
                      ["自动", "按时自动记录训练"],
                      ["陪同", "下次等我陪同"],
                    ].map(([x, t]) => (
                      <option key={x} value={x}>
                        {t}
                      </option>
                    ))}
                  </select>
                  <small>
                    {edit.accompany
                      ? "保留预约，等你一起去，不会自动完成。"
                      : edit.mode === "自主"
                        ? "到期后提醒角色，由角色决定何时行动。需开启自主护理。"
                        : edit.mode === "自动"
                          ? "仅用于约好的训练。到期按真实时间补记，不调用 API。"
                          : "你记录后才算完成。没有计划可以留空。"}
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
                </>
              )}
              <button className="primary" onClick={commit}>
                {view === "pending" ? "返回审核" : "确认并保存"}
              </button>
              <button onClick={() => form(undefined)}>取消</button>
            </section>
          ) : exam ? (
            <ExamView color={color}
              exam={exam}
              b={b}
              back={() => open("")}
              edit={form}
              change={view === "pending" ? change : undefined}
              apply={apply}
              recommend={() =>
                save({
                  ...b,
                  pendingExam: {
                    ...exam,
                    findings: exam.findings.map((f) =>
                      f.selected &&
                      !f.uncertain &&
                      f.item.plan &&
                      !f.item.accompany &&
                      !b.cases.some((x) => x.name === f.item.name)
                        ? { ...f, item: { ...f.item, mode: "自主" } }
                        : f,
                    ),
                  },
                })
              }
              discard={() => {
                if (view !== "pending") {
                  return run(async () => {
                    const { next, removed, deleted, kept } = retractExam(
                      b,
                      exam.id,
                    );
                    if (
                      !confirm(
                        [
                          "删除这份体检？",
                          "一并撤销 " +
                            removed.length +
                            " 条记录及其批注、关联卡片。",
                          deleted.length &&
                            "移除新建项目及接管、计划：" + deleted.join("、"),
                          kept.length &&
                            "有后续记录或修改，保留独立档案和当前设置：" +
                              kept.join("、"),
                          "原有病程与已提取记忆不会被改写。此操作无法撤回。",
                        ]
                          .filter(Boolean)
                          .join("\n"),
                      )
                    )
                      return;
                    set(await write(next, [], removed));
                    open("");
                    pick([]);
                    go(0);
                  });
                }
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
              {tab !== 0 && selectable.length > 0 && (
                <select
                  value={c.id}
                  onChange={(e) => {
                    select(e.target.value);
                    adjust(null);
                    pick([]);
                    describe("");
                    when("");
                  }}
                >
                  {selectable.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.name} · {status(b, v).phase}
                    </option>
                  ))}
                </select>
              )}
              {tab === 0 && (
                <>
                  <Overview color={color}
                    b={b}
                    name={char.name}
                    report={() => (b.pendingExam ? open("pending") : report())}
                    manual={() => form(draft())}
                    incident={()=>launchIncident()}
                    enable={() =>
                      save(setEnabled(b,true))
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
                  {incidents}
                  {panel}
                </>
              )}
              {(tab === 1 || tab === 2) && !c && (
                <section>{b.cases.length ? "日常特征无需护理或跟踪。" : "从今日页添加第一份健康档案。"}</section>
              )}
              {tab === 1 && c && (
                <section>
                  <h2>{c.name}</h2>
                  <p>{summary(b, c)}</p>
                  <details>
                    <summary>管理方案与复核</summary>
                    {c.onset && <small>发生于 {c.onset}</small>}
                    {c.circumstances && <p>{c.circumstances}</p>}
                    {atTime(c,Date.now()) ? <PlanView p={atTime(c,Date.now())!}/> :
                      <p>{staged(c)?"沿用原有分阶段、疲劳和专项动作计算。只有确认替换才会调整今后事件收益。":"当前按已有病程记录，可单独拟定管理方案。"}</p>}
                    <div className="ay-plan-actions">
                      <button onClick={()=>report(undefined,false,c)}>{atTime(c,Date.now())||staged(c)?"重新评估":"补充方案"} · 1 次</button>
                      <button onClick={()=>setEditor({item:c,revision:b.revision})}>手动编辑方案</button>
                      <button onClick={()=>form(c)}>周期与复查安排</button>
                      {!!c.programs?.length && <button onClick={()=>{
                        if(confirm("恢复上一版规则？历史记录和进度不变。"))applyPlan(c,c.programs?.at(-2)?.value,b.revision);
                      }}>恢复上一版</button>}
                    </div>
                  </details>
                  <small>{observations(b,c,Date.now(),s.fatigue)}</small>
                  {!!c.circumstances && <button onClick={()=>form(c)}>调整当前阶段和周期</button>}
                  <h3>补记一次照顾</h3>
                  <small>已经自动记录的事不用再填。</small>
                  <select
                    value={label}
                    onChange={(e) => {
                      action(e.target.value);
                      adjust(null);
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
                      "工作",
                      "出行",
                      "过劳",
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
                  <details>
                    <summary>
                      恢复变化 ·{" "}
                      {effect === null
                        ? "按实际行为自动计算"
                        : effect + " 个百分点"}
                    </summary>
                    <input
                      type="range"
                      min="-10"
                      max="10"
                      step="0.01"
                      value={effect ?? 0}
                      onChange={(e) => adjust(+e.target.value)}
                    />
                    <button onClick={() => adjust(null)}>恢复自动计算</button>
                  </details>
                  <button
                    className="primary"
                    disabled={routine(c) || !b.enabled || s.done || !!c.paused}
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
                    <h2>{trait(c) ? "近期记录" : ongoing(c) ? "调理历程" : "恢复历程"}</h2>
                    <p>{summary(b, c)}</p>
                    {s?.done && !ongoing(c) && <div style={{display:'flex',alignItems:'center',justifyContent:'center',gap:12,margin:'12px 0',padding:8,border:'1px dashed currentColor',borderRadius:14}}>
                      <CollectionPatch theme={color} size={58}/><strong>康复完成</strong>
                    </div>}
                    {!trait(c) && <Trend book={b} item={c} />}
                    {events
                      .filter((e) => e.at >= c.start)
                      .slice(0, 30)
                      .map((e) => (
                        <div className={trait(c) ? "ay-log ay-note" : "ay-log"} key={e.id}>
                          <span>
                            {e.label}
                            <br />
                            <small>{date(e.at)}</small>
                          </span>
                          <b>
                            {trait(c)
                              ? e.detail
                              : display(status(b, c, e.at).progress) + "%"}
                          </b>
                        </div>
                      ))}
                    {!trait(c) && <button onClick={() => form(c)}>设置动作目标</button>}
                    {c.goals.filter(Boolean).map((g, i) => {
                      const found = goalsFor(b, c, g);
                      return (
                        <p key={i}>
                          {g}　{found || "等复查或实际完成"}{" "}
                          {found !== "实际达成" && (
                            <button onClick={() => add("实际达成", g, 0, g)}>
                              漏记了？补记已完成
                            </button>
                          )}
                        </p>
                      );
                    })}
                  </section>
                  <section>
                    <h3>手动调整</h3>
                    <small>
                      动作会随复查许可或实际完成自动更新。只有漏记或需要修正时才需操作。
                    </small>
                    <button disabled={!b.enabled}
                      onClick={() =>
                        save({
                          ...b,
                          cases: b.cases.map((x) =>
                            x === c
                              ? {
                                  ...c,
                                  paused: c.paused ? undefined : Date.now(),
                                  breaks: c.paused
                                    ? [...(c.breaks || []), [c.paused, Date.now()] as [number, number]]
                                    : c.breaks,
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
                    {b.enabled && !c.paused && !trait(c) && !ongoing(c) && !s.done && c.cap === 100 && (
                      <button
                        onClick={() => add("康复完成", "已恢复正常活动", 200)}
                      >
                        确认康复
                      </button>
                    )}
                    {s.done && (c.recur || c.kind === "易复发") && (
                      <button
                        onClick={() =>
                          form({
                            ...c,
                            start: Date.now(),
                            idle: 0,
                            breaks: [],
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
                      {x.targeted?"突发评估":"全面体检"} · {date(x.at)}
                      <Glyph n={5} />
                    </button>
                  ))}
                  {incidents}
                  {panel}
                  <section>
                    <h3>自动记录设置</h3>
                    <label>
                      <input
                        type="checkbox"
                        checked={b.enabled}
                        onChange={() =>
                          save(setEnabled(b,!b.enabled))
                        }
                      />
                      启用身体状态和病程推移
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
                      {e.companion && <small>陪同 · {e.companion}</small>}
                      {e.milestones?.map((m) => (
                        <p key={m.goal}>
                          {m.goal} · {m.label}
                        </p>
                      ))}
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
      {!edit && !exam && !editor && !incident && (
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
