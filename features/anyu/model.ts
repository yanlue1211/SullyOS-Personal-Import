export const DAY = 86400000;
export const kinds = [
  "短期",
  "急性损伤",
  "长期康复",
  "易复发",
  "长期管理",
  "永久影响",
  "临时状态",
];
export const examples = [
  "呼吸道 · 普通感冒、流感、急性咽炎、喉炎、扁桃体炎",
  "消化道 · 急性肠胃炎、消化不良、短暂腹泻、便秘",
  "口腔与眼耳 · 口腔溃疡、麦粒肿、结膜炎、耳闷",
  "皮肤与环境 · 晒伤、虫咬、痱子、轻微皮疹",
  "身体不适 · 发烧、畏寒、干咳、头痛、鼻塞、声音沙哑、恶心、落枕、晕车",
];
export const rules = [
  "按真实时间描述起病、变化及预计剩余时间，症状可以单独记录。",
  "分别评价疼痛与受限动作。",
  "区分日常活动、专项动作与耐受力，结合已完成的训练。",
  "区分稳定与发作，不能仅凭风险认定复发。",
  "关注稳定性和长期趋势。",
  "保留既定限制，说明可以改善的具体能力。",
  "短暂疲劳不推断为疾病。",
];
export type Case = {
  id: string;
  name: string;
  kind: string;
  start: number;
  days: number;
  base: number;
  pain: number;
  ability: number;
  limit: string;
  original: string;
  recur: boolean;
  cap: number;
  paused?: number;
  idle?: number;
  goals: string[];
  plan: string;
  interval: number;
  mode: string;
  next: number;
  accompany?: boolean;
};
export type Note = { text: string; visibility: string };
export type Entry = {
  id: string;
  cid: string;
  at: number;
  label: string;
  detail: string;
  delta: number;
  source?: number;
  report?: string;
  notes: Note[];
  cards?: number[];
  goal?: string;
  formerly?: number;
  snapshot?: string;
  accompanied?: boolean;
};
export type Book = {
  exams?: import("./exam").Exam[];
  pendingExam?: import("./exam").Exam;
  charId: string;
  enabled: boolean;
  cases: Case[];
  events: Entry[];
  care: string[];
  rate: number;
  checked: number;
  auto: boolean;
  revision: number;
};
export const blank = (charId: string): Book => ({
  charId,
  enabled: false,
  cases: [],
  events: [],
  care: [],
  rate: 0,
  checked: Date.now(),
  auto: true,
  revision: 0,
});
export function draft(name = "", kind = "短期"): Case {
  return {
    id: crypto.randomUUID(),
    name,
    kind,
    start: Date.now(),
    days: kind === "短期" ? 5 : kind === "临时状态" ? 1 : 0,
    base: 0,
    pain: 0,
    ability: 100,
    limit: "",
    original: "",
    cap: 100,
    recur: false,
    goals: [],
    plan: "",
    interval: 7,
    next: 0,
    mode: "手动",
  };
}
export function entry(
  cid: string,
  label: string,
  detail: string,
  delta = 0,
  at = Date.now(),
): Entry {
  return { id: crypto.randomUUID(), cid, label, detail, delta, at, notes: [] };
}
export function status(b: Book, c: Case, now = Date.now()) {
  const elapsed =
    Math.max(0, Math.min(c.paused || now, now) - c.start - (c.idle || 0)) / DAY;
  const logs = b.events.filter(
    (e) => e.cid === c.id && e.at >= c.start && e.at <= now,
  );
  const change = logs.reduce((v, e) => v + e.delta, 0);
  const time = c.days > 0 ? (elapsed * (100 - c.base)) / c.days : 0;
  const progress = Math.max(
    0,
    Math.min(c.cap, Math.floor(c.base + time + change)),
  );
  const done = progress >= 100;
  const rest = done
    ? 0
    : c.days && c.cap === 100
      ? Math.ceil(
          Math.max(
            0,
            (c.days * (100 - c.base - change)) / Math.max(1, 100 - c.base) -
              elapsed,
          ) * 24,
        )
      : null;
  const pain = done
    ? 0
    : Math.min(
        10,
        Math.max(
          0,
          Math.round((c.pain * (100 - progress)) / Math.max(1, 100 - c.base)) +
            (logs.some((e) => e.delta < 0 && now - e.at < DAY) ? 1 : 0),
        ),
      );
  const ability = done
    ? 100
    : Math.min(
        100,
        Math.max(
          0,
          c.ability +
            Math.trunc(
              ((progress - c.base) * (100 - c.ability)) /
                Math.max(1, 100 - c.base),
            ),
        ),
      );
  const phase = done
    ? "已康复"
    : c.paused
      ? "已暂停"
      : progress >= 80
        ? "恢复后期"
        : progress >= 50
          ? "逐步恢复"
          : progress >= 20
            ? "恢复中"
            : "观察中";
  return {
    progress,
    done,
    pain,
    ability,
    phase,
    rest,
    elapsed: Math.floor(elapsed),
  };
}
export function summary(b: Book, c: Case) {
  const s = status(b, c);
  return (
    c.name +
    " · " +
    s.phase +
    (s.done
      ? "，原有活动限制已解除" +
        (c.goals.length
          ? "；约定是否完成以实际经历为准：" +
            c.goals
              .filter(
                (g) =>
                  !b.events.some(
                    (e) =>
                      e.cid === c.id && e.goal === g && e.label === "实际达成",
                  ),
              )
              .join("、")
          : "")
      : "，疼痛" +
        s.pain +
        "/10，活动能力" +
        s.ability +
        "%，" +
        (s.progress >= 75 ? "原先限制已减轻，结合已恢复动作判断：" : "") +
        c.limit +
        c.goals
          .filter(Boolean)
          .slice(0, 6)
          .map((g) => {
            const hit = b.events
              .filter((e) => e.cid === c.id && e.goal === g)
              .at(-1);
            return "；" + g + "（" + (hit?.label || "待评估") + "）";
          })
          .join("") +
        (s.rest != null ? "，预计余" + s.rest + "小时" : "") +
        (c.next && (c.mode === "自主" || c.accompany) && c.next <= Date.now()
          ? "，待安排" + c.plan + (c.accompany ? "（约好陪同）" : "")
          : ""))
  );
}
export function context(b: Book, actions = true) {
  if (!b.enabled) return "";
  const list = b.cases.filter(
    (c) => !status(b, c).done || c.original || !c.days,
  );
  if (!list.length) return "";
  return (
    "\n【安愈 · 现状优先于旧设定和回忆】" +
    list
      .sort((a, z) => Number(status(b, a).done) - Number(status(b, z).done))
      .map((c) => summary(b, c))
      .join("；")
      .slice(0, 620) +
    "。保持原有性格，无关时不提，不主动编造不适或复发，普通疲劳不算生病。" +
    (actions && b.auto && list.some((c) => !status(b, c).done)
      ? "可自主安排、邀请陪同或请求护理" +
        b.care.join("、").slice(0, 90) +
        '。仅当本轮确实完成就诊/复查/康复/护理/休息或明确过劳时，正文后最多附一条<安愈>{"病项":"已有名称","事件":"康复","详情":"本次事实"}</安愈>。计划、回忆、重复转述不记。'
      : "") +
    "\n"
  );
}
export function parse(raw: string) {
  const match = raw.match(/<安愈>([\s\S]*?)<\/安愈>/);
  let action: Record<string, string> | undefined;
  try {
    if (match) action = JSON.parse(match[1]);
  } catch {}
  return {
    text: raw.replace(/<安愈>[\s\S]*?(?:<\/安愈>|$)/g, "").trim(),
    action,
  };
}
export function fromAction(
  b: Book,
  a: ReturnType<typeof parse>["action"],
  source: number,
) {
  if (
    !b.enabled ||
    !b.auto ||
    !a ||
    typeof a.详情 !== "string" ||
    !a.详情.trim()
  )
    return;
  const c = b.cases.find((c) => c.name === a.病项);
  if (
    !c ||
    status(b, c).done ||
    c.paused ||
    !["就诊", "复查", "康复", "护理", "休息", "过劳"].includes(a.事件)
  )
    return;
  if (
    b.events.some(
      (e) =>
        e.source === source ||
        (e.cid === c.id &&
          e.label === a.事件 &&
          Date.now() - e.at < 6 * 3600000),
    )
  )
    return;
  return {
    ...entry(
      c.id,
      a.事件,
      a.详情.slice(0, 400),
      a.事件 === "过劳"
        ? -1
        : a.事件 === "康复"
          ? 2
          : ["护理", "休息"].includes(a.事件)
            ? 1
            : 0,
    ),
    source,
  };
}
// One draw per visit day, never replay missed days. Diagnoses never enter the draw.
export function tick(b: Book, now = Date.now(), random = Math.random) {
  if (!b.enabled) return;
  if (b.rate && now - b.checked >= DAY) {
    b.checked = now;
    if (
      !b.cases.some(
        (c) => !status(b, c, now).done || now - c.start < 60 * DAY,
      ) &&
      random() < Math.min(0.004, b.rate)
    ) {
      const pool = [
        "嗓子干涩",
        "眼睛疲劳",
        "轻微鼻塞",
        "短暂腹胀",
        "肩颈酸胀",
        "嘴唇干裂",
        "轻微头痛",
        "声音略哑",
      ].filter((n) => !b.cases.slice(-5).some((c) => c.name === n));
      const c = draft(pool[Math.floor(random() * pool.length)], "临时状态");
      c.start = now;
      b.cases.push(c);
    }
  }
  for (const c of b.cases) {
    if (
      !c.next ||
      c.next > now ||
      c.accompany ||
      c.mode !== "自动" ||
      c.paused ||
      status(b, c, now).done
    )
      continue;
    const count =
      1 + Math.floor((now - c.next) / (Math.max(1, c.interval) * DAY));
    const e = entry(
      c.id,
      "计划康复",
      c.plan + " × " + count,
      Math.min(100, count * 2),
      now,
    );
    e.formerly = c.next;
    e.accompanied = c.accompany;
    b.events.push(e);
    c.next += count * Math.max(1, c.interval) * DAY;
  }
}
