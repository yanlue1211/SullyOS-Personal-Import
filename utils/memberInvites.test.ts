import { DB } from "./db";
import { it, expect, vi } from "vitest";
import { empty, calendarContext, type Plan } from "../features/itinerary/model";
import { readPlan, savePlan, forCloud } from "../features/itinerary/store";
import {
  transition,
  status,
  inviteGuide,
  takeInvitation,
  commitInvitation,
  prepareInvitation,
  visibleThreads,
} from "../features/itinerary/invite";
const now = "2026-12-30T10:00";
const plan: Plan = {
  ...empty(),
  members: ["a", "b", "c"],
  names: { a: "甲", b: "乙", c: "丙" },
  enableInvites: true,
};
const request = {
  op: "约" as const,
  to: 1,
  title: "咖啡",
  start: "2026-12-30T16:00",
  end: "2026-12-30T17:00",
  text: "下午喝咖啡吗",
};
const p = transition(plan, "a", request, now)!;
const t = p.invites![0],
  yes = { id: t.id, op: "答应" as const, text: "好啊" };
it("只有已选成员能约，不能冒充对方，同人每天最多发起一次", () => {
  expect(
    transition({ ...plan, enableInvites: false }, "a", request, now),
  ).toBeUndefined();
  expect(transition(p, "c", yes, now)).toBeUndefined();
  expect(transition(p, "a", yes, now)).toBeUndefined();
  expect(transition(p, "a", { ...request, to: 2 }, now)).toBeUndefined();
  expect(transition(plan, "a", { ...request, to: 99 }, now)).toBeUndefined();
  expect(
    transition(plan, "a", { ...request, start: "2026-12-30T09:30" }, now),
  ).toBeUndefined();
  expect(status(t, p, request.start)).toBe("已过期");
  expect(transition(p, "b", yes, request.start)).toBeUndefined();
});
it("约定双方可见，确认前不占日历，确认后不进群，不自动完成", () => {
  expect(p.entries).toHaveLength(0);
  expect(visibleThreads(p, "c")).toEqual([]);
  expect(inviteGuide(p, "c", false, now)).not.toContain("咖啡");
  expect(inviteGuide(p, "b", true, now)).toContain("下午喝咖啡吗");
  const q = transition(p, "b", yes, now)!;
  expect(q.entries).toHaveLength(1);
  expect(transition(q, "b", yes, now)).toBeUndefined();
  expect(visibleThreads(q, "a")[0].messages).toEqual(
    visibleThreads(q, "b")[0].messages,
  );
  expect(calendarContext(q, "a", false, now)).toContain("咖啡");
  expect(calendarContext(q, "a", true, now)).not.toContain("咖啡");
  expect(status(q.invites![0], q, request.end)).toBe("时间已过");
  expect(
    transition(q, "a", { ...yes, op: "取消" }, now)?.entries[0].state,
  ).toBe("取消");
  expect(
    transition(
      { ...q, entries: q.entries.map((e) => ({ ...e, title: "临时调整" })) },
      "b",
      { ...yes, op: "取消" },
      now,
    ),
  ).toBeUndefined();
});
it("改约转回对方，拒绝和临时工作冲突不产生约会", () => {
  const alt = transition(
    p,
    "b",
    { ...request, id: t.id, op: "改约", start: "2026-12-30T16:30" },
    now,
  )!;
  expect(transition(alt, "b", yes, now)).toBeUndefined();
  expect(transition(alt, "a", yes, now)?.entries[0].start).toContain("16:30");
  expect(transition(p, "b", { ...yes, op: "拒绝" }, now)?.entries).toEqual([]);
  expect(
    transition(
      {
        ...p,
        entries: [{ ...t.event, id: "job", kind: "工作", members: ["b"] }],
      },
      "b",
      yes,
      now,
    ),
  ).toBeUndefined();
});
it("标签不泄露，截断、重复、思考内容不执行", () => {
  const action = "<队友私信>" + JSON.stringify(request) + "</队友私信>";
  expect(takeInvitation("在呢\n" + action)).toEqual({
    text: "在呢",
    value: request,
  });
  expect(takeInvitation(action + action).value).toBeUndefined();
  expect(takeInvitation("<think>" + action + "</think>").value).toBeUndefined();
  expect(takeInvitation("好的<队友私信>{").text).toBe("好的");
});
it("真实存储：重放、并发变更和无关云端均不能重复或泄露", async () => {
  const spy = vi.spyOn(Date, "now").mockReturnValue(Date.parse(now + "+08:00"));
  try {
    await savePlan({ ...plan, rev: (await readPlan()).rev });
    await DB.saveCharacter({ id: "a", name: "甲" } as any);
    await DB.saveCharacter({
      id: "b",
      name: "乙",
      phoneState: { contacts: [{ linkedCharId: "a", status: "blocked" }] },
    } as any);
    const turn = await prepareInvitation("a");
    expect(await commitInvitation(turn, request)).toBe(false);
    await DB.saveCharacter({
      id: "b",
      name: "乙",
      phoneState: { contacts: [] },
    } as any);
    expect(await commitInvitation(turn, request)).toBe(true);
    expect(await commitInvitation(turn, request)).toBe(false);
    const proposed = await readPlan(),
      answer = await prepareInvitation("b", true);
    expect(JSON.stringify(await forCloud(["a", "b"], true))).not.toContain(
      "咖啡",
    );
    await savePlan({ ...proposed, months: ["2026-12"] });
    expect(
      await commitInvitation(answer, { ...yes, id: proposed.invites![0].id }),
    ).toBe(false);
    expect(
      await commitInvitation(await prepareInvitation("b"), {
        ...yes,
        id: proposed.invites![0].id,
      }),
    ).toBe(true);
    expect(JSON.stringify(await forCloud(["a", "b"], true))).not.toContain(
      "咖啡",
    );
    expect(JSON.stringify(await forCloud(["a"], false))).not.toContain(
      "下午喝咖啡吗",
    );
    expect((await readPlan()).entries).toHaveLength(1);
  } finally {
    spy.mockRestore();
  }
});
