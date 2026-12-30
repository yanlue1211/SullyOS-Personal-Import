import {
  active,
  familyDay,
  check,
  clock,
  day,
  span,
  valid,
  unique,
  type Entry,
  type Plan,
  type Role,
} from "./model";
type Release = { date: string; title: string; members: string[] };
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
export function simulate(
  month: string,
  p: Plan,
  releases: Release[],
  now = clock(),
  rand = Math.random,
) {
  const result: Entry[] = [],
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
  p.entries.forEach(occupy);
  const place = (
    title: string,
    pool: string[],
    count: number,
    min: number,
    max: number,
    dates = days,
    short = false,
  ) => {
    for (const d of dates === days ? shuffled(days) : dates) {
      const free = pool.filter(
        (id) =>
          !busy.get(d)?.has(id) &&
          ![-1, 1].some((dir) =>
            [1, 2, 3, 4, 5].every((n) => busy.get(day(d, n * dir))?.has(id)),
          ),
      );
      if (!count || free.length < count) continue;
      const start = short ? "16:00" : rand() < 0.5 ? "10:00" : "14:00";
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
          d + "T" + (short ? "17:00" : start === "10:00" ? "12:00" : "17:00"),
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
  for (const r of releases) {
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
      true,
    );
  }
  for (const k of Object.keys(p.limits) as (keyof Plan["limits"])[]) {
    const per = [
      "个人物料",
      "商务拍摄",
      "短视频营业",
      "录音棚工作",
      "试装",
    ].includes(k);
    const full = k === "全团物料" || k === "舞台合练" || k === "公司会议";
    for (const pool of per ? p.members.map((id) => [id]) : [p.members]) {
      const count = amount(p.limits[k]);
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
        place(k, pool, size, a, b, days, k === "短视频营业");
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
  return result.sort((a, b) => a.start.localeCompare(b.start));
}
