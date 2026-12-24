import { beforeEach, it, expect, vi, afterEach } from "vitest";
import { DB, openDB } from "./db";
import * as S from "../features/yiyu/storage";
import {
  perform,
  pendingNotices,
  dismissNotice,
  readAction,
  commitMusicDecision,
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
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });
const tag = (v: unknown) => "<一隅>" + JSON.stringify(v) + "</一隅>";
it("长文字保留原文与简短标题；歌词仅允许少量新内容，不影响历史",async()=>{
  const body="今天的小事情".repeat(30);
  const result=readAction({action:"leave",items:[{type:"text",text:body},{type:"text",text:"短句"},{type:"text",text:body,title:"今日小事"},{type:"lyrics",text:"第一句\n第二句\n第三句\n第四句"}]});
  if(result.action!=="leave")throw Error("unexpected action");
  expect(result.items[0].text).toBe(body);
  expect(result.items[0].title).toBeTruthy();
  expect(result.items[1].title).toBe("");
  expect(result.items[2].title).toBe("今日小事");
  expect(()=>readAction({action:"leave",items:[{type:"lyrics",text:"一\n二\n三\n四\n五\n六\n七\n八\n九"}]})).toThrow();
  expect(()=>readAction({action:"leave",items:[{type:"lyrics",text:"词".repeat(17)}]})).toThrow();
  const eightLines = Array(8).fill("词".repeat(12)).join("\n");
  expect(readAction({action:"leave",items:[{type:"lyrics",text:eightLines}]})).toMatchObject({items:[{text:eightLines}]});
  expect(()=>readAction({action:"leave",items:[{type:"lyrics",text:eightLines+"词"}]})).toThrow();
  await perform("a",result,"typed-preview");
  expect((await S.list("a",{view:"all"})).items.some(i=>i.type==="lyrics"&&i.text==="第一句\n第二句\n第三句\n第四句")).toBe(true);
  expect(await context("a")).toContain("超过80字或4行");
  expect(await context("a")).toContain("想去才去，不打卡。");
  expect(await context("a")).not.toContain("主动顺手留下，不用等User提起");
});
it("新主题固定最多两件，第三件自动归档旧固定，收藏和原文保留",async()=>{
  const d=await S.saveDraft("a",{...defaultDesign,sceneCapacity:3});
  await S.publish("a",(await S.getSpace("a")).space!.revision,d.at);
  await perform("a",{action:"leave",items:[{type:"text",text:"第一张"},{type:"text",text:"第二张"},{type:"text",text:"第三张"}]},"seed-fixed");
  const items=(await S.list("a")).items;
  for(const [n,item] of items.entries()) await perform("a",{action:"pin",id:item.id},"fixed-"+n);
  const current=(await S.list("a")).items, history=(await S.list("a",{view:"history"})).items;
  expect(current.filter(i=>i.pinned)).toHaveLength(2);
  expect(history).toHaveLength(1);
  expect(history[0].wasPinned).toBe(true);
  expect(history[0].pinned).toBe(false);
  expect((await S.list("a",{view:"charFavorites"})).items).toHaveLength(3);
  expect((await S.list("a",{view:"favorites"})).items).toHaveLength(0);
  await S.favorite("a",history[0].id,true);
  expect((await S.list("a",{view:"favorites"})).items.map(i=>i.id)).toEqual([history[0].id]);
  expect((await S.list("a",{view:"all"})).items).toHaveLength(3);
  expect((await S.list("b",{view:"charFavorites"})).items).toHaveLength(0);
});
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


it("清理一隅专属图片与录音副本时保留描述、转写、收藏、已读和原历史", async () => {
  const M = await import("../features/yiyu/mediaRetention");
  const photo = await S.leave("a", {type:"photo", text:"窗边一束花", requestId:"retain-photo"});
  const voice = await S.leave("a", {type:"voice", text:"今天过得不错", requestId:"retain-voice"});
  const other = await S.leave("b", {type:"photo", text:"另一位的照片", requestId:"retain-other"});
  const picture = new Blob(["image"], {type:"image/png"});
  const recording = new Blob(["audio"], {type:"audio/mpeg"});
  await DB.saveAssetRaw(M.ownedMediaKey("a", photo.id), M.makeOwnedMedia(photo, picture, "description", photo.text));
  await DB.saveAssetRaw(M.ownedMediaKey("a", voice.id), M.makeOwnedMedia(voice, recording, "transcript", voice.text));
  await DB.saveAssetRaw(M.ownedMediaKey("b", other.id), M.makeOwnedMedia(other, picture, "description", other.text));
  await DB.saveAssetRaw("tts_1234567890abcdef", {blob: recording});
  await DB.putBlobAsset("img_yiyu_source", picture);
  await S.favorite("a", photo.id, true);
  await perform("a", {action:"read", ids:[photo.id,voice.id]}, "retain-read");
  const original = await S.getItem("a", photo.id);
  const history = await DB.getMessagesByCharId("a", true);
  const notices = await pendingNotices();
  const plan = await M.previewMediaCleanup("a", [photo.id,voice.id,other.id,photo.id]);
  expect(plan.candidates).toHaveLength(2);
  expect(await DB.getAssetRaw(M.ownedMediaKey("a",photo.id))).not.toBeNull();
  expect(await M.clearOwnedMedia(plan)).toEqual({deleted:2,bytes:picture.size+recording.size,skipped:0});
  expect(await DB.getAssetRaw(M.ownedMediaKey("a",photo.id))).toBeNull();
  expect(await DB.getAssetRaw(M.ownedMediaKey("a",voice.id))).toBeNull();
  expect(await S.getItem("a",photo.id)).toEqual(original);
  expect((await S.getItem("a",voice.id)).text).toBe(voice.text);
  expect(await S.isFavorite("a",photo.id)).toBe(true);
  expect(await DB.getMessagesByCharId("a",true)).toEqual(history);
  expect(await pendingNotices()).toEqual(notices);
  expect(await DB.getAssetRaw(M.ownedMediaKey("b",other.id))).not.toBeNull();
  expect(await DB.getAssetRaw("tts_1234567890abcdef")).not.toBeNull();
  expect(await DB.getBlobAsset("img_yiyu_source")).not.toBeNull();
  expect((await M.clearOwnedMedia(plan)).deleted).toBe(0);
});

it("媒体清理拒绝无转写或不匹配的记录，保留确认之后的新音频和其他角色", async () => {
  const M = await import("../features/yiyu/mediaRetention");
  const voice = await S.leave("a", {type:"voice",text:"已完成转写",requestId:"retain-stale"});
  const audio = new Blob(["voice"],{type:"audio/mpeg"});
  expect(()=>M.makeOwnedMedia(voice,audio,"speech",voice.text)).toThrow();
  expect(()=>M.makeOwnedMedia(voice,audio,"transcript","")).toThrow();
  const charVoice = {...voice,author:"char" as const};
  expect(M.makeOwnedMedia(charVoice,audio,"speech",charVoice.text).fallback).toBe("speech");
  const key = M.ownedMediaKey("a",voice.id);
  const data = M.makeOwnedMedia(voice,audio,"transcript",voice.text);
  await DB.saveAssetRaw(key,{...data,fallbackText:"不匹配的转写"});
  expect((await M.previewMediaCleanup("a",[voice.id])).candidates).toEqual([]);
  await DB.saveAssetRaw(key,data);
  const old = await M.previewMediaCleanup("a",[voice.id]);
  const next = M.makeOwnedMedia(voice,audio,"transcript",voice.text);
  await DB.saveAssetRaw(key,next);
  expect((await M.clearOwnedMedia(old)).deleted).toBe(0);
  expect((await DB.getAssetRaw(key)).version).toBe(next.version);
  const current = await M.previewMediaCleanup("a",[voice.id]);
  await S.setEnabled("a",false);
  await expect(M.clearOwnedMedia(current)).rejects.toThrow("空间已变化");
  expect(await DB.getAssetRaw(key)).not.toBeNull();
});

it("一隅媒体清理第二项写入失败时整批事务回滚", async () => {
  const M = await import("../features/yiyu/mediaRetention");
  const a = await S.leave("a",{type:"photo",text:"一张图",requestId:"retain-rollback1"});
  const b = await S.leave("a",{type:"photo",text:"另一张图",requestId:"retain-rollback2"});
  const blob = new Blob(["photo"],{type:"image/png"});
  const keyA = M.ownedMediaKey("a",a.id), keyB = M.ownedMediaKey("a",b.id);
  await DB.saveAssetRaw(keyA,M.makeOwnedMedia(a,blob,"description",a.text));
  await DB.saveAssetRaw(keyB,M.makeOwnedMedia(b,blob,"description",b.text));
  const plan = await M.previewMediaCleanup("a",[a.id,b.id]);
  const originalDelete = IDBObjectStore.prototype.delete;
  const spy = vi.spyOn(IDBObjectStore.prototype,"delete").mockImplementation(function(this: IDBObjectStore,key: IDBValidKey | IDBKeyRange) {
    if(this.name === "assets" && key === keyB) throw Error("模拟清理失败");
    return originalDelete.call(this,key);
  });
  try { await expect(M.clearOwnedMedia(plan)).rejects.toThrow("模拟清理失败"); }
  finally { spy.mockRestore(); }
  expect(await DB.getAssetRaw(keyA)).not.toBeNull();
  expect(await DB.getAssetRaw(keyB)).not.toBeNull();
});


it("一隅从User真实歌单选歌，命中音迹零分析调用，之后才选择是否分享", async () => {
  vi.stubGlobal("window", { dispatchEvent: vi.fn() });
  const M = await import("../features/yiyu/musicPreparation");
  const A = await import("../features/personal/songArchive/storage");
  const audio = await import("./audioApi");
  const key = "music-user-playlists";
  const previous = await DB.getAsset(key);
  const song = {id: 918230001, name:"窗边的歌", artists:"歌手A", album:"录音室版", albumPic:"", duration:180, fee:0};
  const other = {...song,id:918230002,album:"现场版"};
  try {
    await DB.saveAsset(key,JSON.stringify([{id:"user-test",title:"User歌单",songs:[song,other]}]));
    await A.saveSongSoundRecord(song.id,JSON.stringify({songName:song.name,artists:song.artists,description:"轻柔的吉他伴奏，慢速人声",isTrial:false}));
    const generation = (await S.getSpace("a")).space!.generation;
    const analyze = vi.spyOn(audio,"describeAudioWithAudioApi");
    const calls = await S.recentCalls("a");
    const page = await M.listMusicChoices("a",generation,"窗边的歌");
    expect(page.songs.map(s=>s.id)).toEqual([song.id,other.id]);
    expect(page.songs.every(s=>s.origin==="user")).toBe(true);
    expect(page.songs.every(s=>!("remoteAudioUrl" in s))).toBe(true);
    const prepared = await M.prepareMusic("a",generation,song.id,false);
    expect(prepared.facts.description).toContain("吉他伴奏");
    expect(analyze).not.toHaveBeenCalled();
    expect(await S.recentCalls("a")).toEqual(calls);
    expect(M.readMusicDecision(prepared,{songId:song.id,share:false})).toEqual({songId:song.id,share:false,note:""});
    expect(M.readMusicDecision(prepared,{songId:song.id,share:true,note:"今天想听这个"}).note).toBe("今天想听这个");
    expect(()=>M.readMusicDecision(prepared,{songId:other.id,share:true})).toThrow();
    expect(await DB.getMessagesByCharId("a",true)).toHaveLength(0);
    expect(()=>readAction({action:"musicDecision",songId:song.id,share:true})).toThrow();
    const declined = await commitMusicDecision(prepared,{songId:song.id,share:false},"music-no-share");
    expect(declined).toMatchObject({shared:false});
    expect((await S.list("a")).items).toHaveLength(0);
    const decision = {songId:song.id,share:true,note:""};
    const shared = await commitMusicDecision(prepared,decision,"music-share");
    expect(shared).toMatchObject({shared:true,songId:song.id});
    expect(await commitMusicDecision(prepared,decision,"music-share")).toMatchObject({replayed:true});
    const rows = (await S.list("a")).items;
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({type:"music",title:song.name,text:"",music:{songId:song.id,source:"netease"}});
    expect(JSON.stringify(rows[0])).not.toContain("remoteAudioUrl");
    const messages = await DB.getMessagesByCharId("a",true);
    expect(messages).toHaveLength(2);
    expect(messages.every(m=>m.metadata?.source==="yiyu"&&!isVisibleChatMessage(m))).toBe(true);
    const backup = await exportBackup(await openDB());
    expect(validateBackup(backup)).toEqual(backup);
    await restoreBackup(await openDB(),backup);
    expect((await S.list("a")).items[0].music).toEqual(rows[0].music);
    const corrupt = backup.map(row => row.kind==="item"&&row.music ? {...row,music:{...row.music,url:"https://invalid.example"}} : row);
    expect(()=>validateBackup(corrupt)).toThrow();
    expect((await A.getSongSoundRecord(song.id))?.description).toBe("轻柔的吉他伴奏，慢速人声");
    await expect(M.prepareMusic("a",generation,99991823,false)).rejects.toThrow("歌曲不在可选来源");
    await S.setEnabled("a",false);
    await expect(M.prepareMusic("a",generation,song.id,false)).rejects.toThrow("授权");
    await expect(commitMusicDecision(prepared,decision,"music-late")).rejects.toThrow();
  } finally {
    if(previous===null) await DB.deleteAsset(key); else await DB.saveAsset(key,previous);
    await A.deleteSongSoundRecord(song.id);
  }
});

it("音迹未命中先预留一隅额度并复用实际音频分析存档，失败/超限不冒充分享", async () => {
  vi.stubGlobal("window", { dispatchEvent: vi.fn() });
  const M = await import("../features/yiyu/musicPreparation");
  const A = await import("../features/personal/songArchive/storage");
  const audio = await import("./audioApi");
  const key = "music-user-playlists";
  const previous = await DB.getAsset(key), oldConfig = localStorage.getItem("os_api_config");
  const song = {id:918230003,name:"另一首歌曲",artists:"歌手B",album:"专辑",albumPic:"",duration:120,fee:0};
  const other = {...song,id:918230004};
  try {
    await DB.saveAsset(key,JSON.stringify([{id:"user-test",title:"User歌单",songs:[song,other]}]));
    localStorage.setItem("os_api_config", JSON.stringify({audioApi:{enabled:true,baseUrl:"https://audio.invalid/v1",apiKey:"test",model:"test-audio"}}));
    const blob = new Blob(["test-audio"],{type:"audio/mpeg"});
    const fetchAudio = vi.spyOn(audio,"fetchSongAudio").mockResolvedValue({blob,nameHint:"test.mp3",isTrial:true});
    vi.spyOn(audio,"fetchSongLyrics").mockResolvedValue("测试歌词");
    const analyze = vi.spyOn(audio,"describeAudioWithAudioApi").mockResolvedValue("试听片段以钢琴与人声为主");
    const generation = (await S.getSpace("a")).space!.generation;
    await S.setLimit("a",1);
    const result = await M.prepareMusic("a",generation,song.id,true);
    expect(result.facts.isTrial).toBe(true);
    expect(result.facts.lyrics).toBe("测试歌词");
    expect(analyze).toHaveBeenCalledTimes(1);
    expect((await A.getSongSoundRecord(song.id))?.description).toBe(result.facts.description);
    expect((await S.recentCalls("a")).map(c=>[c.status,c.model])).toEqual([["success","test-audio"]]);
    await M.prepareMusic("a",generation,song.id,false);
    expect(analyze).toHaveBeenCalledTimes(1);
    await expect(M.prepareMusic("a",generation,other.id,false)).rejects.toThrow("额度");
    expect(fetchAudio).toHaveBeenCalledTimes(1);
    expect(await A.getSongSoundRecord(other.id)).toBeNull();
    expect(await DB.getMessagesByCharId("a",true)).toHaveLength(0);
  } finally {
    if(previous===null) await DB.deleteAsset(key); else await DB.saveAsset(key,previous);
    if(oldConfig===null) localStorage.removeItem("os_api_config"); else localStorage.setItem("os_api_config",oldConfig);
    await A.deleteSongSoundRecord(song.id);
    await A.deleteSongSoundRecord(other.id);
  }
});


it("正式一隅选歌与目录入口：只有音迹返回后才调用决策，重复请求无额外调用，宿主播放不写历史", async () => {
  vi.stubGlobal("window", { dispatchEvent: vi.fn() });
  const {continueActivity} = await import("../features/yiyu/runtime");
  const A = await import("../features/personal/songArchive/storage");
  const audio = await import("./audioApi");
  const {musicApi} = await import("../context/MusicContext");
  const {loadMusicPlayback, loadMusicArchive, downloadMusicItem} = await import("../features/yiyu/musicPlayback");
  const exporting = await import("./shareExport");
  const key = "music-user-playlists", previous = await DB.getAsset(key), oldConfig = localStorage.getItem("os_api_config");
  const song = {id:918230005,name:"清晨测试曲",artists:"测试歌手",album:"正式版",albumPic:"",duration:160,fee:0};
  const main = {baseUrl:"https://main.invalid/v1",apiKey:"main",model:"main",yiyuApi:{baseUrl:"https://space.invalid/v1",apiKey:"space",model:"space"}} as any;
  try {
    localStorage.removeItem("os_api_config");
    await DB.saveAsset(key,JSON.stringify([{id:"user-music",title:"User收藏歌单",songs:[song]}]));
    await A.saveSongSoundRecord(song.id,JSON.stringify({songName:song.name,artists:song.artists,description:"合成测试：低声人声与柔和吉他",isTrial:false}));
    vi.spyOn(audio,"fetchSongLyrics").mockResolvedValue("[00:01]实际歌词测试材料\n[00:05]同一段下一句\n[00:10]下一段");
    const analysis = vi.spyOn(audio,"describeAudioWithAudioApi");
    const generation = (await S.getSpace("a")).space!.generation;
    const withLead=await consume("好呀"+tag({spaceGeneration:generation,action:"music",song:song.name})+"不应提前展示","a","lead");
    expect(withLead.text).toBe("好呀");
    const selection = await consume(tag({spaceGeneration:generation,action:"music",song:song.name,note:"不应提前保存"}),"a","direct");
    expect(selection.text).toBe("");
    expect(selection.result).toMatchObject({action:"music",generation});
    expect((await S.list("a")).items).toHaveLength(0);
    const bodies: string[] = [];
    let answers = [{songId:song.id,share:true,performance:{first:1,last:2},note:"听过以后才留下的话"}] as any[];
    vi.spyOn(globalThis,"fetch").mockImplementation(async (url,init) => {
      expect(String(url)).toBe("https://space.invalid/v1/chat/completions");
      bodies.push(String(init?.body));
      return new Response(JSON.stringify({choices:[{message:{content:JSON.stringify(answers.shift())},finish_reason:"stop"}],usage:{prompt_tokens:100,completion_tokens:10,total_tokens:110}}),{status:200});
    });
    // Large historic media must not be resent for text-only song decisions.
    await DB.saveMessage({charId:"a",role:"user",type:"image",content:"data:image/png;base64,"+"A".repeat(3*1024*1024),metadata:{visionDescription:"历史照片文字描述"}});
    const input = {charId:"a",requestId:"direct",result:selection.result,api:main,user:{name:"User"} as any};
    await continueActivity(input);
    expect(bodies).toHaveLength(1);
    expect(bodies[0]).toContain("低声人声与柔和吉他");
    expect(bodies[0]).not.toContain("data:image/png;base64");
    expect(new TextEncoder().encode(bodies[0]).length).toBeLessThan(2*1024*1024);
    expect(bodies[0]).toContain("1 实际歌词测试材料");
    expect(bodies[0]).toContain("从一句开头唱到自然收尾");
    expect(bodies[0]).not.toContain("不应提前保存");
    expect(analysis).not.toHaveBeenCalled();
    await expect(continueActivity(input)).rejects.toThrow("不重复请求");
    expect(bodies).toHaveLength(1);
    const item = (await S.list("a")).items[0];
    expect(item).toMatchObject({type:"music",performance:{mode:"humming",first:1,last:2},text:"听过以后才留下的话",music:{songId:song.id}});
    const original = await DB.getMessagesByCharId("a",true);
    const address = vi.spyOn(musicApi,"songUrlFresh").mockResolvedValue({data:[{id:song.id,url:"https://music.invalid/song.mp3"}]});
    expect(await loadMusicPlayback("a",item.id)).toEqual({url:"https://music.invalid/song.mp3",revoke:false});
    expect(address).toHaveBeenCalledTimes(1);
    expect(await loadMusicArchive("a",item.id)).toMatchObject({description:"合成测试：低声人声与柔和吉他",isTrial:false});
    await expect(loadMusicArchive("b",item.id)).rejects.toThrow();
    const blob = new Blob(["ID3test"],{type:"audio/mpeg"});
    const fetchBlob = vi.spyOn(exporting,"fetchBlobForShare").mockResolvedValue(blob);
    const exported = vi.spyOn(exporting,"shareOrDownloadBlob").mockResolvedValue("downloaded");
    expect(await downloadMusicItem("a",item.id)).toBe("downloaded");
    expect(fetchBlob).toHaveBeenCalledWith("https://music.invalid/song.mp3","audio/mpeg");
    expect(exported).toHaveBeenCalledWith(expect.objectContaining({fileName:"清晨测试曲.mp3"}));
    expect(await downloadMusicItem("a",item.id,()=>false)).toBe("cancelled");
    expect(exported).toHaveBeenCalledTimes(1);
    fetchBlob.mockResolvedValue(new Blob(["<html>错误</html>"],{type:"audio/mpeg"}));
    await expect(downloadMusicItem("a",item.id)).rejects.toThrow();
    expect(exported).toHaveBeenCalledTimes(1);
    await expect(loadMusicPlayback("b",item.id)).rejects.toThrow();
    address.mockResolvedValue({data:[{id:song.id+1,url:"https://music.invalid/different.mp3"}]});
    await expect(loadMusicPlayback("a",item.id)).rejects.toThrow("播放地址");
    expect(await DB.getMessagesByCharId("a",true)).toEqual(original);
    expect(await pendingNotices()).toHaveLength(0);
    const catalog = await consume(tag({spaceGeneration:generation,action:"musicCatalog",query:song.name}),"a","catalog");
    answers = [{songId:song.id},{songId:song.id,share:false}];
    await continueActivity({...input,requestId:"catalog",result:catalog.result});
    expect(bodies).toHaveLength(3);
    expect(bodies[1]).toContain("User收藏歌单");
    expect(bodies[2]).toContain("低声人声与柔和吉他");
    expect((await S.list("a")).items).toHaveLength(1);
    expect((await S.recentCalls("a")).filter(c=>c.status==="success")).toHaveLength(3);
    expect(analysis).not.toHaveBeenCalled();
    await A.saveSongSoundRecord(song.id,JSON.stringify({songName:"其他版本",artists:song.artists,description:"错误的旧档",isTrial:false}));
    await expect(loadMusicArchive("a",item.id)).rejects.toThrow("版本不匹配");
    const {prepareMusic} = await import("../features/yiyu/musicPreparation");
    await expect(prepareMusic("a",generation,song.id,false)).rejects.toThrow("版本不匹配");
    expect((await A.getSongSoundRecord(song.id))?.description).toBe("错误的旧档");
    expect(analysis).not.toHaveBeenCalled();
  } finally {
    if(previous===null) await DB.deleteAsset(key); else await DB.saveAsset(key,previous);
    if(oldConfig===null) localStorage.removeItem("os_api_config"); else localStorage.setItem("os_api_config",oldConfig);
    await A.deleteSongSoundRecord(song.id);
  }
});

it("真实涂鸦仅允许有界数字笔迹，角色与User保存和备份保留原图形；不泄露未读正文或把图形代码写入记忆", async () => {
  const {validDoodle,doodleSvg}=await import("../features/yiyu/doodle");
  const drawing=[{color:"#789477",width:3,points:[[20,20],[80,80]]}];
  expect(validDoodle(drawing)).toBe(true);
  expect(doodleSvg(drawing)).toContain('points="20,20 80,80"');
  for(const bad of [
    '<svg onload="alert(1)"/>',
    [{color:"url(https://example.invalid/x)",width:3,points:[[20,20]]}],
    [{color:"#789477",width:3,points:[[257,20]]}],
    [{color:"#789477",width:3,points:[[20,20]],onload:"alert(1)"}],
    [{color:"#789477",width:3,points:Array.from({length:513},()=>[20,20])}],
  ]){
    expect(validDoodle(bad)).toBe(false);
    expect(()=>readAction({action:"leave",items:[{type:"doodle",text:"画",drawing:bad}]})).toThrow();
    expect(()=>doodleSvg(bad)).toThrow();
  }
  expect(()=>readAction({action:"leave",items:[{type:"text",text:"画",drawing}]})).toThrow();
  const user=await S.leave("a",{type:"doodle",text:"一棵树的手绘",requestId:"user-doodle",drawing: drawing as any});
  expect((await DB.getMessagesByCharId("a")).length).toBe(0);
  const directory=await perform("a",{action:"browse"},"browse-doodle");
  expect(JSON.stringify(directory)).not.toContain("一棵树的手绘");
  expect(JSON.stringify(directory)).not.toContain("#789477");
  expect(await pendingNotices()).toEqual([]);
  const read=await perform("a",{action:"read",ids:[user.id]},"read-doodle");
  expect(JSON.stringify(read)).toContain("一棵树的手绘");
  expect(JSON.stringify(read)).toContain('"hasDrawing":true');
  expect(JSON.stringify(read)).not.toContain("#789477");
  expect(await pendingNotices()).toHaveLength(1);
  await perform("a",{action:"leave",items:[{type:"doodle",text:"我画了一颗星",drawing}]},"char-doodle");
  await perform("a",{action:"leave",items:[{type:"doodle",text:"我画了一颗星",drawing}]},"char-doodle");
  const items=(await S.list("a")).items;
  expect(items.filter(i=>i.type==="doodle")).toHaveLength(2);
  expect(items.find(i=>i.author==="char")?.drawing).toEqual(drawing);
  const messages=await DB.getMessagesByCharId("a");
  expect(messages.map(m=>m.content).join("\n")).toContain("画了一张涂鸦");
  expect(messages.map(m=>m.content).join("\n")).not.toContain("#789477");
  expect(messages.every(m=>!isVisibleChatMessage(m))).toBe(true);
  const old=await S.leave("a",{type:"doodle",text:"旧虚拟涂鸦",requestId:"old-doodle"});
  expect(old.drawing).toBeUndefined();
  const db=await openDB(), backup=await exportBackup(db);
  const clone=JSON.parse(JSON.stringify(backup));
  expect(()=>validateBackup(clone)).not.toThrow();
  const broken=JSON.parse(JSON.stringify(backup));
  broken.find((r:any)=>r.id===user.id).drawing=[{color:"#789477",width:3,points:[[20,20]],href:"https://example.invalid"}];
  expect(()=>validateBackup(broken)).toThrow();
  await restoreBackup(db,clone);
  expect((await S.getItem("a",user.id)).drawing).toEqual(drawing);
  await expect(S.getItem("b",user.id)).rejects.toThrow();
});


it("未导入网易云歌单只按明确云目录动作读当前账号的真实页，选歌后权限仍有效才分享", async () => {
  vi.stubGlobal("window",{dispatchEvent:vi.fn()});
  const {musicApi}=await import("../context/MusicContext");
  const {readCloudMusicPage}=await import("../features/yiyu/musicCloud");
  const {prepareMusic}=await import("../features/yiyu/musicPreparation");
  const {continueActivity}=await import("../features/yiyu/runtime");
  const archive=await import("../features/personal/songArchive/storage");
  const audio=await import("./audioApi");
  const key="sully_music_cfg_v1",old=localStorage.getItem(key);
  const apiKey="os_api_config",oldApi=localStorage.getItem(apiKey);
  const songId=918230088;
  const cfg={cookie:"test-private-cookie",workerUrl:"https://music.invalid",quality:"exhigh"};
  const generation=(await S.getSpace("a")).space!.generation;
  try {
    localStorage.setItem(key,JSON.stringify(cfg));localStorage.removeItem(apiKey);
    const raw=vi.spyOn(musicApi,"_raw").mockImplementation(async (_cfg,path,body)=>{
      expect(_cfg.cookie).toBe(cfg.cookie);
      if(path==="/login/status")return {data:{profile:{userId:77}}};
      if(path==="/user/playlist"){expect(body.uid).toBe(77);return {playlist:[{id:88,name:"晚风歌单",trackCount:31},{id:89,name:"其他歌单",trackCount:2}]};}
      if(path==="/playlist/track/all"){expect(body).toEqual({id:88,limit:30,offset:0});return {songs:[{id:songId,name:"云端歌曲",ar:[{name:"云歌手"}],al:{name:"云专辑"},dt:180000}]};}
      throw Error("unexpected music endpoint");
    });
    const page=await readCloudMusicPage("a",generation,"晚风",0,0);
    expect(page.songs.map(s=>s.id)).toEqual([songId]);expect(raw).toHaveBeenCalledTimes(3);
    await expect(prepareMusic("a",generation,songId+1,false,page)).rejects.toThrow("歌曲不在可选来源");
    localStorage.setItem(key,JSON.stringify({...cfg,cookie:"other-cookie"}));
    await expect(page.assertAccess()).rejects.toThrow("授权");
    localStorage.setItem(key,JSON.stringify(cfg));
    await archive.saveSongSoundRecord(songId,JSON.stringify({songName:"云端歌曲",artists:"云歌手",description:"轻柔的钢琴和人声",isTrial:false}));
    vi.spyOn(audio,"fetchSongLyrics").mockResolvedValue("歌词");
    const analyze=vi.spyOn(audio,"describeAudioWithAudioApi");
    const action=await consume(tag({spaceGeneration:generation,action:"musicCatalog",cloud:true,query:"晚风"}),"a","cloud");
    const bodies:string[]=[];const answers=[{songId},{songId,share:true,note:"想把这首留下来"}];
    vi.spyOn(globalThis,"fetch").mockImplementation(async(url,init)=>{
      expect(String(url)).toBe("https://space.invalid/v1/chat/completions");
      bodies.push(String(init?.body));
      return new Response(JSON.stringify({choices:[{message:{content:JSON.stringify(answers.shift())},finish_reason:"stop"}]}),{status:200});
    });
    await continueActivity({charId:"a",requestId:"cloud",result:action.result,api:{baseUrl:"https://space.invalid/v1",apiKey:"key",model:"test"} as any,user:{name:"User"} as any});
    expect(bodies).toHaveLength(2);
    expect(bodies[0]).toContain("晚风歌单");expect(bodies[1]).toContain("轻柔的钢琴");
    expect(bodies.join("\n")).not.toContain(cfg.cookie);
    expect(analyze).not.toHaveBeenCalled();
    expect((await S.list("a")).items[0]).toMatchObject({type:"music",music:{songId},text:"想把这首留下来"});
    expect(raw).toHaveBeenCalledTimes(6);
    await S.setEnabled("a",false);
    await expect(page.assertAccess()).rejects.toThrow("授权");
    const before=raw.mock.calls.length;
    await expect(readCloudMusicPage("a",generation,"晚风")).rejects.toThrow("授权");
    expect(raw).toHaveBeenCalledTimes(before);
  } finally {
    if(old===null)localStorage.removeItem(key);else localStorage.setItem(key,old);
    if(oldApi===null)localStorage.removeItem(apiKey);else localStorage.setItem(apiKey,oldApi);
    await archive.deleteSongSoundRecord(songId);
  }
});


it("原播放器结束联动仅为参与角色的临时提示，真实选歌后才决定分享", async () => {
  vi.stubGlobal("window",{dispatchEvent:vi.fn()});
  const M=await import("../features/yiyu/musicCompletion");
  const A=await import("../features/personal/songArchive/storage");
  const P=await import("../features/yiyu/musicPreparation");
  const audio=await import("./audioApi");
  const song={id:918230099,name:"末班车测试曲",artists:"歌手",album:"原版",albumPic:"",duration:120,fee:0};
  const source={song,source:"https://music.invalid/song.mp3",attempt:2};
  const g=(await S.getSpace("a")).space!.generation;
  const other=(await S.getSpace("b")).space!.generation;
  const stable=await context("a");
  expect(M.completedPlayback(source,2,source.source,source.source,true,[])).toBeUndefined();
  expect(M.completedPlayback(source,3,source.source,source.source,true,["a"])).toBeUndefined();
  expect(M.completedPlayback(source,2,null,source.source,true,["a"])).toBeUndefined();
  expect(M.completedPlayback(source,2,source.source,"https://wrong.invalid",true,["a"])).toBeUndefined();
  expect(M.completedPlayback(source,2,source.source,source.source,false,["a"])).toBeUndefined();
  const event=M.completedPlayback(source,2,source.source,source.source,true,["a","a"])!;
  expect(event.charIds).toEqual(["a"]);
  const requested=M.completedPlayback({...source,requestedByCharId:"b"},2,source.source,source.source,true,[])!;
  expect(requested.charIds).toEqual(["b"]);
  const fetchSpy=vi.spyOn(globalThis,"fetch");
  const analyze=vi.spyOn(audio,"describeAudioWithAudioApi");
  try{
    await M.rememberCompletedPlayback(event);
    await M.rememberCompletedPlayback(event);
    expect(await M.recentCompletedSongs("a",g)).toEqual([song]);
    expect(await M.recentCompletedSongs("b",other)).toEqual([]);
    expect(await context("a")).toBe(stable);
    expect(await M.recentMusicContext("a")).toContain(song.name);
    expect(await M.recentMusicContext("a")).not.toContain(source.source);
    expect(await M.recentMusicContext("b")).toBe("");
    expect(await S.recentCalls("a")).toEqual([]);
    expect(await DB.getMessagesByCharId("a",true)).toEqual([]);
    expect((await S.list("a")).items).toEqual([]);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(analyze).not.toHaveBeenCalled();
    expect((await P.listMusicChoices("a",g,song.name)).songs).toMatchObject([{id:song.id,origin:"user",label:"刚播放结束的歌曲"}]);
    await expect(P.prepareMusic("b",other,song.id,false)).rejects.toThrow("歌曲不在可选来源");
    await A.saveSongSoundRecord(song.id,JSON.stringify({songName:song.name,artists:song.artists,description:"柔和钢琴与人声",isTrial:true}));
    const prepared=await P.prepareMusic("a",g,song.id,false);
    expect(prepared.facts).toMatchObject({songId:song.id,description:"柔和钢琴与人声",isTrial:true});
    expect(analyze).not.toHaveBeenCalled();
    expect(await S.recentCalls("a")).toEqual([]);
    expect((await S.list("a")).items).toEqual([]);
    await commitMusicDecision(prepared,{songId:song.id,share:true,note:"想留下这首"},"recent-share");
    expect((await S.list("a")).items[0]).toMatchObject({type:"music",music:{songId:song.id},text:"想留下这首"});
    await S.setEnabled("a",false);
    await S.setEnabled("a",true);
    expect(await M.recentMusicContext("a")).toBe("");
    await expect(P.prepareMusic("a",g,song.id,false)).rejects.toThrow("授权");
    await M.rememberCompletedPlayback({...requested,at:Date.now()-91*60*1000});
    expect(await M.recentMusicContext("b")).toBe("");
  }finally{await A.deleteSongSoundRecord(song.id);}
});

it("双向回应仅实际read后知情，原文与私人收藏保留，跨角色与失效代次拒绝",async()=>{
  const generation=(await S.getSpace("a")).space!.generation;
  const item=await S.leave("a",{type:"text",text:"给你的纸条",requestId:"reply-seed"});
  await S.favorite("a",item.id,true);
  await expect(perform("a",{action:"respond",id:item.id,text:"提前回应"},"early",generation)).rejects.toThrow();
  await perform("a",{action:"read",ids:[item.id]},"read-reply",generation);
  await perform("a",{action:"respond",id:item.id,text:"收到啦"},"char-reply",generation);
  await perform("a",{action:"respond",id:item.id,text:"重复"},"char-reply",generation);
  const current=await S.getItem("a",item.id);
  expect(current.responses?.map(r=>r.text)).toEqual(["收到啦"]);
  const replied=await S.respondItem("a",current,generation,"给你的回应","user-reply");
  expect(replied.responses?.[1].discoveredAt).toBeUndefined();
  await expect(S.respondItem("b",replied,generation,"跨角色","cross")).rejects.toThrow();
  await expect(perform("a",{action:"respond",id:item.id,text:"不能猜"},"unread",generation)).rejects.toThrow();
  const browsed=await perform("a",{action:"browse"},"browse-reply",generation);
  expect(JSON.stringify(browsed)).toContain("hasUnreadResponses");
  expect(JSON.stringify(browsed)).not.toContain("给你的回应");
  const read=await perform("a",{action:"read",ids:[item.id]},"read-response",generation);
  expect(JSON.stringify(read)).toContain("给你的回应");
  expect((await S.getItem("a",item.id)).responses?.[1].discoveredAt).toBeTruthy();
  const edited=await S.editItem("a",await S.getItem("a",item.id),generation,{title:"新标题",text:"改过的纸条"});
  expect(edited.discoveredAt).toBeUndefined();
  expect(edited.responses).toHaveLength(2);
  expect(await S.isFavorite("a",item.id)).toBe(true);
  const backup=await exportBackup(await openDB());
  expect(validateBackup(backup).some(r=>r.kind==="item"&&r.id===item.id&&r.responses?.length===2)).toBe(true);
  await expect(S.deleteItem("a",current,generation)).rejects.toThrow();
  await S.deleteItem("a",edited,generation);
  expect((await S.list("a",{view:"favorites"})).items).toHaveLength(0);
  await expect(S.getItem("a",item.id)).rejects.toThrow();
  expect(()=>readAction({action:"respond",id:item.id,text:"x".repeat(401)})).toThrow();
});

it("重读不再弹，新增回应和修改后首次阅读仍提示",async()=>{
 const note=await S.leave("a",{type:"text",text:"初稿",requestId:"note"});
 const gen=(await S.getSpace("a")).space!.generation;
 const read=async(id:string)=>{await perform("a",{action:"read",ids:[note.id]},id);return pendingNotices()};
 await dismissNotice((await read("first"))[0].id);
 expect(await read("again")).toHaveLength(0);
 const next=await S.respondItem("a",note,gen,"补充","r");
 await dismissNotice((await read("reply"))[0].id);
 expect(await read("again2")).toHaveLength(0);
 await S.editItem("a",next,gen,{title:"",text:"修改"});
 expect(await read("edited")).toHaveLength(1);
});
it("按需画画与续作只发一次，保留原画，拒绝过时版本和跨角色",async()=>{
 const {continueActivity}=await import("../features/yiyu/runtime");
 const {doodleSvg}=await import("../features/yiyu/doodle");
 const spaceGeneration=(await S.getSpace("a")).space!.generation;
 const stroke={shape:"ellipse",points:[[10,10],[80,80]],color:"#112233",fill:"#ffeeaa",width:2,sketch:true,opacity:.8};
 const bodies:string[]=[];
 vi.stubGlobal("fetch",vi.fn(async(_,init)=>{bodies.push(init.body);return new Response(JSON.stringify({choices:[{message:{content:JSON.stringify({text:"一只小狗",drawing:[stroke]})}}]}))}));
 const args={charId:"a",user:{name:"我"} as any,api:{baseUrl:"https://example.invalid",model:"test",apiKey:"test"},turn:{user:"耳朵不一样"}};
 const action=await consume("好呀"+tag({spaceGeneration,action:"draw",idea:"画小狗"}),"a","draw");
 expect(action.text).toBe("好呀");
 const input={...args,requestId:"draw",result:action.result};
 await continueActivity(input);
 await expect(continueActivity(input)).rejects.toThrow("不重复");
 expect(bodies).toHaveLength(1);
 for(const marker of ["耳朵不一样","画小狗","ellipse"])expect(bodies[0]).toContain(marker);
 const item=(await S.list("a")).items[0];
 expect(doodleSvg(item.drawing)).toContain("<ellipse");
 await continueActivity({...args,requestId:"more",result:{action:"revise",id:item.id,idea:"加帽子",generation:spaceGeneration}});
 const next=await S.getItem("a",item.id);
 expect(next.revisions?.[0].drawing).toEqual(item.drawing);
 expect(next.drawing).toHaveLength(2);
 for(const id of ["a","b"])await expect(perform(id,{action:"revise",version:item.at,id:item.id,text:"过时",drawing:[stroke]},"bad")).rejects.toThrow();
 validateBackup(await exportBackup(await openDB()));
 console.log("常驻字符",(await context("a")).length);
});

it('角色编辑按物件同步私聊分享、目录、阅读与同批原记录，不污染其他消息',async()=>{
 const gen=(await S.getSpace('a')).space!.generation;
 const made:any=await perform('a',{action:'leave',items:[{type:'text',title:'甲',text:'保留这句'},{type:'text',title:'乙',text:'旧说法'}]},'edit-batch',gen);
 const item=await S.getItem('a',made.items[1].id);
 await perform('a',{action:'read',ids:[made.items[0].id,item.id]},'read-batch',gen);
 await perform('a',{action:'browse'},'browse-batch',gen);
 await S.shareItem('a',item,gen);
 await DB.saveMessage({charId:'a',role:'user',type:'text',content:'旧说法'});
 const updated=await S.editItem('a',item,gen,{title:'新标题',text:'修订内容'});
 const messages=await DB.getRecentMessagesByCharId('a',30);
 const linked=messages.filter(m=>m.content!=='旧说法');
 expect(linked).toHaveLength(4);
 for(const m of linked){expect(m.content).toContain('修订内容');expect(m.content).not.toContain('旧说法')}
 expect(messages.some(m=>m.content==='旧说法')).toBe(true);
 expect(linked.filter(m=>m.content.includes('保留这句'))).toHaveLength(3);
 expect(updated.author).toBe('char');
 await expect(S.editItem('a',item,gen,{title:'旧',text:'回退'})).rejects.toThrow();
 await expect(S.shareItem('b',updated,gen)).rejects.toThrow();
});

it("短时间跨请求与同批完全相同的角色纸条仅存一次，原历史、收藏、User和其他角色不受影响",async()=>{
  const at=Date.now();const now=vi.spyOn(Date,"now").mockReturnValue(at);
  const slip={type:"text",text:"门口的雪还没化"};
  const first:any=await perform("a",{action:"leave",items:[slip,{...slip,title:"另一标题"}]},"dup-a");
  expect(first.items).toHaveLength(1);expect(first.skippedDuplicates).toBe(1);
  const original=first.items[0].id;
  await S.favorite("a",original,true);
  await perform("a",{action:"archive",id:original},"dup-archive");
  const before=(await DB.getMessagesByCharId("a")).length;
  const repeated:any=await perform("a",{action:"leave",items:[slip]},"dup-b");
  expect(repeated).toMatchObject({items:[],skippedDuplicates:1});
  expect((await DB.getMessagesByCharId("a")).length).toBe(before);
  expect(await perform("a",{action:"leave",items:[slip]},"dup-b")).toMatchObject({replayed:true,items:[]});
  expect(await S.isFavorite("a",original)).toBe(true);
  await S.leave("a",{...slip,type:"text",requestId:"user-dup"});
  const mixed:any=await perform("a",{action:"leave",items:[slip,{...slip,text:"门口的雪化了一点"}]},"dup-mixed");
  expect(mixed.items).toHaveLength(1);
  expect((await perform("b",{action:"leave",items:[slip]},"dup-other") as any).items).toHaveLength(1);
  now.mockReturnValue(at+16*60*1000);
  expect((await perform("a",{action:"leave",items:[slip]},"dup-later") as any).items).toHaveLength(1);
  expect((await S.list("a",{view:"all"})).items.filter(i=>i.text===slip.text)).toHaveLength(3);
});


it("防重复提示只读取自己的最近三件作品，含归档，不泄露User或其他角色，节选有界", async () => {
  for (const [i,text] of ["旧作品不应出现", "早些的创作", "中间创作", "最新作品"+"长".repeat(300)].entries()) {
    await perform("a", {action:"leave",items:[{type:"text",text}]}, "recent-own-"+i);
    await new Promise(resolve=>setTimeout(resolve,2));
  }
  const old = (await S.list("a",{view:"all"})).items.find(i=>i.text==="早些的创作")!;
  await perform("a",{action:"archive",id:old.id},"recent-archive");
  await S.leave("a",{type:"text",text:"User私密内容",requestId:"recent-user"});
  await perform("b",{action:"leave",items:[{type:"text",text:"其他角色私密创作"}]},"recent-other");
  const snapshot = (await S.getSpaceContext("a",true))!;
  expect(snapshot.recent).toHaveLength(3);
  expect(snapshot.recent.map(x=>x.excerpt)).toEqual([expect.stringContaining("最新作品"),"中间创作","早些的创作"]);
  expect(snapshot.recent.every(x=>Array.from(x.excerpt).length<=43)).toBe(true);
  const prompt=await context("a");
  expect(prompt).toContain("同一件事已经留下过");
  expect(prompt).toContain("早些的创作");
  expect(prompt).not.toMatch(/旧作品不应出现|User私密内容|其他角色私密创作/);
  await S.setEnabled("a",false);
  expect(await context("a")).toBe("");
});

it("一隅失败弹窗、无效原创简谱及真实失败回执",async()=>{
 const {reportActivityFailure,activityErrorReason,failureFact,recentActivityFailure}=await import("../features/yiyu/activityErrors");
 const report=vi.spyOn(console,"error").mockImplementation(()=>{}),g=(await S.getSpace("a")).space!.generation;
 const result=await consume("普通聊天"+tag({spaceGeneration:g,action:"leave",items:[{type:"singing",text:"原创",score:"1 2 3"}]}),"a","bad-score",message=>reportActivityFailure("角色a","动作提交",message));
 expect(result.text).toBe("普通聊天");
 expect(report).toHaveBeenCalledTimes(1);
 expect(report).toHaveBeenCalledWith(expect.objectContaining({source:"一隅",advice:expect.objectContaining({title:expect.stringContaining("一隅动作提交失败"),action:expect.stringContaining("原创清唱简谱 score 无效")})}));
 expect((await S.list("a",{view:"all"})).items).toHaveLength(0);
 expect(await S.recentCalls("a")).toHaveLength(0);
 expect(recentActivityFailure("a",g)).toContain("未保存");
 expect(recentActivityFailure("b",g)).toBe("");
 expect(await context("a")).toContain("最近实际执行结果");
 expect(failureFact("歌曲不在可选来源：未找到指定歌曲或版本")).toContain("直接问User");
 expect(activityErrorReason(new SyntaxError("private raw JSON excerpt"))).not.toContain("private raw");
 expect(activityErrorReason(new Error("Authorization: Bearer sk-secret-test-1234567890"))).not.toContain("sk-secret-test");
 await consume(tag({spaceGeneration:g,action:"leave",items:[{type:"text",text:"实际写下"}]}),"a","valid-after-failure");
 expect(recentActivityFailure("a",g)).toBe("");
});

it("重复音乐请求保留实际失败原因，成功/未决重复不制造失败红条",async()=>{
 const {reportActivityFailure}=await import("../features/yiyu/activityErrors");
 const g=(await S.getSpace("a")).space!.generation,day="2026-12-17";
 const a=await S.reserveCall("a",day,"test",g,"failed-original");
 await S.finishCall("a",a.id,"failed","歌曲查找：未匹配指定版本");
 await expect(S.reserveCall("a",day,"test",g,"failed-original")).rejects.toThrow("原始原因：歌曲查找：未匹配指定版本");
 const b=await S.reserveCall("a",day,"test",g,"pending-original");
 const report=vi.spyOn(console,"error").mockImplementation(()=>{});
 try{
  await expect(S.reserveCall("a",day,"test",g,"pending-original")).rejects.toThrow("尚无结果");
  expect(reportActivityFailure("角色a","后续活动",Error("本次音乐活动先前调用尚无结果，不重复请求"))).toBe("");
  await S.finishCall("a",b.id,"success");
  await expect(S.reserveCall("a",day,"test",g,"pending-original")).rejects.toThrow("先前调用已完成");
  expect(reportActivityFailure("角色a","后续活动",Error("本次音乐活动先前调用已完成，不重复请求"))).toBe("");
  expect(report).not.toHaveBeenCalled();
 }finally{report.mockRestore();}
});
it("同名歌曲按明确歌手搜索并匹配，标点差异不误判，找不到时报告真实候选",async()=>{
 const {musicApi}=await import("../context/MusicContext");
 const {prepareMusic}=await import("../features/yiyu/musicPreparation");
 const A=await import("../features/personal/songArchive/storage");
 const g=(await S.getSpace("a")).space!.generation;
 const songId=782612171,otherId=782612172;
 const song={id:songId,name:"Someone Like You",ar:[{name:"张真源"}],al:{name:"Someone Like You"},dt:240000};
 const other={id:otherId,name:"Someone Like You",ar:[{name:"Adele"}],al:{name:"Someone Like You"},dt:240000};
 const search=vi.spyOn(musicApi,"search").mockImplementation(async(_cfg,q)=>({result:{songs:q==="Someone Like You"?[other,song]:[other]}}));
 await A.saveSongSoundRecord(songId,JSON.stringify({songName:song.name,artists:"张真源",description:"温柔人声和钢琴",isTrial:false}));
 try{
  const result=await consume(tag({spaceGeneration:g,action:"music",song:"Someone Like You",artist:"张真源",songId:99999999}),"a","own-song");
  expect(result.result).toMatchObject({choice:"Someone Like You | 张真源"});
  const prepared=await prepareMusic("a",g,"Someone Like You | 张真源",false);
  expect(prepared.facts).toMatchObject({songId,title:"Someone Like You",artists:"张真源"});
  expect(search.mock.calls.map(c=>c[1])).toEqual(["Someone Like You 张真源","Someone Like You"]);
  await expect(prepareMusic("a",g,"Someone Like You | 不存在的歌手",false)).rejects.toThrow("候选：Someone Like You / Adele");
  await expect(prepareMusic("a",g,"Someone Like You",false)).rejects.toThrow("歌曲版本不明确");
  expect((await S.list("a")).items).toHaveLength(0);
 }finally{await A.deleteSongSoundRecord(songId);}
});

it("本地同一聊天轮幂等，新生成不被上一轮失败锁死，远端UUID仍幂等",async()=>{
 const {activityRequestId}=await import("../features/yiyu/activityErrors");
 const {ReplyRun}=await import("./chatReplyCancellation");
 const a=new ReplyRun("a"),b=new ReplyRun("a"),remote=new ReplyRun("a","remote-stable");
 const first=activityRequestId(a,"reply:123"),second=activityRequestId(b,"reply:123");
 expect(first).not.toBe(second);
 expect(activityRequestId(a,"reply:456")).toBe(first);
 expect(activityRequestId(remote,"reply:123")).toBe("remote-stable");
 expect(activityRequestId(undefined,"reply:123")).toBe("reply:123");
 const g=(await S.getSpace("a")).space!.generation,day="2026-12-17";
 const failed=await S.reserveCall("a",day,"test",g,first);
 await S.finishCall("a",failed.id,"failed","Failed to fetch");
 await expect(S.reserveCall("a",day,"test",g,first)).rejects.toThrow("原始原因：Failed to fetch");
 await expect(S.reserveCall("a",day,"test",g,second)).resolves.toMatchObject({status:"reserved"});
});

it("目录续行可读单一裸对象、代码框和附带说明，拒绝歧义或截断", async () => {
  const {activityOutput, followUpPayload, followUpSpeech} = await import("../features/yiyu/modelOutput");
  const json = '{"action":"browse"}';
  const act = (text:string) => readAction(followUpPayload(activityOutput(text)));
  for (const input of [json, "<think>准备</think>\n```json\n"+json+"\n```",
    "翻一下。<一隅>"+json+"</一隅>", "<一隅>\n```json\n"+json+"\n```\n</一隅>"]) {
    expect(act(input).action).toBe("browse");
  }
  for (const bad of [json+json,tag({action:"browse"})+tag({action:"read"}),json+tag({action:"browse"}),
    "举例："+json,"<一隅>"+json, '{"action":"unknown"}',"<think>"+json+"</think>"]) {
    expect(()=>act(bad)).toThrow();
  }
  expect(followUpSpeech("<心声>私密</心声><正文>还在呢</正文><一隅>"+json)).toBe("还在呢");
  expect(followUpSpeech("没事，1 < 2")).toBe("没事，1 < 2");
  for(const bad of ["<think>私密</think>",json,tag({action:"browse"}),"[[action]]","<心声>私密"]) {
    expect(()=>followUpSpeech(bad)).toThrow();
  }
});

it("角色精细涂鸦完整SVG、独立短句和原始描述在续作/备份中保留且仅展示短句",async()=>{
 const {continueActivity}=await import("../features/yiyu/runtime");
 const {drawingPresentation}=await import("../features/yiyu/presentation");
 const {doodleSvg}=await import("../features/yiyu/doodle");
 const generation=(await S.getSpace("a")).space!.generation;
 const svg="<svg viewBox='0 0 320 400'><defs><linearGradient id='sky'><stop offset='0' stop-color='#789477'/><stop offset='1' stop-color='#F9CAA6'/></linearGradient></defs><rect width='320' height='400' fill='url(#sky)'/><path d='M20 320 Q100 220 160 310 T300 300 Z' fill='#788c84'/><text x='20' y='26'>晚安 &amp; 好梦</text></svg>";
 const original={text:"以暖色渐变和钢笔画出日落的完整原稿描述。",caption:"今晚替你收一片晚霞。",drawing:{svg}};
 const next={text:"右侧又添了一颗星星的完整原稿描述。",caption:"再送你一颗星。",drawing:{svg:svg.replace("</svg>","<circle cx='280' cy='30' r='8' fill='#fff'/></svg>")}};
 const calls:any[]=[];
 vi.stubGlobal("fetch",vi.fn(async(_,init)=>{calls.push(JSON.parse(init.body));return new Response(JSON.stringify({choices:[{message:{content:JSON.stringify(calls.length===1?original:next)}}]}))}));
 const args={charId:"a",user:{name:"我"} as any,api:{baseUrl:"https://example.invalid",model:"test",apiKey:"test"}};
 await continueActivity({...args,requestId:"rich",result:{action:"draw",idea:"画晚霞",generation}});
 const item=(await S.list("a")).items[0];
 expect(item).toMatchObject(original);
 expect(doodleSvg(item.drawing)).toContain('<linearGradient id="sky">');
 expect(doodleSvg(item.drawing)).toContain('晚安 &amp; 好梦');
 expect(JSON.stringify(calls[0])).toContain("静态 SVG");
 expect(JSON.stringify(calls[0])).toContain("caption");
 const preview=drawingPresentation(item);
 expect(preview).toMatchObject({text:original.caption,title:"",hasDrawing:true});
 expect((preview as any).drawing).toBeUndefined();
 expect(JSON.stringify(preview)).not.toContain(original.text);
 expect(await S.getItem("a",item.id)).toMatchObject(original);
 const read=await perform("a",{action:"read",ids:[item.id]},"read-art");
 expect(JSON.stringify(read)).toContain(original.text);
 expect(JSON.stringify(read)).not.toContain("linearGradient");
 await continueActivity({...args,requestId:"rich-more",result:{action:"revise",idea:"添星",id:item.id,generation}});
 const changed=await S.getItem("a",item.id);
 expect(changed).toMatchObject(next);
 expect(changed.revisions?.[0]).toMatchObject(original);
 expect(calls).toHaveLength(2);
 expect(JSON.stringify(calls[1])).toContain("整个修订后SVG");
 expect(JSON.stringify(calls[1])).toContain("linearGradient");
 await expect(perform("b",{action:"revise",id:item.id,version:changed.editedAt,text:"越权",drawing:next.drawing},"cross")).rejects.toThrow();
 const legacy=[{color:"#112233",width:3,points:[[0,0],[50,50]]}];
 await expect(perform("a",{action:"revise",id:item.id,version:changed.editedAt,text:"格式不兼容",drawing:legacy},"wrong-format")).rejects.toThrow("原画格式");
 await expect(S.leave("a",{type:"doodle",text:"非法User画",drawing:next.drawing as any,requestId:"bad-user"})).rejects.toThrow();
 await perform("a",{action:"leave",items:[{type:"doodle",text:"旧画面说明",drawing:legacy}]},"legacy-one");
 const old=(await S.list("a")).items.find(i=>i.text==="旧画面说明")!;
 expect(drawingPresentation(old)).toMatchObject({text:"",drawing:legacy});
 expect(drawingPresentation(old).caption).toBeUndefined();
 const backup=await exportBackup(await openDB());
 const safe=validateBackup(structuredClone(backup));
 expect(safe).toEqual(backup);
 await restoreBackup(await openDB(),safe);
 expect(await S.getItem("a",item.id)).toMatchObject(next);
 const bad=structuredClone(backup);
 (bad.find(i=>i.id===item.id) as any).drawing={svg:"<svg viewBox='0 0 1 1'><script>alert(1)</script></svg>"};
 expect(()=>validateBackup(bad)).toThrow();
 expect(()=>readAction({action:"leave",items:[{type:"doodle",text:"画",drawing:next.drawing,caption:"两行\n文字"}]})).toThrow();
 expect(()=>readAction({action:"leave",items:[{type:"text",text:"普通",caption:"错类型"}]})).toThrow();
});
it("精细绘画拒绝主动内容、外链、恶意XML、超限与伪造渐变；保留安全曲线和本地光影",async()=>{
 const {doodleSvg,validDoodle}=await import("../features/yiyu/doodle");
 const valid="<svg viewBox='0 0 320 320'><defs><radialGradient id='sun' cx='50%' cy='50%' r='40%'><stop offset='0' stop-color='#fff'/><stop offset='100%' stop-color='#ffbb33'/></radialGradient></defs><g transform='translate(12 16) rotate(5 80 80)' opacity='.8'><rect x='4' y='4' width='50' height='65' rx='12' fill='url(#sun)'/><path d='M10 10 C20 30 50 40 80 90 A10 20 0 0 1 100 110 Z' stroke='#111' fill='none'/><text x='15' y='20' font-family='serif'>星星</text></g></svg>";
 expect(validDoodle({svg:valid})).toBe(true);
 expect(doodleSvg({svg:valid})).toContain("radialGradient");
 const pieces=[
  "<script>alert(1)</script>","<foreignObject><p>bad</p></foreignObject>","<image href='https://example.invalid/a'/>",
  "<use href='#sun'/>","<a href='javascript:alert(1)'><circle r='3'/></a>","<circle r='1' onload='alert(1)'/>",
  "<rect width='2' height='2' style='fill:url(https://x.invalid)'/>","<circle r='8' fill='url(https://x.invalid)'/>",
  "<circle r='8' fill='url(#unknown)'/>","<circle r='8' fill='url(&#35;sun)'/>","<circle r='Infinity'/>",
  "<circle r='8' transform='scale(999999)'/>","<path d='M0 0 A10 10 0 2 1 1 1'/>",
  "<path d='M0 0 C 1 2'/>","<text x='1'>&external;</text>","<svg viewBox='0 0 2 2'><circle r='1'/></svg>",
  "<circle r='1' r='2'/>","<circle r='1' xmlns='http://www.w3.org/1999/xhtml'/>",
  "<!DOCTYPE svg [<!ENTITY external SYSTEM 'https://example.invalid/a'>]>","<!-- comment -->",
  "<g>".repeat(12)+"<circle r='1'/>"+"</g>".repeat(12),"<circle r='1'/>".repeat(241)];
 for(const content of pieces){
  const drawing={svg:"<svg viewBox='0 0 100 100'>"+content+"</svg>"};
  expect(validDoodle(drawing),content.slice(0,80)).toBe(false);
  expect(()=>doodleSvg(drawing)).toThrow();
  expect(()=>readAction({action:"leave",items:[{type:"doodle",text:"画",drawing}]})).toThrow();
 }
 expect(validDoodle({svg:"<svg viewBox='0 0 999999 100'><circle r='1'/></svg>"})).toBe(false);
 expect(validDoodle({svg:valid,extra:"bad"})).toBe(false);
});
