// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { it, expect, vi } from "vitest";
import { OSPreviewProvider } from "../context/OSContext";
import { DB } from "./db";
import Anyu from "../apps/AnyuApp";
import { AnyuPopup } from "../features/anyu/Popup";
import { read } from "../features/anyu/store";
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
    .mockResolvedValueOnce('[{"name":"咽炎","kind":"短期","reason":"已明确"}]')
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
    await click("审核");
    await click("确认并保存");
    await click("收好记录");
    await click("记录诊疗");
    await click("保存并弹卡");
    await click("收好记录");
    await click("详细报告");
    expect(host.querySelector("[role=dialog]")?.textContent).toContain(
      "详细测试批注",
    );
    expect(stub).toHaveBeenCalledTimes(2);
    await click("收好记录");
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
