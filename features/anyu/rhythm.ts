import { atTime, managedDelta } from "./management";
import type { Book, Case, Entry } from "./model";
const day = 86400000,
  hour = day / 24;
export const clamp = (x: number, max = 100) => Math.min(max, Math.max(0, x));
export const round = (x: number) => Math.round(x * 1000) / 1000 + 0;
export const ordinaryFlush = (name: string, evidence: string) =>
  /脸红|面红|泛红/.test(name) &&
  /害羞|腼腆|不好意思|容易脸红|易脸红/.test(name + evidence) &&
  !/过敏|皮疹|瘙痒|刺痛|红肿|灼痛|炎症|发热|皮炎/.test(name + evidence);
export const routine = (c: Case) =>
  c.kind === "日常特征" ||
  (!c.explicitKind &&
    ["身体特征", "长期体质"].includes(c.kind) &&
    ordinaryFlush(c.name, c.limit + c.original));
export const display = (x: number) =>
  Math.min(x < 100 ? 99.9 : 100, Math.round(x * 10) / 10);
export const staged = (c: Case) => c.kind === "长期康复";
export const efficiency = (f: number) => {
  const points = [
    [0, 1.2],
    [5, 1.2],
    [17.5, 1.1],
    [32.5, 1],
    [47.5, 0.85],
    [62.5, 0.65],
    [75, 0.4],
    [85, 0.2],
    [95, 0],
  ];
  for (let i = 1; i < points.length; i++) {
    const [a, x] = points[i - 1],
      [b, y] = points[i];
    if (f <= b) return x + ((y - x) * (f - a)) / (b - a);
  }
  return 0;
};
// Calibrated on a 180-day fixture with four trips per week and two concert cycles.
const rate = (p: number) =>
  p < 30
    ? 0.28
    : p < 50
      ? 0.22
      : p < 70
        ? 0.19
        : p < 80
          ? 0.15
          : p < 90
            ? 0.08
            : p < 95
              ? 0.04
              : 0.01;
// Select one principal activity. A performance is not also a rehearsal and a workout.
// Values are fictional game parameters: progress points, whole-body fatigue, local pain.
const loads: [RegExp, number, number, number][] = [
  [/带伤硬撑|极限超负荷|强忍.*坚持/, -2, 65, 4],
  [/连开|连场|连续.*演出/, -1.5, 60, 3],
  [/彩排|走台/, -0.5, 38, 2],
  [/演唱会/, -1.1, 53, 3],
  [/晚会|多首唱跳/, -0.6, 35, 2],
  [/舞台|音乐节|打歌/, -0.35, 29, 1.5],
  [/超长.*集训|通宵排练/, -0.45, 38, 2],
  [/集训|高强度.*练/, -0.21, 29, 1.4],
  [/排练|舞蹈|练舞/, -0.04, 14, 0.4],
  [/吊威亚|动作戏/, -0.4, 32, 2],
  [/体力综艺|户外竞技/, -0.35, 30, 1.5],
  [/综艺/, -0.1, 16, 0.5],
  [/通宵/, -0.4, 44, 1],
  [/睡眠不足|没睡够|缺觉/, -0.2, 26, 0.5],
  [/熬夜/, -0.05, 11, 0.2],
  [/转机|赶行程/, -0.25, 30, 1],
  [/长途飞|长途航/, -0.15, 22, 1],
  [/短途/, -0.05, 9, 0.3],
  [/航班|出差|高铁|飞机|飞行/, -0.075, 14, 0.6],
  [/久坐|长时间坐/, -0.06, 10, 0.5],
  [/久站|长时间站/, -0.03, 7, 0.3],
  [/负重|搬.*行李/, -0.08, 11, 0.5],
  [/录歌|配音|采访|直播|营业/, -0.01, 8, 0.1],
  [/全天.*拍/, -0.15, 19, 1],
  [/拍戏|影视/, -0.08, 13, 0.6],
  [/商务|站台/, -0.05, 11, 0.3],
  [/物料|拍摄|杂志/, -0.06, 12, 0.4],
  [/散步|逛街/, 0, 5, 0],
];
// null is ordinary daytime rest. Zero means no completed sleep evidence.
export function sleepMinutes(text: string): number | null {
  if (!/睡|入眠|醒|回笼觉|补觉|小憩|眯|晚安|躺|上床|就寝|垫腰|卧床/.test(text))
    return null;
  if (
    /还是没睡|没能睡|未入睡|睡不够|还在睡|没有醒|没醒|尚未|没睡|如果|争取|希望|准备|打算|预计|计划|想睡|要睡|还没醒|未醒|没睡着|仍在睡|正在睡|睡梦中|没合眼|睡不着|定了闹钟/.test(
      text,
    )
  )
    return 0;
  const normalized = normalizeSleepDuration(text);
  const match = normalized.match(
    /(?:实睡|实际睡眠|睡眠时长|睡足|睡满|睡够|睡了|眯了|回笼觉|补觉了|小憩了|午睡了?|睡)(?:约|共|近|整整)?(\d+(?:\.\d+)?)个?(小时|分钟)(?:(\d+)分)?/,
  );
  if (
    !match ||
    !/醒|起床了|起身了|实睡|实际睡眠|睡了|眯了|小憩了|补觉了/.test(text)
  )
    return 0;
  const mins =
    Number(match[1]) * (match[2] === "小时" ? 60 : 1) + Number(match[3] || 0);
  return mins > 0 && mins <= 1440 ? mins : 0;
}
export function impact(
  b: Book,
  c: Case,
  label: string,
  text: string,
  at: number,
  level = "",
  related = true,
) {
  const logs = b.events.filter(
    (e) => e.cid === c.id && e.at <= at && e.at > at - 7 * day,
  );
  let delta = 0,
    fatigue = 0,
    ache = 0;
  const load = ["工作", "过劳", "出行", "负荷"].includes(label);
  if (load) {
    const row = loads.find(([re]) => re.test(text));
    [, delta, fatigue, ache] = row || [
      /./,
      label === "过劳" ? -0.45 : 0,
      label === "过劳" ? 35 : 8,
      label === "过劳" ? 1 : 0,
    ];
    const k = level === "高" ? 1.25 : level === "低" ? 0.6 : 1;
    fatigue *= k;
    delta *= k;
    ache *= k;
    if (/录歌|配音/.test(text) && /嗓|咽|喉|声带/.test(c.name)) {
      delta = -0.18 * k;
      ache = 1.5 * k;
    }
    if (!related || (/录歌|配音/.test(text) && /腰|膝|脚|腿/.test(c.name))) {
      delta = 0;
      ache = 0;
    }
    const loss = (span: number) =>
      logs.reduce(
        (n, e) => n + (e.load && e.at > at - span ? Math.max(0, -e.delta) : 0),
        0,
      );
    delta = -clamp(
      -delta,
      Math.max(0, Math.min(3 - loss(day), 8 - loss(7 * day))),
    );
  } else if (label === "护理") {
    const times = logs.filter((e) => e.careAction && e.at > at - day).length;
    [delta, fatigue, ache] = /综合护理|热敷.*按摩|按摩.*热敷/.test(text)
      ? [0.25, -10, -1.6]
      : /随手|揉了两下|揉两下/.test(text)
        ? [0.02, -1, -0.2]
        : /短暂|短时/.test(text)
          ? [0.05, -3, -0.5]
          : /专属/.test(text)
            ? [0.18, -8, -1.3]
            : /按摩|揉腰/.test(text)
              ? [0.15, -6, -1.1]
              : /膏药/.test(text)
                ? [0.08, 0, -0.7]
                : /拉伸/.test(text)
                  ? [0.12, -3, -0.3]
                  : [0.12, -5, -1];
    const scale = [1, 0.5, 0.2, 0][Math.min(times, 3)];
    delta *= scale;
    fatigue *= scale;
    ache *= scale;
  } else if (label === "康复" || label === "治疗") {
    [delta, fatigue, ache] = /理疗/.test(text)
      ? [0.42, -9, -1.6]
      : /集中疗养|集中康复/.test(text)
        ? [1, -15, -2]
        : /专项康复/.test(text)
          ? [0.75, 8, -0.7]
          : label === "治疗"
            ? [0.25, 0, -0.7]
            : [0.55, 6, -0.3];
  } else if (label === "休息") {
    const minutes = sleepMinutes(text);
    if (minutes) {
      const ratio = Math.min(1, minutes / 480);
      fatigue = -53 * ratio;
      ache = -0.7 * ratio;
      delta = minutes >= 420 ? 0.045 : minutes >= 30 ? 0.02 * ratio : 0;
    } else if (minutes === null)
      [delta, fatigue, ache] = /集中休养/.test(text)
        ? [0.35, -68, -1.5]
        : /整天|一天|全天/.test(text)
          ? [0.22, -54, -1]
          : /半天/.test(text)
            ? [0.1, -28, -0.5]
            : [0, -6, -0.2];
  }
  if (!load && related && ["护理", "康复", "治疗"].includes(label)) {
    const factor = level === "低" ? 0.65 : level === "高" ? 1.15 : 1;
    delta *= factor;
    ache *= factor;
  }
  if (!load && !related) {
    delta = 0;
    ache = 0;
  }
  if (level === "无效") {
    fatigue = delta = ache = 0;
    return {delta, fatigue, ache, load:false, careAction:false};
  }
  const p=atTime(c,at);
  if(p && related){
    const all=b.events.filter(e=>e.cid===c.id && Math.abs(at-e.at)<day);
    delta=managedDelta(p,all,at,label,text,delta,load,level);
    if(p.track==="体质观察") ache=0;
  }
  if (["长期体质", "身体特征", "日常特征"].includes(c.kind)) delta = 0;
  return {
    delta: round(delta),
    fatigue: round(fatigue),
    ache: round(ache),
    load,
    careAction: label === "护理",
  };
}
// Replay changes, not a mutable balance. Undoing a turn removes its fatigue and pain too.
function decayed(f: number, ms: number) {
  return Math.max(0, f - (ms / hour) * 1.65);
}
export function fatigueAt(b: Book, now = Date.now()) {
  let f = 0,
    t = 0;
  for (const e of b.events
    .filter((e) => e.fatigue && e.at <= now)
    .sort((a, z) => a.at - z.at)) {
    f = clamp(decayed(f, e.at - t) + (e.fatigue || 0));
    t = e.at;
  }
  return round(decayed(f, now - t));
}
export function recovery(b: Book, c: Case, now: number, logs: Entry[]) {
  const end = Math.min(now, c.paused || now);
  const start = Math.max(c.start, b.rhythmFrom ?? c.start);
  if (end < start) return undefined;
  const old = logs.filter((e) => e.at < start);
  const breaks = c.breaks || [];
  const pastIdle =
    (c.idle || 0) -
    breaks.reduce(
      (sum, [a, z]) => sum + Math.max(0, z - Math.max(start, a)),
      0,
    );
  const before = Math.max(0, start - c.start - Math.max(0, pastIdle));
  let p = clamp(
    c.base +
      old.reduce((n, e) => n + e.delta, 0) +
      (c.days ? ((before / day) * (100 - c.base)) / c.days : 0),
    c.cap,
  );
  let t = start,
    f = fatigueAt(b, start - 1);
  function advance(to: number) {
    for (const [a, z] of breaks) {
      if (z <= t || a >= to) continue;
      if (a > t) accrue(a);
      const stop = Math.min(z, to);
      f = decayed(f, stop - t);
      t = stop;
    }
    accrue(to);
  }
  function accrue(to: number) {
    // Integrate at most six hours at a time. Long idle gaps saturate at the cap.
    while (t < to && p < c.cap) {
      const span = Math.min(6 * hour, to - t);
      p = clamp(
        p + (0.69 * rate(p) * efficiency(decayed(f, span / 2)) * span) / day,
        c.cap,
      );
      f = decayed(f, span);
      t += span;
    }
    f = decayed(f, to - t);
    t = to;
  }
  for (const e of b.events
    .filter(
      (e) => e.at >= start && e.at <= end && (e.fatigue || e.cid === c.id),
    )
    .sort((a, z) => a.at - z.at)) {
    advance(e.at);
    f = clamp(f + (e.fatigue || 0));
    if (e.cid === c.id) p = clamp(p + e.delta, c.cap);
  }
  advance(end);
  return round(p);
}

// Only group clearly identical events. Keep a separate local impact for each affected case.
export function sameLoad(a:string,b:string) {
  const identify=(s:string)=>loads.findIndex(([re])=>re.test(s));
  return a.trim()===b.trim() || (identify(a)>=0 && identify(a)===identify(b) &&
    /演唱会|彩排|走台|通宵排练|集训|体力综艺/.test(a) && !/第二场|另一场|又一场/.test(b));
}
export function overlapsSleep(book:Book,at:number,minutes:number) {
  if(!minutes)return false;
  return book.events.some(e=>{
    if(!["休息","居家休息"].includes(e.label))return false;
    const prior=sleepMinutes(e.detail);
    return !!prior && Math.min(e.at,at)>Math.max(e.at-prior*60000,at-minutes*60000);
  });
}

export function normalizeSleepDuration(text: string) {
  return text
    .replace(/\s/g, "")
    .replace(/([一二两三四五六七八九十]|\d+)个?半小时/g, "$1小时30分钟")
    .replace(/半个小时|半小时/g, "30分钟")
    .replace(/两/g, "二")
    .replace(/([一二三四五六七八九]?)十([一二三四五六七八九]?)/g, (_, a, z) =>
      String(
        ("一二三四五六七八九".indexOf(a) + 1) * 10 +
          (z ? "一二三四五六七八九".indexOf(z) + 1 : 0),
      ),
    )
    .replace(/[一二三四五六七八九]/g, (n) =>
      String("零一二三四五六七八九".indexOf(n)),
    );
}
