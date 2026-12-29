import {
  sameLoad, overlapsSleep, sleepMinutes,
  staged,
  recovery,
  round,
  impact,
  fatigueAt,
  routine,
} from "./rhythm";
export const DAY = 86400000;
export const kinds = [
  "短期",
  "急性损伤",
  "长期康复",
  "易复发",
  "长期管理",
  "永久影响",
  "临时状态",
  "长期体质",
  "身体特征",
  "日常特征",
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
  "区分易感性和实际发作。",
  "按原设描述，不推断疾病。",
  "日常特征无需关注",
];
export const trait = (c: Case) =>
  ["长期体质", "身体特征", "日常特征"].includes(c.kind);
export type Case = {
  explicitKind?: boolean;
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
  breaks?: [number, number][];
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
  fatigue?: number;
  ache?: number;
  load?: boolean;
  careAction?: boolean;
  examId?: string;
  milestones?: { goal: string; label: string }[];
  companion?: string;
  appointment?: string;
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
  disabledAt?: number;
  resumedAt?: number;
  rhythmFrom?: number;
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
export function setEnabled(b:Book,enabled:boolean,now=Date.now()):Book {
  if(b.enabled===enabled)return b;
  const next={...b,enabled,checked:now,disabledAt:enabled?undefined:now};
  if(enabled){
    next.resumedAt=now;
    const since=b.disabledAt;
    if(since && since<now)next.cases=b.cases.map(c=>{
      if(c.paused)return c;
      const start=Math.max(since,c.start),span=Math.max(0,now-start);
      return {...c,idle:(c.idle||0)+span,breaks:[...(c.breaks||[]),[start,now] as [number,number]],
        next:c.next?c.next+span:0};
    });
  }
  return next;
}
export function status(b: Book, c: Case, now = Date.now(), sharedFatigue?: number) {
  if(!b.enabled && b.disabledAt)now=Math.min(now,b.disabledAt);
  const elapsed =
    Math.max(0, Math.min(c.paused || now, now) - c.start - (c.idle || 0)) / DAY;
  const logs = b.events.filter(
    (e) => e.cid === c.id && e.at >= c.start && e.at <= now,
  );
  const change = logs.reduce((v, e) => v + e.delta, 0);
  const time = c.days > 0 ? (elapsed * (100 - c.base)) / c.days : 0;
  const dynamic = staged(c) ? recovery(b, c, now, logs) : undefined;
  const progress =
    dynamic ?? Math.max(0, Math.min(c.cap, round(c.base + time + change)));
  const done = !trait(c) && progress >= 100;
  const rest = done
    ? 0
    : !staged(c) && c.days && c.cap === 100
      ? Math.ceil(
          Math.max(
            0,
            (c.days * (100 - c.base - change)) / Math.max(1, 100 - c.base) -
              elapsed,
          ) * 24,
        )
      : null;
  const fatigue = sharedFatigue ?? fatigueAt(b, now);
  const relief = logs.reduce(
    (n, e) =>
      n +
      (e.ache ?? (e.delta < 0 ? 1 : 0)) *
        Math.max(0, 1 - (now - e.at) / (DAY * 0.5)),
    0,
  );
  const pain = done
    ? 0
    : Math.max(
        0,
        Math.min(
          10,
          Math.round(
            ((c.pain * (100 - progress)) / Math.max(1, 100 - c.base) + relief) *
              10,
          ) / 10,
        ),
      );
  const ability = done
    ? 100
    : Math.max(
        0,
        Math.min(
          100,
          Math.round(
            c.ability +
              ((progress - c.base) * (100 - c.ability)) /
                Math.max(1, 100 - c.base) -
              relief * 2 -
              Math.max(0, fatigue - 65) * 0.22,
          ),
        ),
      );
  const phase = routine(c)
    ? "日常特征"
    : trait(c)
      ? "长期关注"
      : done
        ? "已康复"
        : c.paused
          ? "已暂停"
          : progress >= 80
            ? progress >= 95
              ? "维持期"
              : "恢复后期"
            : progress >= 50
              ? "逐步恢复"
              : progress >= 20
                ? "恢复中"
                : "观察中";
  return {
    progress,
    fatigue,
    done,
    pain,
    ability,
    phase,
    rest,
    elapsed: Math.floor(elapsed),
  };
}
export function goalsFor(b: Book, c: Case, goal: string) {
  const matches = b.events
    .filter((e) => e.cid === c.id && e.at >= c.start && e.at <= Date.now())
    .flatMap((e) => [
      ...(e.goal === goal ? [e.label] : []),
      ...(e.milestones || [])
        .filter((m) => m.goal === goal)
        .map((m) => m.label),
    ]);
  return matches.includes("实际达成")
    ? "实际达成"
    : matches.includes("能力解锁")
      ? "能力解锁"
      : undefined;
}
export function summary(b: Book, c: Case, s = status(b, c)) {
  if (routine(c)) return c.name + " · " + c.limit;
  if (trait(c)) return c.name + "（长期关注，非持续发作）" + c.limit;
  return (
    c.name +
    " · " +
    s.phase +
    (s.done
      ? "，原有活动限制已解除" +
        (c.goals.length
          ? "；约定是否完成以实际经历为准：" +
            c.goals.filter((g) => goalsFor(b, c, g) !== "实际达成").join("、")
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
            const hit = goalsFor(b, c, g);
            return "；" + g + "（" + (hit || "待评估") + "）";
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
  const now=Date.now(), fatigue=fatigueAt(b,now);
  const states=new Map(b.cases.filter(c=>!routine(c)).map(c=>[c,status(b,c,now,fatigue)] as const));
  const list = b.cases
    .filter((c) => !routine(c))
    .filter(
      (c) =>
        !states.get(c)!.done ||
        c.goals.some((g) => goalsFor(b, c, g) !== "实际达成") ||
        c.original ||
        !c.days,
    );
  if (!list.length) return "";
  return (
    "\n【安愈 · 现状优先】疲劳" +
    Math.round(fatigue) +
    "% · " +
    list
      .sort((a, z) => Number(states.get(a)!.done) - Number(states.get(z)!.done))
      .map((c) => summary(b, c, states.get(c)!))
      .join("；")
      .slice(0, 760) +
    list
      .map((c) => {
        const last = b.events
          .filter(
            (e) =>
              e.cid === c.id &&
              [
                "预约",
                "取消预约",
                "就诊",
                "复查",
                "陪同复查",
                "自主就诊",
              ].includes(e.label),
          )
          .sort((a, z) => z.at - a.at)[0];
        if (!last?.appointment) return "";
        const date = new Date(),
          today = [
            date.getFullYear(),
            String(date.getMonth() + 1).padStart(2, "0"),
            String(date.getDate()).padStart(2, "0"),
          ].join("-");
        return (
          "；" +
          c.name +
          "约定" +
          last.appointment +
          " " +
          last.detail.slice(0, 90) +
          (last.appointment === today
            ? "（今天，合适时自然提醒）"
            : "（未确认完成）")
        );
      })
      .join("") +
    "。保持原有性格，无关时不提，不主动编造不适或复发，普通疲劳不算生病。" +
    (actions &&
    b.auto &&
    list.some(
      (c) =>
        !states.get(c)!.done ||
        c.goals.some((g) => goalsFor(b, c, g) !== "实际达成"),
    )
      ? "可自主安排、邀请陪同或请求护理" +
        b.care.join("、").slice(0, 90) +
        '。只记本轮实际完成或首次告知的事，末尾每项附<安愈>{"病项":"已有原名","事件":"护理","详情":"热敷","强度":"常规"}</安愈>，最多3项。事件选就诊/复查/康复(理疗、疗养)/治疗/护理/休息/工作/出行/过劳。详情写具体动作，按职业习惯判断强度低/常规/高/无效；奔波久坐、拍摄、舞台集训、明确缺觉也记，晚睡但睡足不扣，同次只记主要负荷一次，普通害羞脸红不记，不影响局部时附“仅疲劳”:true。躺下、垫腰准备睡、入睡不记；醒后仅凭明确实睡时长或剧情中已知的入睡和醒来时间扣除清醒段，休息详情写“已醒，实睡N分钟”（N据实换算），午睡和回笼觉分次记，不按聊天间隔或计划猜测。不虚构、重复或结算计划；预约另附“日期”YYYY-MM-DD，可取消预约。就诊护理附“陪同人”。复查明确许可附“获准动作”数组，完成目标用动作达成附“实际完成”数组，均照抄目标。'
      : "") +
    "\n"
  );
}
export function parse(raw: string) {
  const matches = raw.matchAll(/<安愈>([\s\S]*?)<\/安愈>/g);
  const actions: Record<string, string>[] = [];
  for (const match of matches)
    try {
      const a = JSON.parse(match[1]);
      if (a && typeof a === "object" && !Array.isArray(a)) actions.push(a);
      if (actions.length === 3) break;
    } catch {}
  return {
    text: raw.replace(/<安愈>[\s\S]*?(?:<\/安愈>|$)/g, "").trim(),
    action: actions[0],
    actions,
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
    routine(c) ||
    (status(b, c).done && a.事件 !== "动作达成") ||
    c.paused ||
    ![
      "就诊",
      "复查",
      "康复",
      "护理",
      "休息",
      "过劳",
      "工作",
      "出行",
      "治疗",
      "负荷",
      "动作达成",
      "预约",
      "取消预约",
    ].includes(a.事件)
  )
    return;
  const minutes = sleepMinutes(a.详情.slice(0, 400));
  if (a.事件 === "休息" && minutes === 0) return;
  if (
    ["护理", "康复", "治疗"].includes(a.事件) &&
    minutes === 0 &&
    /躺|上床|垫腰|睡前|入睡|准备睡/.test(a.详情) &&
    !/热敷|按摩|揉腰|理疗|用药|贴膏|拉伸/.test(a.详情)
  )
    return;
  if(a.强度==="无效")return;
  const slept=a.事件==="休息" && !!minutes;
  if(slept && overlapsSleep(b,Date.now(),minutes!))return;
  const load=["工作","出行","负荷","过劳"].includes(a.事件);
  const prior=load && b.events.find(e=>e.load && e.at<=Date.now() && Date.now()-e.at<6*3600000 && sameLoad(e.detail,a.详情));
  if(load && b.events.some(e=>e.cid===c.id && e.load && e.at<=Date.now() && Date.now()-e.at<6*3600000 && sameLoad(e.detail,a.详情)))return;
  const appointment = a.事件 === "预约" ? a.日期 : undefined;
  if (
    a.事件 === "预约" &&
    (!/^\d{4}-\d{2}-\d{2}$/.test(appointment || "") ||
      !Number.isFinite(Date.parse(appointment!)) ||
      new Date(appointment!).toISOString().slice(0, 10) !== appointment)
  )
    return;
  if (
    b.events.some(
      (e) =>
        (e.source === source &&
          e.cid === c.id &&
          (e.label === a.事件 ||
            (["就诊", "复查"].includes(e.label) &&
              ["就诊", "复查"].includes(a.事件)))) ||
        (!slept && e.cid === c.id &&
          e.label === a.事件 &&
          !["预约", "取消预约", "动作达成"].includes(e.label) &&
          Date.now() - e.at <
            (["护理", "康复", "休息", "工作", "出行", "治疗"].includes(
              e.label,
            ) && e.detail !== a.详情
              ? 0.5
              : 6) *
              3600000),
    )
  )
    return;
  const milestones = ["预约", "取消预约"].includes(a.事件)
    ? []
    : c.goals.flatMap((goal) =>
        Array.isArray(a.实际完成) &&
        a.实际完成.includes(goal) &&
        goalsFor(b, c, goal) !== "实际达成"
          ? [{ goal, label: "实际达成" }]
          : ["就诊", "复查"].includes(a.事件) &&
              Array.isArray(a.获准动作) &&
              a.获准动作.includes(goal) &&
              !goalsFor(b, c, goal)
            ? [{ goal, label: "能力解锁" }]
            : [],
      );
  if (a.事件 === "动作达成" && !milestones.length) return;
  return {
    appointment,
    milestones,
    companion: typeof a.陪同人 === "string" ? a.陪同人.slice(0, 60) : undefined,
    ...entry(c.id, a.事件, a.详情.slice(0, 400)),
    ...impact(
      b,
      c,
      a.事件,
      a.详情.slice(0, 400),
      Date.now(),
      a.强度,
      String(a.仅疲劳) !== "true",
    ),
    ...(prior ? {fatigue:0} : {}),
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
        (c) =>
          !routine(c) && (!status(b, c, now).done || now - c.start < 60 * DAY),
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
      routine(c) ||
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
      round(Math.min(100, count * impact(b, c, "康复", c.plan, now).delta)),
      now,
    );
    e.formerly = c.next;
    e.accompanied = c.accompany;
    b.events.push(e);
    c.next += count * Math.max(1, c.interval) * DAY;
  }
}
