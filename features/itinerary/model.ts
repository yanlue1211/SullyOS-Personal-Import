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
  arrival?: string;
  back?: string;
  note?: string;
};
export const rates = {
  全团物料: [2, 5],
  小分队物料: [5, 10],
  个人物料: [2, 5],
  商务拍摄: [1, 4],
  短视频营业: [3, 8],
  舞台合练: [1, 2],
  录音棚工作: [0, 1],
  试装: [0, 1],
  公司会议: [0, 1],
  宣传补拍: [0, 1],
};
export type Plan = {
  practice?: number;
  enableInvites?: boolean;
  invites?: import("./invite").Thread[];
  names?: Record<string, string>;
  rev: string;
  members: string[];
  entries: Entry[];
  limits: typeof rates;
  months: string[];
};
export const empty = (): Plan => ({
  rev: "",
  members: [],
  entries: [],
  limits: structuredClone(rates),
  months: [],
});
export const clock = (now = Date.now()) =>
  new Date(now + 28800000).toISOString().slice(0, 16);
export const day = (date: string, n = 0) =>
  new Date(Date.parse(date.slice(0, 10) + "T00:00Z") + 86400000 * n)
    .toISOString()
    .slice(0, 10);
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
    ? [e.arrival || day(e.start, -1), e.back || day(e.end, 1)]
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
export function conflicts(e: Entry, all: Entry[]) {
  if (!active(e) || !valid(e.start) || !valid(e.end)) return [];
  return all.filter(
    (x) =>
      x.id !== e.id &&
      active(x) &&
      x.members.some((id) => e.members.includes(id)) &&
      ((x.start < e.end && x.end > e.start) ||
        (!!x.place &&
          !!e.place &&
          x.place !== e.place &&
          span(e)[0] <= span(x)[1] &&
          span(x)[0] <= span(e)[1])),
  );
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
      e.members.includes(id) &&
      e.notice <= now &&
      (!shared || !["私人", "休假"].includes(e.kind)),
  );
  if (!visible.length && !p.members.includes(id)) return "";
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
    const basic = e.kind === "模拟" && e.start >= day(d, 2);
    return basic
      ? e.start.slice(0, 10) + " " + when + " 公司预留工作时间"
      : [
          when,
          e.start,
          e.end.slice(0, 10) === e.start.slice(0, 10) ? e.end.slice(11) : e.end,
          e.kind,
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
  const rest = lines.filter((e) => !today.includes(e)).slice(0, 10);
  return (
    "\n【本人已知日历 · 北京时间】" +
    (familyDay(d) || familyDay(day(d, 1))
      ? "除夕至初六各自优先返乡、陪家人和休息，明确行程照常，不默认队友同城或见面，未确认不当成已回家。"
      : "") +
    (shared ? "" : "常住北京，预计所在地 " + location + "。") +
    "以最新变更为准，已取消不执行，播出不等于到场，计划不证明实际经历。工作预留交通妆发时间，空闲时可自主安排训练、休息和私人活动。\n" +
    [...today, ...rest].map(describe).join("\n") +
    "\n"
  );
}
