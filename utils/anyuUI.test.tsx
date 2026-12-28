// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { it, expect, vi } from "vitest";
import { OSPreviewProvider } from "../context/OSContext";
import { DB } from "./db";
import Anyu from "../apps/AnyuApp";
import { AnyuPopup } from "../features/anyu/Popup";
import { read, record } from "../features/anyu/store";
import * as report from "../features/anyu/report";
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
it("建档审核、弹窗、护理及报告、切换角色隔离", async () => {
  const chars = [
    { id: "ayUI1", name: "伙伴甲" },
    { id: "ayUI2", name: "伙伴乙" },
  ];
  for (const c of chars) await DB.saveCharacter(c as any);
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  const tick = async () =>
    act(async () => {
      await new Promise((r) => setTimeout(r, 50));
    });
  const click = async (text: string) => {
    const b = Array.from(host.querySelectorAll("button")).find((x) =>
      x.textContent?.includes(text),
    );
    expect(b, text).toBeDefined();
    await act(async () => b!.click());
    await tick();
  };
  const stub = vi
    .spyOn(report, "generate")
    .mockResolvedValueOnce(
      '{"profile":{"职业":"演员","身高":"180cm"},"overview":"近来作息平稳","doctor":"复查观察","reflection":"今天早点睡","findings":[{"name":"咽炎","kind":"短期","reason":"已明确","uncertain":false,"pain":3,"days":4,"ability":82,"plan":"复查","interval":5},{"name":"鼻炎","uncertain":true}]}',
    )
    .mockResolvedValueOnce("详细测试批注");
  vi.spyOn(window, "confirm").mockReturnValue(true);
  try {
    await act(async () =>
      root.render(
        <OSPreviewProvider
          value={
            {
              characters: chars,
              activeCharacterId: chars[0].id,
              apiConfig: {},
              userProfile: { name: "User" },
              groups: [],
              realtimeConfig: {},
              closeApp: () => {},
              addToast: () => {},
            } as any
          }
        >
          <Anyu />
          <AnyuPopup />
        </OSPreviewProvider>,
      ),
    );
    await tick();
    await click("全面体检");
    expect((await read(chars[0].id)).cases).toHaveLength(0);
    expect(host.textContent).toContain("180cm");
    expect((await read(chars[0].id)).pendingExam?.findings).toHaveLength(2);
    await click("稍后审核");
    await click("继续审核体检");
    await click("确认并保存");
    await click("收好记录");
    const result = await read(chars[0].id);
    expect(result.cases).toHaveLength(1);
    expect(result.cases[0]).toMatchObject({
      days: 4,
      ability: 82,
      pain: 3,
      plan: "复查",
      interval: 5,
    });
    expect(result.exams?.[0].overview).toBe("近来作息平稳");
    expect(stub).toHaveBeenCalledTimes(1);
    await click("记录诊疗");
    await click("保存并弹卡");
    await click("收好记录");
    await click("详细报告");
    expect(host.querySelector("[role=dialog]")?.textContent).toContain(
      "详细测试批注",
    );
    expect(stub).toHaveBeenCalledTimes(2);
    await click("收好记录");
    const source = await DB.saveMessage({
      charId: chars[0].id,
      role: "assistant",
      type: "text",
      content: "医生检查完了",
    });
    await act(async () => {
      await record(
        chars[0].id,
        { 病项: "咽炎", 事件: "就诊", 详情: "门诊检查" },
        source,
      );
    });
    await tick();
    expect(host.querySelector("[role=dialog]")?.textContent).toContain(
      "就诊已记录",
    );
    expect(stub).toHaveBeenCalledTimes(2);
    stub.mockResolvedValueOnce("诊室结果");
    await click("生成完整报告");
    expect(stub).toHaveBeenCalledTimes(3);
    expect(host.querySelector("[role=dialog]")?.textContent).toContain(
      "诊室结果",
    );
    await click("收好记录");
    await click("档案");
    await click("全面体检 ·");
    await click("删除体检并查看撤销范围");
    const kept = await read(chars[0].id);
    expect(kept.exams).toHaveLength(0);
    expect(kept.cases).toHaveLength(1);
    expect(kept.events.find((e) => e.source === source)?.report).toBe(
      "诊室结果",
    );
    const select = host.querySelector("header select") as HTMLSelectElement;
    await act(async () => {
      select.value = chars[1].id;
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await tick();
    expect(host.textContent).not.toContain("咽炎");
  } finally {
    await act(async () => root.unmount());
    host.remove();
    vi.restoreAllMocks();
  }
});
