import { expect, it, vi } from "vitest";
import {
  day,
  check,
  clock,
  empty,
  conflicts,
  calendarContext,
  KEY,
  unique,
  type Entry,
} from "../features/itinerary/model";
import { simulate, parseMonth } from "../features/itinerary/plan";
import { readPlan, savePlan } from "../features/itinerary/store";
import { isPersonalTextAsset, exportActivityTextAsset } from "./activityBackup";
import { importMonth } from "../features/itinerary/import";
import { DB } from "./db";
import { safeFetchJson } from "./safeApi";
vi.mock("./safeApi", async (original) => ({
  ...(await original<any>()),
  safeFetchJson: vi.fn(),
}));
const members = ["a", "b", "c", "d", "e", "f", "g"];
const base: Entry = {
  id: "1",
  title: "跨年录制",
  start: "2026-12-27T11:00",
  end: "2026-12-27T18:00",
  state: "确定",
  kind: "工作",
  notice: "2026-12-20T15:00",
  members,
  place: "长沙",
};
it("北京时间跨年，取消与播出不占用，档期冲突不改写", () => {
  expect(clock(Date.parse("2026-12-31T16:00Z"))).toBe("2027-01-01T00:00");
  expect(day("2027-01-01", -1)).toBe("2026-12-31");
  const x = { ...base, id: "2" };
  expect(conflicts(base, [x])).toEqual([x]);
  expect(
    conflicts(base, [
      { ...x, state: "取消" },
      { ...x, kind: "播出" },
    ]),
  ).toEqual([]);
  expect(unique([x, base])).toHaveLength(1);
  expect(() => check({ ...x, start: "2026-02-30T10:00" })).toThrow();
});
it("仅给知情成员，私约不入共享上下文，出行后回京", () => {
  const p = {
    ...empty(),
    members,
    entries: [{ ...base, kind: "私人" as const, members: ["a"] }],
  };
  expect(calendarContext(p, "a", false, "2026-12-19T20:00")).not.toContain(
    "跨年录制",
  );
  expect(calendarContext(p, "a", false, "2026-12-26T20:00")).toContain(
    "前往长沙",
  );
  expect(calendarContext(p, "a", true, "2026-12-27T12:00")).not.toContain(
    "跨年录制",
  );
  expect(calendarContext(p, "b", false, "2026-12-27T12:00")).not.toContain(
    "长沙",
  );
  expect(calendarContext(p, "a", false, "2026-12-31T12:00")).toContain(
    "预计所在地 北京",
  );
});
it("整月排程不占交通和已有工作，不回填过去，不重复占人", () => {
  const p = { ...empty(), members, entries: [base] };
  const work = simulate(
    "2026-12",
    p,
    [{ date: "2026-12-15", members: ["a"], title: "新歌" }],
    "2026-12-06T13:00",
    () => 0.45,
  );
  expect(work.some((e) => e.title.includes("新歌"))).toBe(true);
  expect(work.some((e) => e.title === "全团物料")).toBe(true);
  for (const e of work) {
    expect(e.start > "2026-12-07" && e.start < "2027").toBe(true);
    expect(["26", "27", "28"]).not.toContain(e.start.slice(8, 10));
    expect(conflicts(e, work)).toEqual([]);
  }
});
it("并发保存保护、文字备份保留原文及版本", async () => {
  const p = { ...empty(), entries: [base], members };
  const next = await savePlan(p);
  await expect(savePlan(p)).rejects.toThrow();
  expect(await readPlan()).toEqual(next);
  expect(isPersonalTextAsset(KEY)).toBe(true);
  expect(
    JSON.parse(
      exportActivityTextAsset({ id: KEY, data: JSON.stringify(next) })!.data,
    ),
  ).toEqual(next);
});
it("月表一次请求，合并绑定歌曲世界书，停用条目不读，返回解析不直接写入", async () => {
  const books = [
    { id: "track", title: "歌曲", content: "歌曲 12月发布", constant: true },
    { id: "secret", title: "歌曲", content: "关闭资料", disable: true },
  ];
  await DB.saveCharacter({
    id: "a",
    name: "甲",
    systemPrompt: "团队主唱，偶尔参与编舞",
    mountedWorldbooks: books,
  } as any);
  const data = {
    entries: [{ ...base, members: [0] }],
    releases: [],
    warnings: [],
  };
  vi.mocked(safeFetchJson).mockResolvedValueOnce({
    choices: [{ message: { content: JSON.stringify(data) } }],
  });
  const before = await readPlan();
  const result = await importMonth(
    "2026-12",
    "跨年录制",
    ["a"],
    { baseUrl: "https://example.invalid", model: "m" } as any,
    "我",
    new AbortController().signal,
  );
  expect(result.entries[0].members).toEqual(["a"]);
  expect(safeFetchJson).toHaveBeenCalledTimes(1);
  const payload = String(vi.mocked(safeFetchJson).mock.calls[0][1]?.body);
  expect(payload).toContain("团队主唱，偶尔参与编舞");
  expect(payload).toContain("歌曲 12月发布");
  expect(payload).not.toContain("关闭资料");
  expect(await readPlan()).toEqual(before);
  expect(() => parseMonth(data, "2026-11", [])).toThrow();
});

it("云端按触发时刻判定，群快照剔除私人邀约、无关成员和远期工作", async () => {
  const { forCloud } = await import("../features/itinerary/store");
  const plan = {
    ...empty(),
    rev: "v",
    members,
    entries: [
      base,
      { ...base, id: "p", kind: "私人", title: "保密约定" },
      { ...base, id: "z", members: ["b"], title: "别人的事" },
    ],
  };
  const stub = vi.spyOn(DB, "getAsset").mockResolvedValue(JSON.stringify(plan));
  const now = vi
    .spyOn(Date, "now")
    .mockReturnValue(Date.parse("2026-12-26T02:00Z"));
  try {
    const p = await forCloud(["a"], true);
    expect(p?.entries.map((e) => e.id)).toEqual(["1"]);
    expect(JSON.stringify(p)).not.toContain("保密约定");
    expect(calendarContext(p!, "a", true, "2026-12-27T11:01")).toContain(
      "当前时段",
    );
    expect(calendarContext(p!, "a", true, "2026-12-28T11:01")).toContain(
      "历史计划",
    );
    expect((await forCloud(["a"], false))?.entries.map((e) => e.id)).toEqual([
      "1",
      "p",
    ]);
  } finally {
    stub.mockRestore();
    now.mockRestore();
  }
});
it("新歌宣传优先发行后，练习仅占剩余空档且可关", () => {
  const p = { ...empty(), members: ["a"], practice: 4 };
  const release = [{ date: "2027-01-12", members: ["a"], title: "冬天" }];
  const run = (practice: number) =>
    simulate(
      "2027-01",
      { ...p, practice },
      release,
      "2026-12-31T19:30",
      () => 0.67,
    );
  const rows = run(4);
  expect(rows.find((e) => e.title.includes("冬天"))!.start > "2027-01-12").toBe(
    true,
  );
  expect(rows.some((e) => e.title === "练舞")).toBe(true);
  expect(run(0).some((e) => e.title === "练舞")).toBe(false);
});

it("除夕至初六跨月留给各自返乡；明确工作仍可见", () => {
  const p = {...empty(), members, entries:[{...base,title:"明确直播",place:"北京",
    start:"2028-01-26T19:00",end:"2028-01-26T21:00"}]};
  for(const month of ["2028-01","2028-02"]){
    const work=simulate(month,p,[{date:"2028-01-26",members,title:"新歌"}],"2027-12-30T12:00",()=>0.6);
    expect(work.length).toBeGreaterThan(0);
    expect(work.every(e=>e.start<"2028-01-25"||e.start>="2028-02-01")).toBe(true);
  }
  for(const id of members){
    const text=calendarContext(p,id,false,"2028-01-26T12:00");
    expect(text).toContain("明确直播");
    expect(text).toContain("各自优先返乡");
  }
});
