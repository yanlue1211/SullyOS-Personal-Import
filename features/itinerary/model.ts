import { LUNAR_FESTIVAL_DATES } from "../../utils/lunarFestivals";

const reunions = new Set(Object.keys(LUNAR_FESTIVAL_DATES)
  .filter(d => LUNAR_FESTIVAL_DATES[d] === "除夕")
  .flatMap(d => Array.from({length: 7}, (_, i) =>
    new Date(Date.parse(d) + i * 86400000).toISOString().slice(0, 10))));
export const familyDay = (d: string) => reunions.has(d);

export const KEY = "personal_itinerary_v1";
export const CHANGE = "itinerary-changed";
export const team = [
  "马嘉祺",
  "丁程鑫",
  "宋亚轩",
  "刘耀文",
  "张真源",
  "严浩翔",
  "贺峻霖",
];
export type Role = { id: string; name: string };
export type Performance = "演唱会" | "观众舞台" | "仅出席" | "无";
export type Preparation = "学习" | "联排" | "舞台彩排";
export type Entry = {
  id: string;
  title: string;
  members: string[];
  start: string;
  end: string;
  place: string;
  kind: "工作" | "私人" | "模拟" | "播出" | "休假";
  state: "确定" | "暂定" | "取消";
  notice: string;
  noticeManual?: boolean;
  arrival?: string;
  back?: string;
  note?: string;
  timeUnknown?: boolean;
  performance?: Performance;
  preparation?: {sourceId:string; fingerprint:string; phase:Preparation; manual?:boolean};
  socialShoot?: "个人营业" | "节日营业";
  festivalDate?: string;
};
export const rates = {
  全团物料: [1, 3],
  小分队物料: [2, 4],
  个人物料: [0, 1],
  商务拍摄: [0, 2],
  短视频营业: [2, 4],
  舞台合练: [1, 2],
  录音棚工作: [0, 1],
  试装: [0, 1],
  公司会议: [0, 1],
  宣传补拍: [0, 1],
};
export const ordinaryRates = {微博营业:[2,4],私人策划:[0,1]};
export type Plan = {
  birthdays?: Record<string,string>;
  practice?: number;
  personalShoot?: [number,number];
  personalShootUnified?: boolean;
  enableInvites?: boolean;
  invites?: import("./invite").Thread[];
  names?: Record<string, string>;
  // Keys are independent role IDs; values are formal roster role IDs.
  follows?: Record<string, string>;
  rev: string;
  members: string[];
  entries: Entry[];
  limits: typeof rates;
  ordinaryLimits?: typeof ordinaryRates;
  months: string[];
};
export const empty = (): Plan => ({
  rev: "",
  members: [],
  entries: [],
  limits: structuredClone(rates),
  months: [],
  ordinaryLimits: structuredClone(ordinaryRates),
});
export const clock = (now = Date.now()) =>
  new Date(now + 28800000).toISOString().slice(0, 16);
export const day = (date: string, n = 0) =>
  new Date(Date.parse(date.slice(0, 10) + "T00:00Z") + 86400000 * n)
    .toISOString()
    .slice(0, 10);
/** Never invent a time before the arrangement was actually known. */
export function workNotice(start:string,now=clock(),earlier?:string){
  const latest=day(start,-3)+"T08:00";
  const wanted=earlier&&earlier<latest?earlier:latest;
  return wanted<now?now:wanted;
}
/** Explicit user action; do not silently rewrite ambiguous old automatic entries. */
export function correctWorkNotice(p:Plan,month:string,now=clock()){
  let count=0;
  const entries=p.entries.map(e=>{
    if(e.kind!=="模拟"||e.state==="取消"||e.noticeManual||e.preparation?.manual||!e.start.startsWith(month+"-")||e.start<=now||e.notice<=now)return e;
    const source=e.preparation&&p.entries.find(x=>x.id===e.preparation!.sourceId);
    const latest=workNotice(e.start,now);
    const notice=source&&source.notice>latest?source.notice:latest;
    if(notice>=e.notice)return e;
    count++;
    return {...e,notice};
  });
  return {count,plan:{...p,entries}};
}
export function valid(t: string) {
  const n = Date.parse(t + "Z");
  return (
    /^20\d\d-\d\d-\d\dT\d\d:\d\d$/.test(t) &&
    Number.isFinite(n) &&
    new Date(n).toISOString().slice(0, 16) === t
  );
}
export const travels = (e: Entry) =>
  e.kind !== "播出" &&
  !!e.place &&
  !/北京|待定|或|未知|不详|线上/.test(e.place);
export const span = (e: Entry) =>
  travels(e)
    ? [e.arrival || day(e.start), e.back || day(e.end)]
    : [e.start.slice(0, 10), e.end.slice(0, 10)];
export function check(e: Entry) {
  if (
    !e.id ||
    !e.title.trim() ||
    !e.members.length ||
    new Set(e.members).size !== e.members.length ||
    !valid(e.start) ||
    !valid(e.end) ||
    e.start >= e.end ||
    !valid(e.notice) ||
    (e.noticeManual!==undefined&&typeof e.noticeManual!=="boolean") ||
    (e.performance!==undefined && !["演唱会","观众舞台","仅出席","无"].includes(e.performance)) ||
    (e.preparation!==undefined && (!e.preparation?.sourceId || typeof e.preparation.fingerprint!=="string" || (e.preparation.manual!==undefined&&typeof e.preparation.manual!=="boolean") || !["学习","联排","舞台彩排"].includes(e.preparation.phase))) ||
    (e.socialShoot!==undefined && !["个人营业","节日营业"].includes(e.socialShoot)) ||
    (e.festivalDate!==undefined && !valid(e.festivalDate+"T00:00")) ||
    (e.timeUnknown !== undefined && typeof e.timeUnknown !== "boolean") ||
    !["工作", "模拟", "私人", "播出", "休假"].includes(e.kind) ||
    !["确定", "暂定", "取消"].includes(e.state)
  )
    throw Error("请核对标题、参与成员、开始结束和通知时间");
  const [a, b] = span(e);
  if (
    !valid(a + "T00:00") ||
    !valid(b + "T00:00") ||
    a > e.start.slice(0, 10) ||
    b < e.end.slice(0, 10)
  )
    throw Error("请核对到达与返程日期");
  return e;
}
export function decode(raw?: string | null): Plan {
  if (raw == null) return empty();
  const p: Plan = JSON.parse(raw);
  if (
    typeof p.rev !== "string" ||
    !p.rev ||
    !Array.isArray(p.members) ||
    !Array.isArray(p.months) ||
    !p.limits ||
    !Array.isArray(p.entries)
  )
    throw Error("行程档案异常，已停止写入");
  // Add missing new fields without losing customized old frequency ranges.
  if (!p.ordinaryLimits) {
    p.ordinaryLimits = structuredClone(ordinaryRates);
    // Only untouched old default pairs, not deliberate user custom ranges.
    const oldDefaults: Record<string,number[]> = {全团物料:[2,5],小分队物料:[5,10],个人物料:[2,5],商务拍摄:[1,4],短视频营业:[3,8]};
    for (const [key,pair] of Object.entries(oldDefaults))
      if (JSON.stringify(p.limits[key as keyof typeof rates])===JSON.stringify(pair)) p.limits[key as keyof typeof rates]=[...rates[key as keyof typeof rates]];
  }
  if (Object.keys(p.ordinaryLimits).length!==Object.keys(ordinaryRates).length ||
    !Object.keys(ordinaryRates).every(key=>{
      const pair=p.ordinaryLimits![key as keyof typeof ordinaryRates];
      return Array.isArray(pair)&&pair.length===2&&pair.every(n=>Number.isInteger(n)&&n>=0&&n<=31)&&pair[0]<=pair[1];
    })) throw Error("营业频次异常");
  if (p.follows !== undefined && (
    !p.follows || typeof p.follows !== "object" || Array.isArray(p.follows) ||
    Object.entries(p.follows).some(([id, source]) => !id || typeof source !== "string" || !source || id === source || p.members.includes(id) || !p.members.includes(source))
  )) throw Error("行程跟随设置无效");
  if (
    !Object.keys(rates).every((key) => {
      const pair = p.limits[key as keyof typeof rates];
      return (
        Array.isArray(pair) &&
        pair.length === 2 &&
        pair.every((n) => Number.isInteger(n) && n >= 0 && n <= 31) &&
        pair[0] <= pair[1]
      );
    }) ||
    Object.keys(p.limits).length !== Object.keys(rates).length
  )
    throw Error("行程频次异常");
  if (
    p.practice !== undefined &&
    (!Number.isInteger(p.practice) || p.practice < 0 || p.practice > 31)
  )
    throw Error("练习次数无效");
  if (p.personalShoot!==undefined && (!Array.isArray(p.personalShoot)||p.personalShoot.length!==2||!p.personalShoot.every(n=>Number.isInteger(n)&&n>=0&&n<=31)||p.personalShoot[0]>p.personalShoot[1])) throw Error("个人营业录制频次异常");
  p.entries.forEach(check);
  if (
    p.invites !== undefined &&
    (!Array.isArray(p.invites) ||
      p.invites.some(
        (t) =>
          !t?.id ||
          !Array.isArray(t.messages) ||
          !t.messages.length ||
          !t.event ||
          t.event.id !== t.id ||
          t.event.kind !== "私人" ||
          !t.event.members.includes(t.to),
      ))
  )
    throw Error("邀约记录异常，停止保存");
  p.invites?.forEach((t) => check(t.event));
  return p;
}
export const active = (e: Entry) => e.state !== "取消" && e.kind !== "播出";
export const occurs = (e: Entry, d: string) =>
  e.start.slice(0, 10) <= d && e.end.slice(0, 10) >= d;
/** Old imports used full-day placeholders plus a note; do not treat these as exact bookings. */
export const unknownTime = (e: Entry) =>
  e.timeUnknown ?? (e.start.slice(11) === "00:00" && e.end.slice(11) === "23:59");
export const workKind = (e: Entry) => ["工作", "模拟", "播出"].includes(e.kind);
export const kindLabel = (e: Entry) => e.kind === "模拟" ? "工作安排" : e.kind;
export const followsSource = (p: Plan, id: string) => {
  const source = p.follows?.[id];
  return source && !p.members.includes(id) && p.members.includes(source) ? source : undefined;
};
export const seesEntry = (p: Plan, e: Entry, id: string) =>
  e.members.includes(id) || (workKind(e) && !!followsSource(p, id) && e.members.includes(followsSource(p, id)!));
/** Project only job membership into the cloud snapshot; do not copy private entries or roster. */
export function projectWork(p: Plan, e: Entry, ids: string[]): Entry {
  if (!workKind(e)) return e;
  const followers = ids.filter(id => !e.members.includes(id) && seesEntry(p, e, id));
  if (!followers.length) return e;
  const sourceIds = new Set(followers.map(id=>followsSource(p,id)));
  // A follow projection for a single role replaces its own occupational identity,
  // rather than displaying two instances of the same person.
  return {...e, members:[...e.members.filter(id=>!sourceIds.has(id)||ids.includes(id)),...followers]};
}
export function conflicts(e: Entry, all: Entry[], ids?: string[]) {
  if (!active(e) || unknownTime(e) || !valid(e.start) || !valid(e.end)) return [];
  return all.filter(x => x.id !== e.id && active(x) && !unknownTime(x) &&
    x.members.some(id => e.members.includes(id) && (!ids?.length || ids.includes(id))) &&
    x.start < e.end && x.end > e.start);
}
/** Distinct adjacent cities signal travel only, never erase fixed work. */
export const city = (place:string)=>place.match(/北京|上海|广州|深圳|重庆|成都|长沙|杭州|天津|南京|西安|武汉|青岛|厦门|苏州|福州|香港|澳门|南昌|郑州|合肥|海口|三亚|昆明|贵阳|大连|沈阳|哈尔滨|宁波|无锡|珠海|佛山|济南/)?.[0] || place.trim();
export function transfers(e: Entry, all: Entry[], ids?: string[]) {
  if (!active(e) || !e.place || /待定|未知|不详|或|线上/.test(e.place)) return [];
  return all.filter(x => x.id !== e.id && active(x) && x.place && city(x.place) !== city(e.place) &&
    !/待定|未知|不详|或|线上/.test(x.place) &&
    x.members.some(id => e.members.includes(id) && (!ids?.length || ids.includes(id))) &&
    !conflicts(e,[x],ids).length &&
    day(e.start,-1) <= day(x.end) && day(x.start) <= day(e.end,1));
}
/** Clear calendar rows contained in the selected month; preserve invite history and cross-month work. */
export function monthReset(p: Plan, month: string, includeCrossMonth=false) {
  if (!/^20\d\d-(0[1-9]|1[0-2])$/.test(month)) throw Error("月份无效");
  const inMonth = (e:Entry)=>e.start.startsWith(month+"-")&&e.end.startsWith(month+"-");
  const overlapsMonth=(e:Entry)=>e.start.slice(0,7)<=month&&e.end.slice(0,7)>=month;
  const removable = p.entries.filter(e=>inMonth(e)||(includeCrossMonth&&overlapsMonth(e)));
  const ids = new Set(removable.map(e=>e.id));
  const pending = (p.invites||[]).filter(t=>t.state==="待回复"&&(inMonth(t.event)||(includeCrossMonth&&overlapsMonth(t.event))));
  const pendingIds=new Set(pending.map(t=>t.id));
  const invites=p.invites?.map(t=>(ids.has(t.id)||pendingIds.has(t.id))&&(t.state==="已约好"||t.state==="待回复")?{...t,state:"已取消" as const}:t);
  const retainedCrossMonth=p.entries.filter(e=>!ids.has(e.id)&&overlapsMonth(e));
  return {removed:removable, retainedCrossMonth, pending, plan:{...p, entries:p.entries.filter(e=>!ids.has(e.id)), months:p.months.filter(m=>m!==month), ...(invites ? {invites}: {})}};
}
export const unique = (entries: Entry[]) => {
  const seen = new Set<string>();
  return entries.filter((e) => {
    const k = JSON.stringify([
      e.start,
      e.end,
      e.title.trim(),
      e.members.slice().sort(),
      e.state,
      e.kind,
    ]);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
};
export function calendarContext(
  p: Plan,
  id: string,
  shared = false,
  now = clock(),
) {
  const d = now.slice(0, 10);
  const visible = p.entries.filter(
    (e) =>
      seesEntry(p, e, id) &&
      e.notice <= now &&
      (!shared || !["私人", "休假"].includes(e.kind)),
  );
  if (!visible.length && !p.members.includes(id) && !followsSource(p,id)) return "";
  const trips = visible
    .filter(
      (e) =>
        active(e) &&
        e.state === "确定" &&
        travels(e) &&
        span(e)[0] <= d &&
        span(e)[1] >= d,
    )
    .sort((a, b) => a.start.localeCompare(b.start));
  const at = trips.filter((e) => occurs(e, d)),
    next = trips.find((e) => e.start > now),
    prior = trips.filter((e) => e.end < now).at(-1);
  const location = at.length
    ? [...new Set(at.map((e) => e.place))].join("／")
    : prior && next
      ? prior.place + "转往" + next.place
      : next
        ? "前往" + next.place
        : prior
          ? "从" + prior.place + "返京"
          : familyDay(d) ? "以实际返乡安排为准，未确认" : "北京";
  const lines = visible
    .filter((e) => e.end >= day(d, -1) && e.start < day(d, 8))
    .sort((a, b) => a.start.localeCompare(b.start));
  const describe = (e: Entry) => {
    const when =
      e.state === "取消"
        ? "已取消"
        : e.state === "暂定"
          ? "暂定"
          : e.end <= now
            ? "历史计划"
            : e.start > now
              ? "将来"
              : "当前时段";
    const basic = e.kind === "模拟" && !e.preparation && !e.socialShoot && e.start >= day(d, 4);
    return basic
      ? e.start.slice(0, 10) + " " + when + " 公司预留工作时间"
      : [
          when,
          unknownTime(e) ? e.start.slice(0,10) + "（时间待定）" : e.start,
          unknownTime(e) ? (day(e.end) !== day(e.start) ? day(e.end) : "") : (e.end.slice(0, 10) === e.start.slice(0, 10) ? e.end.slice(11) : e.end),
          kindLabel(e),
          e.title,
          e.place,
          e.members
            .map((x) => p.names?.[x])
            .filter(Boolean)
            .join("、"),
          e.note,
        ]
          .filter(Boolean)
          .join(" ");
  };
  const today = lines.filter((e) => occurs(e, d) || occurs(e, day(d, 1)));
  const priority=(e:Entry)=>e.kind==="模拟"&&!e.preparation&&!e.socialShoot&&e.start>=day(d,4)?1:0;
  const rest = lines.filter(e=>!today.includes(e)).sort((a,b)=>priority(a)-priority(b)||a.start.localeCompare(b.start)).slice(0,10).sort((a,b)=>a.start.localeCompare(b.start));
  return (
    "\n【本人已知日历 · 北京时间】" +
    (familyDay(d) || familyDay(day(d, 1))
      ? "除夕至初六各自优先返乡、陪家人和休息，明确行程照常，不默认队友同城或见面，未确认不当成已回家。"
      : "") +
    (shared ? "" : "常住北京，预计所在地 " + location + "。") +
    "以最新变更为准，已取消不执行，播出不等于到场，计划不证明实际经历。工作预留交通妆发时间；异地相邻工作可连夜直接转场，时间待定不等于全天占用，不能据交通预留取消确定工作。空闲时可自主安排训练、休息和私人活动。\n" +
    [...today, ...rest].map(describe).join("\n") +
    "\n"
  );
}
