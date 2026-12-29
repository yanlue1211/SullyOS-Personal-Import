import { it, expect } from "vitest";
import {
  blank,
  draft,
  entry,
  goalsFor,
  parse,
  status,
  context,
} from "../features/anyu/model";
import { adopt, parseExam, retractExam } from "../features/anyu/exam";
import { write, read, record, prompt } from "../features/anyu/store";
import { DB } from "./db";
const create = () =>
  parseExam(
    JSON.stringify({
      overview: "评估",
      findings: [
        {
          name: "腰伤",
          reason: "过去受伤",
          kind: "长期康复",
          goals: ["跳舞"],
          uncertain: false,
        },
        {
          name: "过敏",
          kind: "长期体质",
          reason: "易泛红",
          uncertain: false,
          days: 1,
          plan: "错误计划",
        },
      ],
    }),
    "甲",
  );
it.each([true, false])(
  "完整撤销新旧体检（旧格式 %s）与聊天卡片",
  async (legacy) => {
    const id = crypto.randomUUID();
    await DB.saveCharacter({ id, name: "甲" } as any);
    const exam = create(),
      { next, receipt } = adopt(blank(id), exam, "");
    expect(next.cases[1].plan).toBe("");
    expect(status(next, next.cases[1], Date.now() + 10 ** 10).done).toBe(false);
    if (legacy) for (const e of next.events) delete e.examId;
    const saved = await write(next, [receipt]);
    const card = saved.events.at(-1)!.cards![0];
    expect(await DB.getMessageById(card)).toBeTruthy();
    const result = retractExam(saved, exam.id);
    const after = await write(result.next, [], result.removed);
    expect(after.cases).toHaveLength(0);
    expect(after.events).toHaveLength(0);
    expect(after.exams).toHaveLength(0);
    expect(after.enabled).toBe(false);
    expect(await DB.getMessageById(card)).toBeFalsy();
  },
);
it("保留已有档案和后续独立记录", () => {
  const b = blank("x"),
    old = draft("腰伤");
  b.cases.push(old);
  const exam = create(),
    { next } = adopt(b, exam, "");
  const e = entry(next.cases[1].id, "护理", "独立");
  next.events.push(e);
  const result = retractExam(next, exam.id);
  expect(result.next.cases[0]).toEqual(old);
  expect(result.kept).toEqual(["过敏"]);
  expect(result.next.events).toEqual([e]);
});
it("多动作、复查许可、重掷撤销、私人批注隔离", async () => {
  const id = crypto.randomUUID();
  await DB.saveCharacter({ id, name: "甲" } as any);
  const { next } = adopt(blank(id), create(), "");
  await write(next);
  const source = await DB.saveMessage({
    charId: id,
    role: "assistant",
    type: "text",
    content: "检查结束",
  });
  const { actions, text } = parse(
    '结束<安愈>{"主体":"角色本人","状态":"已完成","病项":"腰伤","事件":"复查","详情":"已复查","获准动作":["跳舞","不存在"],"陪同人":"你"}</安愈><安愈>{"主体":"角色本人","状态":"已完成","分类":"热敷","病项":"腰伤","事件":"护理","详情":"热敷"}</安愈>',
  );
  expect(text).toBe("结束");
  await record(id, actions, source);
  await record(id, actions, source);
  const b = await read(id),
    e = b.events.find((x) => x.label === "复查")!;
  expect(b.events.filter((x) => x.source === source)).toHaveLength(2);
  expect(e.milestones).toHaveLength(1);
  expect(goalsFor(b, b.cases[0], "跳舞")).toBe("能力解锁");
  e.report = "复查报告甲";
  e.notes = [{ text: "保密甲", visibility: "私人" }];
  await write(b, [e]);
  expect(await prompt(id, undefined, undefined, true, true)).toContain(
    "复查报告甲",
  );
  expect(await prompt(id, undefined, undefined, true, true)).not.toContain(
    "保密甲",
  );
  expect(await prompt(id, undefined, source, true, true)).not.toMatch(
    /复查报告甲|能力解锁/,
  );
  await DB.deleteMessage(source);
  const after = await read(id);
  expect(after.events.some((e) => e.source === source)).toBe(false);
  expect(context(after)).not.toContain("能力解锁");
});
it("报告只接纳复查许可的已有动作，不把许可写成已完成", async () => {
  const { attachReport } = await import("../features/anyu/report");
  const b = adopt(blank("x"), create(), "").next,
    c = b.cases[0];
  const e = entry(c.id, "复查", "完成");
  const saved = attachReport(b, e, '医生许可<许可>["跳舞","未知目标"]</许可>');
  expect(saved.report).toEqual("医生许可");
  expect(saved.milestones).toEqual([{ label: "能力解锁", goal: "跳舞" }]);
  expect(
    attachReport(b, { ...e, label: "护理" }, '护理<许可>["跳舞"]</许可>')
      .milestones,
  ).toEqual([]);
});
it("预约不会解锁或增加治疗进度，取消后不再提醒", async () => {
  const { fromAction } = await import("../features/anyu/model");
  const b = adopt(blank("x"), create(), "").next,
    c = b.cases[0];
  const data = {
    病项: c.name,
    事件: "预约",
    详情: "约定陪同",
    日期: "2027-02-01",
  };
  const first = fromAction(b, data, 3)!;
  b.events.push(first);
  expect(context(b)).toContain(data.日期);
  expect(first.delta).toBe(0);
  const cancel = fromAction(b, { ...data, 事件: "取消预约" }, 4)!;
  cancel.at = first.at + 1;
  b.events.push(cancel);
  expect(context(b)).not.toContain(data.日期);
});
