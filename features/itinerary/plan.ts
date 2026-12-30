import {
  active,
  familyDay,
  check,
  clock,
  day,
  span,
  valid,
  unique, ordinaryRates,
  type Entry,
  type Plan,
  type Role,
} from "./model";
import {planPreparations,planPersonalSocial,reconcilePreparations} from "./performances";
export type Release = { date: string; title: string; members: string[] };
export function parseMonth(
  data: any,
  month: string,
  members: Role[],
  now = clock(),
) {
  if (
    !Array.isArray(data?.entries) ||
    !Array.isArray(data?.releases) ||
    !Array.isArray(data?.warnings) ||
    data.entries.length > 200 ||
    data.releases.length > 50
  )
    throw Error("解析不完整，未改动日历");
  const ids = (row: any) => {
    if (!Array.isArray(row.members) || !row.members.length)
      throw Error("缺少成员，请核对原文");
    return row.members.map((i: unknown) => {
      if (typeof i !== "number" || !Number.isInteger(i) || !members[i])
        throw Error("无法匹配成员，请核对原文");
      return members[i].id;
    }) as string[];
  };
  const title = (row: any) => {
    if (
      typeof row.title !== "string" ||
      !row.title.trim() ||
      row.title.length > 100
    )
      throw Error("行程名称异常");
    return row.title.trim();
  };
  const entries: Entry[] = data.entries.map((row: any) => {
    if (
      typeof row.start !== "string" ||
      row.start.slice(0, 7) !== month ||
      typeof row.end !== "string" ||
      typeof row.place !== "string" ||
      !["工作", "播出", "私人", "休假"].includes(row.kind)
    )
      throw Error("行程日期或类型错误，请核对月份");
    return check({
      id: crypto.randomUUID(),
      title: title(row),
      members: ids(row),
      start: row.start,
      end: row.end,
      kind: row.kind,
      state: row.state,
      notice: now,
      place: row.place.trim(),
      note: String(row.note || "").slice(0, 200),
      ...(typeof row.timeUnknown==="boolean" ? {timeUnknown:row.timeUnknown} : {}),
      ...(["演唱会","观众舞台","仅出席","无"].includes(row.performance)?{performance:row.performance}:{}),
    });
  });
  const releases: Release[] = data.releases.map((row: any) => {
    if (typeof row.date !== "string" || !valid(row.date + "T00:00"))
      throw Error("歌曲发行日期无效");
    return { date: row.date, title: title(row), members: ids(row) };
  });
  return {
    entries: unique(entries),
    releases,
    warnings: data.warnings.map(String) as string[],
  };
}
export function scheduleMonth(
  month: string,
  p: Plan,
  releases: Release[],
  now = clock(),
  rand = Math.random,
  essentialsOnly=false,
) {
  p=reconcilePreparations(p,now);
  const prep=planPreparations(p,month,now,rand);
  const result: Entry[] = prep.entries.slice(),
    days: string[] = [];
  for (let i = 0; i < 31; i++) {
    const d = day(month + "-01", i);
    if (d.startsWith(month) && !familyDay(d) && d > now.slice(0, 10)) days.push(d);
  }
  const shuffled = <T>(list: T[]) => {
    const out = list.slice();
    for (let i = out.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
  };
  const busy = new Map<string, Set<string>>();
  const occupy = (e: Entry) => {
    if (!active(e)) return;
    const [a, b] = span(e);
    for (const d of days)
      if (a <= d && b >= d) {
        const ids = busy.get(d) || new Set<string>();
        e.members.forEach((x) => ids.add(x));
        busy.set(d, ids);
      }
  };
  [...p.entries,...result].forEach(occupy);
  // Keep genuine free days, not just free hours: fixed imports are never dropped.
  // For remaining non-holiday dates, reserve about one third for each member;
  // also reserve up to four existing completely free days for the whole roster.
  const occupiedDays = (id:string)=>days.filter(d=>busy.get(d)?.has(id)).length;
  const maxOrdinary = Math.floor(days.length*2/3);
  const groupRest = new Set(shuffled(days.filter(d=>!busy.get(d)?.size)).slice(0,Math.min(4,Math.floor(days.length/7))));

  const place = (
    title: string,
    pool: string[],
    count: number,
    min: number,
    max: number,
    dates = days,
    short = false,
    campaign = false,
  ) => {
    for (const d of dates === days ? shuffled(days) : dates) {
      if (groupRest.has(d) && !campaign) continue;
      const free = pool.filter(
        (id) =>
          !busy.get(d)?.has(id) &&
          (campaign || occupiedDays(id)<maxOrdinary) &&
          ![-1, 1].some((dir) =>
            [1, 2, 3, 4, 5].every((n) => busy.get(day(d, n * dir))?.has(id)),
          ),
      );
      if (!count || free.length < count) continue;
      const starts = title.includes("微博营业（随拍）") ? "18:00" : undefined;
      const start = starts || (short ? "16:00" : rand() < 0.5 ? "10:00" : "14:00");
      const lead = rand(),
        n =
          lead < 0.1
            ? 0
            : lead < 0.3
              ? 1
              : min + Math.floor(rand() * (max - min + 1));
      const notice = day(d, -n) + "T08:00";
      const e = check({
        id: crypto.randomUUID(),
        title,
        members: shuffled(free).slice(0, count),
        start: d + "T" + start,
        end:
          d + "T" + (starts ? "18:15" : short ? "17:00" : start === "10:00" ? "12:00" : "17:00"),
        kind: "模拟",
        state: "确定",
        place: "北京",
        notice: notice < now ? now : notice,
      });
      occupy(e);
      result.push(e);
      return;
    }
  };
  const between = ([a, b]: number[]) => a + Math.floor(rand() * (b - a + 1));
  const monthDays = new Date(
    Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)), 0),
  ).getUTCDate();
  const amount = (range: number[]) =>
    Math.round((between(range) * days.length) / monthDays);
  for (const r of essentialsOnly?[]:releases) {
    if (!p.limits["短视频营业"][1] || rand() > 0.85) continue;
    const when = days.filter(
      (d) => d >= day(r.date, -7) && d <= day(r.date, 7),
    );
    place(
      "《" + r.title + "》短视频宣传拍摄",
      [...new Set(r.members)],
      new Set(r.members).size,
      0,
      1,
      [
        ...shuffled(when.filter((d) => d >= r.date)),
        ...shuffled(when.filter((d) => d < r.date)),
      ],
      true, true,
    );
    // Professional campaign shoots only with an explicit release / premiere.
    if (p.limits.个人物料[1] && r.members.length === 1) {
      for (let i=0;i<1+Math.floor(rand()*2);i++)
        place("《"+r.title+"》个人宣传物料（专业策划拍摄）", r.members, 1, 1, 3, [...shuffled(when.filter(d=>d>=r.date)),...shuffled(when.filter(d=>d<r.date))], false, true);
    }
  }
  const social=planPersonalSocial(month,{...p,entries:[...p.entries,...result]},now,rand,essentialsOnly,groupRest);
  result.push(...social.entries);social.entries.forEach(occupy);
  const warnings=[...prep.warnings,...social.warnings];
  if(essentialsOnly)return {entries:result.sort((a,b)=>a.start.localeCompare(b.start)),warnings};
  const limits={...p.limits,...(p.ordinaryLimits||ordinaryRates)};
  for (const k of Object.keys(limits) as (keyof typeof limits)[]) {
    const per = [
      "个人物料",
      "微博营业",
      "私人策划",
      "商务拍摄",
      "短视频营业",
      "录音棚工作",
      "试装",
    ].includes(k);
    const full = k === "全团物料" || k === "舞台合练" || k === "公司会议";
    for (const pool of per ? p.members.map((id) => [id]) : [p.members]) {
      let count = amount(limits[k]);
      if(k==="短视频营业"||k==="微博营业"){
        const used=[...p.entries,...result].filter(e=>e.state!=="取消"&&e.start.startsWith(month)&&e.members.some(id=>pool.includes(id))&&
          (k==="短视频营业"?e.socialShoot==="个人营业"||/抖音营业|短视频营业/.test(e.title):e.socialShoot==="节日营业"||/微博营业/.test(e.title))).length;
        count=Math.max(0,count-used);
      }
      for (let i = 0; i < count; i++) {
        const size = per
          ? 1
          : full
            ? pool.length
            : between([2, Math.min(pool.length, 5)]);
        if (!per && pool.length < 2) continue;
        const [a, b] =
          k === "商务拍摄"
            ? [5, 10]
            : full
              ? [3, 7]
              : k === "短视频营业"
                ? [0, 1]
                : [1, 3];
        const title = k === "短视频营业" ? "抖音营业（妆造拍摄）" : k === "微博营业"
          ? (rand() < 0.8 ? "微博营业（随拍）" : "微博营业（妆造拍摄）")
          : k === "私人策划" ? "自主企划 · 选题与录制" : k === "个人物料" ? "个人物料（专业策划拍摄）" : k;
        place(title, pool, size, a, b, days, k === "短视频营业" || k === "微博营业");
      }
    }
  }
  // Optional short individual sessions use only time left after shared work.
  for (const id of p.members) {
    const n = amount([0, p.practice ?? 4]);
    for (let i = 0; i < n; i++)
      place(
        ["写歌", "练歌", "练舞"][Math.floor(rand() * 3)],
        [id],
        1,
        0,
        1,
        days,
        true,
      );
  }
  return {entries:result.sort((a,b)=>a.start.localeCompare(b.start)),warnings};
}
export function simulate(month:string,p:Plan,releases:Release[],now=clock(),rand=Math.random){return scheduleMonth(month,p,releases,now,rand).entries;}
