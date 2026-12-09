import { beforeEach, it, expect, vi, afterEach } from "vitest";
import { DB, openDB } from "./db";
import * as S from "../features/yiyu/storage";
import {
  perform,
  pendingNotices,
  dismissNotice,
  readAction,
} from "../features/yiyu/activities";
import { context, consume } from "../features/yiyu/bridge";
import { complete, YIYU_STORE, defaultDesign } from "../features/yiyu/schema";
import {
  isVisibleChatMessage,
  isChatPreviewMessage,
} from "./chatMessageVisibility";
import { formatMessageForPrompt, formatMessageWithTime } from "./messageFormat";
import { loadCharacterContextRange } from "./chatContextRange";
import {
  validateBackup,
  exportBackup,
  restoreBackup,
} from "../features/yiyu/backup";
import { sanitizeForBubble, sanitizeForNotification } from "./sanitize";
beforeEach(async () => {
  const db = await openDB(),
    tx = db.transaction([YIYU_STORE, "characters", "messages"], "readwrite"),
    done = complete(tx);
  for (const n of [YIYU_STORE, "characters", "messages"])
    tx.objectStore(n).clear();
  for (const id of ["a", "b"])
    tx.objectStore("characters").put({
      id,
      name: "角色" + id,
      contextRangePolicyVersion: 1,
      contextRangeMode: "manual",
      contextLimit: 200,
    });
  await done;
  for (const id of ["a", "b"]) {
    await S.connect(id);
    const d = await S.saveDraft(id, defaultDesign);
    await S.publish(id, 1, d.at);
  }
  // Ignore completed setup history when asserting the subsequent activity delta.
  const reset = (await openDB()).transaction("messages", "readwrite"), resetDone = complete(reset);
  reset.objectStore("messages").clear();
  await resetDone;
});
afterEach(() => vi.restoreAllMocks());
const tag = (v: unknown) => "<一隅>" + JSON.stringify(v) + "</一隅>";
it("常驻空间提示只读已发布版本，草稿不影响缓存前缀，关闭时不读取版本", async () => {
  const before = await context("a");
  const original = (await S.getSpace("a")).version!;
  const draft = await S.saveDraft("a", {
    ...defaultDesign,
    name: "新空间",
    description: "尚未发布的新简介",
  });
  const reads = vi.spyOn(IDBObjectStore.prototype, "get");
  expect(await context("a")).toBe(before);
  expect(reads.mock.calls.some(([key]) => key === "draft:a")).toBe(false);
  expect(reads.mock.calls.some(([key]) => key === original.id)).toBe(true);
  reads.mockRestore();

  const published = await S.publish("a", (await S.getSpace("a")).space!.revision, draft.at);
  const after = await context("a");
  expect(after).toContain("新空间：尚未发布的新简介");
  expect(after).not.toBe(before);
  expect(await context("b")).not.toContain("尚未发布的新简介");
  await S.rollback("a", original.id, (await S.getSpace("a")).space!.revision);
  expect(await context("a")).toBe(before);

  await S.setEnabled("a", false);
  const closedReads = vi.spyOn(IDBObjectStore.prototype, "get");
  expect(await context("a")).toBe("");
  expect(closedReads.mock.calls.some(([key]) =>
    key === original.id || key === published.id || key === "draft:a"
  )).toBe(false);
  closedReads.mockRestore();
  await S.setEnabled("a", true);
  const reopened = await context("a");
  expect(reopened).toContain(defaultDesign.description);
  expect(reopened).not.toBe(before);
  expect(await context("missing")).toBe("");
});
it("Char留下批量内容完全静默、同事务进入原历史与记忆格式化，重复补收不重放", async () => {
  const action = {
    action: "leave",
    items: [
      { type: "text", text: "看见路边一朵花" },
      { type: "photo", text: "窗边的阳光" },
    ],
  };
  await perform("a", action, "turn1");
  await perform("a", action, "turn1");
  const rows = await DB.getMessagesByCharId("a");
  expect(rows).toHaveLength(1);
  expect(isVisibleChatMessage(rows[0])).toBe(false);
  expect(isChatPreviewMessage(rows[0])).toBe(false);
  expect(formatMessageForPrompt(rows[0], "角色a", "User")).toContain(
    "看见路边一朵花",
  );
  expect(
    formatMessageWithTime(rows[0], "角色a", "User", () => "12:00"),
  ).toContain("窗边的阳光");
  expect(
    (
      await loadCharacterContextRange((await DB.getCharacter("a"))!)
    ).messages.map((m) => m.id),
  ).toContain(rows[0].id);
  expect((await S.list("a")).items).toHaveLength(2);
  expect(await pendingNotices()).toEqual([]);
});
it("User留下、浏览、私藏与主题预加载不泄露知情；browse仅给未知内容元数据", async () => {
  const i = await S.leave("a", {
    type: "text",
    text: "未被发现的私人内容",
    title: "隐藏标题",
    requestId: "user1",
  });
  await S.list("a");
  await S.getItem("a", i.id);
  await S.favorite("a", i.id, true);
  expect(await DB.getMessagesByCharId("a")).toEqual([]);
  expect(await pendingNotices()).toEqual([]);
  const ctx = await context("a");
  expect(ctx).not.toContain("未被发现");
  expect(ctx).not.toContain("隐藏标题");
  const result = await perform("a", { action: "browse" }, "browse1");
  expect(JSON.stringify(result)).toContain(i.id);
  expect(JSON.stringify(result)).not.toContain("未被发现");
  expect(JSON.stringify(result)).not.toContain("隐藏标题");
  expect(
    (await DB.getMessagesByCharId("a")).map((m) => m.content).join(),
  ).not.toContain("未被发现");
});
it("明确读取多个User内容才合并弹卡；历史包含实际原文，重复和关闭提示不重复读取", async () => {
  const a = await S.leave("a", {
      type: "text",
      text: "第一张纸条",
      requestId: "u1",
    }),
    b = await S.leave("a", {
      type: "photo",
      text: "第二张照片",
      requestId: "u2",
    });
  const action = { action: "read", ids: [a.id, b.id] };
  await perform("a", action, "read1");
  await perform("a", action, "read1");
  const notices = await pendingNotices();
  expect(notices).toHaveLength(1);
  expect((await DB.getMessagesByCharId("a"))[0].content).toContain(
    "第二张照片",
  );
  expect((await S.getItem("a", a.id)).discoveredAt).toBeGreaterThan(0);
  await dismissNotice(notices[0].id);
  expect(await pendingNotices()).toEqual([]);
  expect(await DB.getMessagesByCharId("a")).toHaveLength(1);
  expect((await S.getItem("a", a.id)).text).toBe("第一张纸条");
});
it("跨角色读取拒绝且整笔回滚；不能通过固定或收藏绕过User知情", async () => {
  const i = await S.leave("b", {
    type: "text",
    text: "其他角色空间",
    requestId: "u1",
  });
  await expect(
    perform("a", { action: "read", ids: [i.id] }, "read1"),
  ).rejects.toThrow();
  const u = await S.leave("a", {
    type: "text",
    text: "尚未打开",
    requestId: "u1",
  });
  await expect(
    perform("a", { action: "pin", id: u.id }, "pin1"),
  ).rejects.toThrow("先实际打开");
  expect(await DB.getMessagesByCharId("a")).toEqual([]);
  expect(await pendingNotices()).toEqual([]);
});
it("固定、取消固定、归档、重新展示和Char收藏不改变User私人收藏", async () => {
  await S.setSpaceLimits("a", { displayLimit: 1, pinLimit: 1 });
  const r = (await perform(
      "a",
      { action: "leave", items: [{ type: "text", text: "A" }] },
      "l1",
    )) as any,
    a = r.items[0].id;
  await perform("a", { action: "pin", id: a }, "p1");
  const q = (await perform(
      "a",
      { action: "leave", items: [{ type: "text", text: "B" }] },
      "l2",
    )) as any,
    b = q.items[0].id;
  await expect(perform("a", { action: "pin", id: b }, "p2")).rejects.toThrow(
    "额度",
  );
  await perform("a", { action: "collect", id: a }, "c1");
  expect(await S.isFavorite("a", a)).toBe(false);
  await S.favorite("a", a, true);
  await perform("a", { action: "uncollect", id: a }, "c2");
  expect(await S.isFavorite("a", a)).toBe(true);
  await perform("a", { action: "archive", id: a }, "a1");
  expect((await S.getItem("a", a)).archived).toBe(true);
  expect((await S.getItem("a", a)).pinned).toBe(false);
  await perform("a", { action: "display", id: a }, "d1");
  expect((await S.list("a")).items).toHaveLength(1);
});
it("活动并发硬上限、关闭及未初始化门禁；本地行为零模型请求", async () => {
  await S.setSpaceLimits("a", { dailyActivityLimit: 1 });
  const f = vi.spyOn(globalThis, "fetch");
  const results = await Promise.allSettled([
    perform("a", { action: "browse" }, "b1"),
    perform("a", { action: "browse" }, "b2"),
  ]);
  expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  expect(f).not.toHaveBeenCalled();
  await S.setEnabled("a", false);
  expect(await context("a")).toBe("");
  await expect(perform("a", { action: "browse" }, "b3")).rejects.toThrow(
    "关闭",
  );
});
it("原生IDB写入失败时内容/额度/历史/提示全部回滚", async () => {
  const original = IDBObjectStore.prototype.add;
  vi.spyOn(IDBObjectStore.prototype, "add").mockImplementation(function (
    this: IDBObjectStore,
    ...args: any[]
  ) {
    if (this.name === "messages") throw Error("disk full");
    return original.apply(this, args as any);
  });
  await expect(
    perform(
      "a",
      { action: "leave", items: [{ type: "text", text: "不应保存" }] },
      "l1",
    ),
  ).rejects.toThrow("disk full");
  expect((await S.list("a")).items).toEqual([]);
  expect(
    (await exportBackup(await openDB())).filter((r) => r.kind === "activity"),
  ).toEqual([]);
  expect(await pendingNotices()).toEqual([]);
});
it("动作控制标签不进气泡/推送，正常回复保留；读取轮不编造感想", async () => {
  const spaceGeneration = (await S.getSpace("a")).space!.generation;
  const out = await consume(
    "正常聊天" +
      tag({
        spaceGeneration,
        action: "leave",
        items: [{ type: "text", text: "独立留下" }],
      }),
    "a",
    "c1",
  );
  expect(out.text).toBe("正常聊天");
  expect(sanitizeForBubble("正常聊天" + tag({ action: "browse" }))).toBe(
    "正常聊天",
  );
  expect(sanitizeForNotification(tag({ action: "browse" }))).toBe("");
  const read = await consume(
    "未读取就说的感想" + tag({ spaceGeneration, action: "browse" }),
    "a",
    "c2",
  );
  expect(read.text).toBe("");
  const failedRead = await consume(
    "未读取的反应" + tag({ spaceGeneration, action: "read", ids: ["foreign"] }),
    "a",
    "failed-read",
  );
  expect(failedRead.text).toBe("");
  const onFailure = vi.fn();
  await consume(
    tag({
      spaceGeneration,
      action: "leave",
      items: [{ type: "singing", text: "冒充清唱" }],
    }),
    "a",
    "c3",
    onFailure,
  );
  expect(onFailure).toHaveBeenCalled();
  expect(() => readAction({ action: "read", ids: [] })).toThrow();
});
it("活动、已发现状态、读取提示与原历史备份可往返，不重放动作", async () => {
  const i = await S.leave("a", {
    type: "text",
    text: "备份的留言",
    requestId: "u",
  });
  await perform("a", { action: "read", ids: [i.id] }, "r");
  const db = await openDB(),
    rows = await exportBackup(db);
  validateBackup(rows);
  await restoreBackup(db, rows);
  expect(await pendingNotices()).toHaveLength(1);
  expect((await S.getItem("a", i.id)).discoveredAt).toBeDefined();
  expect(await DB.getMessagesByCharId("a")).toHaveLength(1);
});

it("空间目录续行使用独立API，真实读取并可留下感想；最多两次额外调用且记录实际Token", async () => {
  const { continueActivity } = await import("../features/yiyu/runtime");
  localStorage.removeItem("os_api_config");
  const i = await S.leave("a", {
    type: "text",
    text: "读到后才能知道的内容",
    requestId: "u",
  });
  const responses = [
    tag({ action: "read", ids: [i.id] }),
    tag({ action: "leave", items: [{ type: "text", text: "读后随手留一句" }] }),
  ];
  const calls: string[] = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (url) => {
    calls.push(String(url));
    return new Response(
      JSON.stringify({
        choices: [
          { message: { content: responses.shift() }, finish_reason: "stop" },
        ],
        usage: {
          prompt_tokens: 123,
          completion_tokens: 12,
          total_tokens: 135,
          prompt_tokens_details: { cached_tokens: 100 },
        },
      }),
      { status: 200 },
    );
  });
  const initial = await perform("a", { action: "browse" }, "initial");
  await continueActivity({
    charId: "a",
    requestId: "chain",
    result: initial,
    api: {
      baseUrl: "https://main.invalid/v1",
      apiKey: "main",
      model: "main",
      yiyuApi: {
        baseUrl: "https://space.invalid/v1",
        apiKey: "space",
        model: "space",
      },
    },
    user: { name: "User" } as any,
  });
  expect(calls).toEqual([
    "https://space.invalid/v1/chat/completions",
    "https://space.invalid/v1/chat/completions",
  ]);
  expect(await pendingNotices()).toHaveLength(1);
  expect(
    (await S.list("a")).items.some((i) => i.text === "读后随手留一句"),
  ).toBe(true);
  expect(
    (await S.recentCalls("a")).every(
      (c) =>
        c.model === "space" &&
        c.usage?.total === 135 &&
        c.usage?.cached === 100,
    ),
  ).toBe(true);
});
it("空间续行失败不回退、不重试；关闭再开启会作废在飞动作", async () => {
  const { continueActivity } = await import("../features/yiyu/runtime");
  localStorage.removeItem("os_api_config");
  const calls: string[] = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (url) => {
    calls.push(String(url));
    return new Response(JSON.stringify({ error: "unavailable" }), {
      status: 503,
    });
  });
  const input = {
    charId: "a",
    requestId: "chain",
    result: { action: "browse" },
    api: {
      baseUrl: "https://main.invalid/v1",
      apiKey: "main",
      model: "main",
      yiyuApi: {
        baseUrl: "https://space.invalid/v1",
        apiKey: "space",
        model: "space",
      },
    },
    user: { name: "User" } as any,
  };
  await expect(continueActivity(input)).rejects.toThrow();
  expect(calls).toEqual(["https://space.invalid/v1/chat/completions"]);
  expect((await S.recentCalls("a"))[0].status).toBe("failed");
  const old = (await S.getSpace("a")).space!.generation;
  await S.setEnabled("a", false);
  await S.setEnabled("a", true);
  await expect(
    perform(
      "a",
      { action: "leave", items: [{ type: "text", text: "迟到内容" }] },
      "late",
      old,
    ),
  ).rejects.toThrow("授权已过期");
  expect((await S.list("a")).items).toHaveLength(0);
});
it("普通私聊后处理实际执行静默动作，不把标签/活动记录渲染为聊天或额外回复", async () => {
  const { applyAssistantPostProcessing } =
    await import("./applyAssistantPostProcessing");
  const generation = (await S.getSpace("a")).space!.generation;
  const setMessages = vi.fn();
  const raw = tag({
    spaceGeneration: generation,
    action: "leave",
    items: [{ type: "text", text: "聊天途中留下的便签" }],
  });
  await applyAssistantPostProcessing(raw, {
    char: (await DB.getCharacter("a"))!,
    userProfile: { name: "User" } as any,
    emojis: [],
    contextMsgs: [],
    fullMessages: [],
    initialData: {},
    historyMsgCount: 0,
    xhsCaches: {
      xsecTokenCache: new Map(),
      noteTitleCache: new Map(),
      commentUserIdCache: new Map(),
      commentAuthorNameCache: new Map(),
      commentParentIdCache: new Map(),
    },
    api: {
      baseUrl: "https://main.invalid/v1",
      headers: {},
      effectiveApi: {
        baseUrl: "https://main.invalid/v1",
        apiKey: "main",
        model: "main",
      },
    },
    hooks: { setMessages, addToast: vi.fn() },
  });
  const messages = await DB.getMessagesByCharId("a");
  expect(messages).toHaveLength(1);
  expect(messages[0].metadata?.source).toBe("yiyu");
  expect(isVisibleChatMessage(messages[0])).toBe(false);
  expect(setMessages).toHaveBeenCalled();
  expect(await S.recentCalls("a")).toHaveLength(0);
});

it("静默事件确实进入原有记忆提取HTTP请求，未发现的User正文不进入", async () => {
  const { extractMemoriesFromBuffer } =
    await import("./memoryPalace/extraction");
  const { isMessageSemanticallyRelevant } = await import("./messageFormat");
  const { ChatPrompts } = await import("./chatPrompts");
  await S.leave("a", {
    type: "text",
    text: "尚未读到的User独有内容",
    requestId: "u-secret",
  });
  await perform(
    "a",
    {
      action: "leave",
      items: [{ type: "text", text: "一隅里真的记下的生活经历" }],
    },
    "char-life",
  );
  const rows = await DB.getMessagesByCharId("a", true);
  expect(rows.every(isMessageSemanticallyRelevant)).toBe(true);
  const char = (await DB.getCharacter("a"))!;
  const history = ChatPrompts.buildMessageHistory(
    rows,
    200,
    char,
    { name: "User" } as any,
    [],
  );
  expect(JSON.stringify(history.apiMessages)).toContain(
    "一隅里真的记下的生活经历",
  );
  expect(JSON.stringify(history.apiMessages)).not.toContain(
    "尚未读到的User独有内容",
  );
  const calls: any[] = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (_u, options) => {
    calls.push(JSON.parse(String(options?.body)));
    return new Response(
      JSON.stringify({ choices: [{ message: { content: "[]" } }] }),
      { status: 200 },
    );
  });
  await extractMemoriesFromBuffer(
    rows,
    "a",
    "角色a",
    { baseUrl: "https://memory.invalid/v1", apiKey: "test", model: "test" },
    undefined,
    "User",
  );
  expect(JSON.stringify(calls)).toContain("一隅里真的记下的生活经历");
  expect(JSON.stringify(calls)).not.toContain("尚未读到的User独有内容");
  const before = (await context("a")).length;
  for (let n = 0; n < 40; n++)
    await S.leave("a", {
      type: "text",
      text: "不会常驻注入的长记录".repeat(100),
      requestId: "bulk" + n,
    });
  expect((await context("a")).length).toBe(before);
});
it("版本分页及存储计量按需读取；新设置会归档超额普通内容、保留固定内容", async () => {
  for (let n = 0; n < 33; n++) {
    const snap = await S.getSpace("a"),
      d = await S.saveDraft("a", { ...defaultDesign, name: "版本" + n });
    await S.publish("a", snap.space!.revision, d.at);
  }
  const p = await S.versionPage("a");
  expect(p.versions).toHaveLength(30);
  expect(JSON.stringify(p.versions)).not.toContain("yiyu.list");
  expect(p.versions.every((v) => !("js" in v.design))).toBe(true);
  expect((await S.versionPage("a", p.cursor)).versions).toHaveLength(4);
  const u = await S.storageUsage("a");
  expect(u.ownerBytes).toBeGreaterThan(0);
  expect(u.totalBytes).toBeGreaterThan(u.ownerBytes);
  expect((await S.storageUsage("b")).ownerBytes).toBeLessThan(u.ownerBytes);
});


it("空间分类占用只统计当前角色实际保存的内容记录，不把收藏或虚拟描述算成媒体文件", async () => {
  const photo = await S.leave("a", {
    type: "photo",
    title: "纸上的照片",
    text: "一张照片的文字描述",
    requestId: "usage-photo",
  });
  await S.favorite("a", photo.id, true);
  await perform("a", {
    action: "leave",
    items: [{ type: "text", text: "一段日常" }],
  }, "usage-text");
  await S.leave("b", {
    type: "photo",
    text: "别的角色的照片描述",
    requestId: "usage-other",
  });
  const a = await S.storageUsage("a");
  const b = await S.storageUsage("b");
  expect(a.ownerId).toBe("a");
  expect(b.ownerId).toBe("b");
  expect(a.ownerItemTypes.reduce((n, entry) => n + entry.count, 0)).toBe(2);
  expect(a.ownerItemTypes.find(entry => entry.type === "photo")).toEqual({
    type: "photo", count: 1,
    bytes: new TextEncoder().encode(JSON.stringify(await S.getItem("a", photo.id))).byteLength,
  });
  expect(a.ownerItemTypes.find(entry => entry.type === "text")?.count).toBe(1);
  expect(b.ownerItemTypes.find(entry => entry.type === "text")?.count).toBe(0);
  expect(a.totalBytes).toBe(b.totalBytes);
  expect(a.ownerBytes).toBeGreaterThan(a.ownerItemTypes.reduce((n, entry) => n + entry.bytes, 0));
});
