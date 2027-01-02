import { brief, incidentHint, atTime, type Version } from "./management";
import { guidance, sleepTypes, splitCare, validAction } from "./protocol";
import {
  display as displayPercent, sameLoad, overlapsSleep, sleepMinutes,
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
export const ongoing = (c: Case) => c.kind === "长期管理" || c.kind === "易复发";
export const trait = (c: Case) =>
  ["长期体质", "身体特征", "日常特征"].includes(c.kind);
export type Case = {
  programs?: Version[];
  incidentId?: string;
  onset?:string;
  circumstances?:string;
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
  incident?: {name:string; basis:string; past:boolean; resolved?:string};
  finding?: string;
  category?: string;
  remoteId?: string;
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
  receivedCare?: string[];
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
  const end = Math.min(c.paused || now, now);
  // Historical samples must not subtract pauses that happened after the sample.
  const futureIdle = (c.breaks || []).reduce(
    (sum, [a, z]) => sum + Math.max(0, z - Math.max(end, a)), 0);
  const elapsed = Math.max(0, end - c.start - Math.max(0, (c.idle || 0) - futureIdle)) / DAY;
  const logs = b.events.filter(
    (e) => e.cid === c.id && e.at >= c.start && e.at <= now,
  );
  const change = logs.reduce((v, e) => v + e.delta, 0);
  // A newly assessed acute injury starts at today's estimate. Onset is history only.
  const fraction = c.days > 0 ? elapsed/c.days : 0;
  const t = c.circumstances && c.kind==="急性损伤" && fraction<1
    ? fraction*fraction*(3-2*fraction) : fraction;
  const time = (100-c.base)*t;
  const dynamic = staged(c) ? recovery(b, c, now, logs) : undefined;
  const progress =
    dynamic ?? Math.max(0, Math.min(c.cap, round(c.base + time + change)));
  const stable = ongoing(c) && progress >= 100;
  const done = !trait(c) && progress >= 100 && c.kind !== "长期管理";
  const target=(100-c.base-change)/Math.max(1,100-c.base);
  const finish=c.circumstances && c.kind==="急性损伤" && target>0 && target<1
    ? 0.5-Math.sin(Math.asin(1-2*target)/3) : target;
  const rest = done || stable
    ? 0
    : !staged(c) && c.days && c.cap === 100
      ? Math.ceil(
          Math.max(
            0,
            c.days * finish -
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
      : stable
        ? "目前平稳"
        : ongoing(c)
          ? (c.paused ? "已暂停" : "调理中")
      : done
        ? ((staged(c) || c.kind==="急性损伤") && c.recur ? "恢复后维持" : "已康复")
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
  const base = baseSummary(b,c,s);
  const extra = brief(b,c,Date.now(),s.fatigue,s.progress);
  if(!extra || routine(c))return base;
  const focus=extra.slice(0,120);
  return base.slice(0,76)+"；"+focus+(base.length>76?"；"+base.slice(76):"");
}
function baseSummary(b: Book, c: Case, s: ReturnType<typeof status>) {
  if (routine(c)) return c.name + " · " + c.limit;
  if (trait(c)) return c.name + "（长期关注，非持续发作）" + c.limit;
  if (ongoing(c)) return c.name + " · " + s.phase +
    "（本阶段稳定度" + displayPercent(s.progress) + "%，平稳不代表根治，不推定正在发作）" +
    "；既往表现与观察重点：" + c.limit +
    (c.next && (c.mode === "自主" || c.accompany) && c.next <= Date.now()
      ? "，待安排" + c.plan + (c.accompany ? "（约好陪同）" : "") : "");
  return (
    c.name +
    " · " +
    s.phase +
    (s.done
      ? (c.circumstances?"，本段模拟恢复结束，专项许可以复查为准":"，原有活动限制已解除") +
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
// Only a recorded start can reopen an earlier turn for reporting. Never infer wakefulness here.
function pendingSleepHint(b: Book, now: number, tz?: string | null) {
  let start: Entry | undefined;
  let settled = -Infinity;
  for (const e of b.events) {
    if (e.at > now || e.at < (b.resumedAt || 0)) continue;
    if (e.label === "睡眠起点" && (!start || e.at >= start.at)) start = e;
    if ((e.label === "休息" || e.label === "居家休息") && sleepMinutes(e.detail))
      settled = Math.max(settled, e.at);
  }
  if (!start || settled >= start.at) return "";
  const c = b.cases.find(item => item.id === start.cid);
  if (!c || c.paused || routine(c) || status(b, c, now).done) return "";
  let stamp = "";
  if (tz !== null) {
    try {
      stamp = new Date(start.at).toLocaleString("zh-CN", {
        timeZone: tz, month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
      }) + " ";
    } catch { /* A bad timezone must not suppress the rest of the health prompt. */ }
  }
  const example = JSON.stringify({主体:"角色本人",病项:c.name,事件:"休息",状态:"已完成",分类:"夜睡",已醒:true,详情:"夜间睡眠结束，醒后仍在赖床"})
    .replaceAll("<", "\\u003c");
  return "\n【安愈·待确认睡眠】你" + (stamp ? "于 " + stamp : "") + "记录了本人睡眠起点（" + (start.category === "准备" ? "准备" : "已入睡") + "），尚未结算。每轮回复前必须结合自身实际状态判断这段睡眠是否结束。仅准备睡不代表睡着，秒回或用户醒来不能证明你醒了。醒后赖床、玩手机、聊天、不愿起床仍算醒；短暂醒来准备继续睡或证据不足则暂不报。"
    + "仅此未结算睡眠可跨轮补报：若本人确认已醒，即便前几轮醒的也必须在本轮末尾隐藏补报一次，不必等用户问或在正文提及。已结算勿重复。按实际选夜睡、午睡、回笼觉或补觉，已知实睡分钟填数字，扣除清醒时间，未知不编造。示例仅示格式：<安愈>" + example + "</安愈>\n";
}

export function context(b: Book, actions = true, tz?: string | null) {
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
      .map((c) => {
        const line = summary(b, c, states.get(c)!);
        const budget = Math.max(40, Math.floor(760 / list.length) - 1);
        return line.length > budget ? line.slice(0, budget - 1) + "…" : line;
      })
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
        guidance +
        "护理只报本人实际接受的新护理，附“护理结果”:“已实施”，详情写清已做的动作。护理中断、膏药脱落或撕除、仅描述酸痛或原有贴敷状态均不报护理，也不据此报过劳。脱落后确已重新贴好，只报新贴这一次。" +
        pendingSleepHint(b, now, tz)
      : "") +
    (actions && b.auto ? incidentHint : "") +
    "\n"
  );
}
// Only veto contradictory care receipts. Never infer an event from chat text.
function interruptedCare(a: Record<string,string>) {
  if (a.事件 !== "护理" || typeof a.详情 !== "string") return false;
  if (a.护理结果 != null && a.护理结果 !== "已实施") return true;
  if (a.分类 && a.分类 !== "膏药") return false;
  const detail = a.详情.slice(0,400);
  const lost = /(?:膏药|药膏贴|药贴|贴膏)[^，。！？；\n没未不防免怕]{0,18}(?:脱落|掉了|扯掉|撕掉|弄掉|蹭掉|揭掉|被扯下|撕下|揭下|掉落)|(?:没有|无|未有)膏药覆盖/.exec(detail);
  if (!lost) return false;
  const after = detail.slice(lost.index + lost[0].length);
  return !after.split(/[，。！？；\n]/).some(part =>
    !/没|未|不|准备|打算|计划|待|想|要|等会|稍后/.test(part) &&
    /(?:重新|又|补|换|再)贴(?:好|上|了)|贴(?:好|上|了)(?:了)?(?:一张|一片)?新(?:的)?(?:膏药|药贴)|换上了?新(?:的)?(?:膏药|药贴)/.test(part)
  );
}

export function parse(raw: string) {
  const receipt=splitCare(raw);
  const actions = receipt.actions.filter(a => !interruptedCare(a));
  return {text: receipt.text, action: actions[0], actions: actions.filter(validAction)};
}

function completedSleep(b:Book,a:Record<string,string>,now:number,gap?:{start:number;at:number;minutes:number}) {
  const explicit=a.实睡分钟;
  if(explicit!=null){
    const minutes=Number(explicit);
    return Number.isInteger(minutes) && minutes>0 && minutes<=1440 ? "已醒，实睡"+minutes+"分钟" : "";
  }
  const last=b.events.filter(e=>e.at<now && (e.label==="睡眠起点" || e.load ||
    (["休息","居家休息"].includes(e.label) && sleepMinutes(e.detail)))).sort((a,b)=>b.at-a.at)[0];
  if(String(a.已醒)==="true" && last?.label==="睡眠起点" && last.at>=(b.resumedAt||0)){
    const duration=Math.floor((now-last.at)/60000);
    const night=a.分类==="夜睡";
    const minutes=Math.min(night?540:150,duration-(last.category==="准备"?(night?30:5):0));
    if(minutes>0 && duration<=(night?840:180))return "按入睡记录估算，已醒，实睡"+minutes+"分钟";
  }
  if(gap && a.分类==="夜睡" && gap.start>=(b.resumedAt||0) && (!last || last.at<=gap.start) &&
      (String(a.已醒)==="true" || String(a.自然夜睡)==="true"))
    return "按作息估算，已醒，实睡"+gap.minutes+"分钟";
  return "";
}
export function fromAction(
  b: Book,
  a: ReturnType<typeof parse>["action"],
  source: number,
  now=Date.now(),
  gap?:{start:number;at:number;minutes:number},
) {
  if (
    !b.enabled ||
    !b.auto ||
    !a ||
    typeof a.详情 !== "string" ||
    !a.详情.trim()
  )
    return;
  const structured = a.主体!=null || a.状态!=null || a.分类!=null;
  if ((structured && !validAction(a)) || interruptedCare(a)) return;
  const c = b.cases.find((c) => c.name === a.病项);
  if (
    !c ||
    routine(c) || now < c.start || now < (b.resumedAt||0) ||
    (status(b, c, now).done && a.事件 !== "动作达成") ||
    c.paused ||
    ![
      "就诊",
      "复查",
      "康复",
      "护理",
      "休息",
      "睡眠起点",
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
  if(c.accompany && ["就诊","复查","康复","治疗"].includes(a.事件) &&
      (String(a.用户在场)!=="true" || !a.陪同人 || /独自|自己|无人/.test(a.陪同人)))return;
  if(a.事件==="睡眠起点"){
    if(!structured)return;
    return {...entry(c.id,a.事件,a.状态,0,now),category:a.状态,source};
  }
  const sleeping=structured && a.事件==="休息" && sleepTypes.includes(a.分类);
  const detail=sleeping?completedSleep(b,a,now,gap):a.详情.slice(0,400);
  if(!detail)return;
  const category=sleeping?detail:structured?(a.分类 || a.事件):detail;
  const minutes = sleepMinutes(category);
  if (a.事件 === "休息" && minutes === 0) return;
  if (
    !structured && ["护理", "康复", "治疗"].includes(a.事件) &&
    minutes === 0 &&
    /躺|上床|垫腰|睡前|入睡|准备睡/.test(a.详情) &&
    !/热敷|按摩|揉腰|理疗|用药|贴膏|拉伸/.test(a.详情)
  )
    return;
  if(a.强度==="无效")return;
  const slept=a.事件==="休息" && !!minutes;
  if(slept && overlapsSleep(b,now,minutes!))return;
  const load=["工作","出行","负荷","过劳"].includes(a.事件);
  const prior=load && b.events.find(e=>e.load && e.at<=now && now-e.at<6*3600000 && sameLoad(e.category||e.detail,category));
  if(load && b.events.some(e=>e.cid===c.id && e.load && e.at<=now && now-e.at<6*3600000 && sameLoad(e.category||e.detail,category)))return;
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
        (source !== 0 && e.source === source &&
          e.cid === c.id &&
          (e.label === a.事件 ||
            (["就诊", "复查"].includes(e.label) &&
              ["就诊", "复查"].includes(a.事件)))) ||
        (!slept && e.cid === c.id &&
          e.label === a.事件 &&
          !["预约", "取消预约", "动作达成"].includes(e.label) &&
          Math.abs(now - e.at) <
            (["护理", "康复", "休息", "工作", "出行", "治疗"].includes(
              e.label,
            ) && (e.category||e.detail) !== category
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
    ...entry(c.id, a.事件, detail, 0, now),
    category:structured?a.分类:undefined,
    ...impact(
      b,
      c,
      a.事件,
      category,
      now,
      a.强度,
      a.影响!=="仅疲劳" && String(a.仅疲劳) !== "true",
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
      round(Math.min(100, (atTime(c,now) ? 1 : count) * impact(b, c, "康复", c.plan, now).delta)),
      now,
    );
    e.formerly = c.next;
    e.accompanied = c.accompany;
    b.events.push(e);
    c.next += count * Math.max(1, c.interval) * DAY;
  }
}
