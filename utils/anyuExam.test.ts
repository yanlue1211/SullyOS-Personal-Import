import { expect, it } from "vitest";
import { adopt, parseExam, examTask } from "../features/anyu/exam";
import { blank, draft, entry, status } from "../features/anyu/model";
const profile = { 职业: "演员", 年龄: 22 };
const overview = "近日状态稳定";
const finding = {
  name: "旧伤",
  kind: "长期康复",
  pain: 4,
  base: 35,
  ability: 60,
  recur: true,
  goals: ["跳舞"],
  reason: "原文明确",
  uncertain: false,
  original: "腰部受限",
  plan: "复查",
  interval: 14,
};
it("一次生成多项，体检只产生一张总卡，不将全局风险变成病情", () => {
  const b = blank("a");
  const e = parseExam(
    JSON.stringify({
      overview,
      profile,
      doctor: "观察",
      reflection: "想法",
      findings: [
        finding,
        { ...finding, name: "短期不适", kind: "短期", days: 3 },
        { ...finding, name: "待确认", uncertain: true },
      ],
    }),
    "甲",
    "腰部受限",
  );
  const { next, receipt } = adopt(b, e, "腰部受限");
  expect(next.cases).toHaveLength(2);
  expect(next.cases[0]).toMatchObject({
    base: 35,
    ability: 60,
    pain: 4,
    recur: true,
    original: "",
    mode: "手动",
    interval: 14,
  });
  expect(next.cases[1].days).toBe(3);
  expect(receipt.detail).toContain("演员");
  expect(receipt.detail).toContain("想法");
  expect(receipt.detail).not.toContain("待确认");
  expect(b.cases).toHaveLength(0);
  expect(() => adopt(next, e, "")).toThrow();
});
it("已建档同名复核不改治疗进度", () => {
  const b = blank("b"),
    x = draft("旧伤", "长期康复");
  b.cases.push(x);
  b.events.push(entry(x.id, "康复", "", 30));
  const e = parseExam(
    JSON.stringify({ overview, profile, findings: [finding] }),
    "乙",
  );
  const { next } = adopt(b, e, "");
  expect(next.cases).toEqual(b.cases);
  expect(status(next, x).progress).toBe(30);
});
it("无疾病也能存整份报告，拒绝错误结构，受限资料不发出", () => {
  const b = blank("b");
  const e = parseExam(
    JSON.stringify({ overview, profile, findings: [] }),
    "乙",
  );
  const { next } = adopt(b, e, "");
  expect(next.cases).toHaveLength(0);
  expect(next.exams?.[0].profile.年龄).toBe("22");
  expect(() => parseExam("{}", "test")).toThrow();
  expect(examTask(b)).toContain("无疾病");
});
