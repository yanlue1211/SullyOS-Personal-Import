import { beforeEach, afterEach, it, expect, vi } from "vitest";
import { DB, openDB } from "./db";
import { generateDesign } from "../features/yiyu/creation";
import { YIYU_STORE, complete, defaultDesign } from "../features/yiyu/schema";
import * as S from "../features/yiyu/storage";
import * as palace from "./memoryPalace/pipeline";
vi.mock("./activeMsgRuntime", () => ({
  prepareInboxBeforeChat: vi.fn(async () => {}),
}));
const raw = () =>
  ["name", "description", "html", "css", "js"]
    .map(
      (k) =>
        `<yiyu-${k}>${defaultDesign[k as keyof typeof defaultDesign]}</yiyu-${k}>`,
    )
    .join("") + "<yiyu-layout>6</yiyu-layout>";
const api = {
  baseUrl: "https://main.invalid/v1",
  apiKey: "main-key",
  model: "main",
};
beforeEach(async () => {
  localStorage.clear();
  const db = await openDB(),
    tx = db.transaction([YIYU_STORE, "characters", "messages"], "readwrite"),
    done = complete(tx);
  for (const n of [YIYU_STORE, "characters", "messages"])
    tx.objectStore(n).clear();
  tx.objectStore("characters").put({
    id: "a",
    name: "测试角色",
    systemPrompt: "角色人设标记",
    memoryPalaceEnabled: true,
    contextRangePolicyVersion: 1,
    contextRangeMode: "manual",
    contextLimit: 100,
    mountedWorldbooks: [
      {
        id: "world",
        title: "世界书",
        content: "世界书全文标记",
        constant: true,
        position: 1,
      },
    ],
  });
  await done;
  await DB.saveMessage({
    charId: "a",
    role: "user",
    type: "text",
    content: "讨论过一片海的历史标记",
  });
  await S.connect("a");
  vi.spyOn(palace, "injectMemoryPalace").mockImplementation(async (c) => {
    c.memoryPalaceInjection = "原管线记忆召回标记";
    return { stages: [] } as any;
  });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
const args = () => ({
  charId: "a",
  text: "请自由设计",
  api,
  user: { name: "测试用户", persona: "用户人设标记" } as any,
  signal: new AbortController().signal,
});
it("美化复用完整配置上下文，独立API不污染主API，结果只保存草稿", async () => {
  let body: any,
    url = "";
  vi.stubGlobal(
    "fetch",
    vi.fn(async (u, init) => {
      url = String(u);
      body = JSON.parse(init.body);
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: raw() }, finish_reason: "stop" }],
        }),
        { status: 200 },
      );
    }),
  );
  await generateDesign({
    ...args(),
    api: {
      ...api,
      yiyuApi: {
        baseUrl: "https://space.invalid/v1",
        apiKey: "space-key",
        model: "space",
      },
    },
  });
  expect(url).toBe("https://space.invalid/v1/chat/completions");
  expect(body.model).toBe("space");
  const context = JSON.stringify(body.messages);
  for (const marker of [
    "角色人设标记",
    "世界书全文标记",
    "讨论过一片海的历史标记",
    "原管线记忆召回标记",
    "禁止在中央场景重复展示",
    "不添加内容数量、统计徽标、陈列或归档规则",
    "20至50个中文字",
    "实体场景必须恰好填入宿主预留的中央视口",
    "正文建议14至18px",
    "不虚构归档或修改数据",
    "宿主底栏的历史、收藏、我的留言是独立可滚动整理柜",
    "缩略态不把正文或截断标题写在物件上",
    "同一位置可再次点击合上",
    "不向宿主传任意CSS",
    "固定至多2件",
    "charFavorites",
    "点击条目必须在同一主题内实现展开",
    "缩略态不显示台词、歌名或分享感想",
    "data-yy-drag-zone",
    "内部仅展示真实history归档",
    "不能被底部落款盖住或截成半行",
    "歌词展开时按原短句逐行换行",
    "保留原文和换行",
    "极窄屏仅歌词正文允许局部横向查看",
    "每句独占一行",
    "错落不等于重叠",
    "长按移动仅是可选的临时查看辅助",
    "海洋点太阳/月亮切换昼夜",
    "书桌点抽屉把手拉开/推回",
    "草原可点天空与地面",
    "data-yy-item",
    "默认折叠",
    "renderObject(item,ctx)",
    "renderDetail(item,ctx)",
    "以后归档/收藏不调用模型",
    "按真实item.id每件内容只绘制一个缩略物件",
    "标题与正文开头重复时只显示正文",
    "YiyuCasual",
    "YiyuHandwritten（志莽行书",
    "本地导入字体",
  ])
    expect(context).toContain(marker);
  expect((await S.getSpace("a")).draft?.design).toEqual({...defaultDesign, sceneCapacity:6});
  expect((await S.getSpace("a")).space?.current).toBeNull();
  expect((await S.recentCalls("a"))[0].status).toBe("success");
  expect(api.model).toBe("main");
});
it("独立API失败不回退、不自动重试，失败仍扣额度", async () => {
  const calls: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (u) => {
      calls.push(String(u));
      return new Response(
        JSON.stringify({ error: { message: "unavailable" } }),
        { status: 503 },
      );
    }),
  );
  await S.setLimit("a", 1);
  await expect(
    generateDesign({
      ...args(),
      api: {
        ...api,
        yiyuApi: {
          baseUrl: "https://space.invalid/v1",
          apiKey: "space-key",
          model: "space",
        },
      },
    }),
  ).rejects.toThrow();
  expect(calls).toEqual(["https://space.invalid/v1/chat/completions"]);
  await expect(generateDesign(args())).rejects.toThrow("额度");
  expect(calls).toHaveLength(1);
  expect((await S.getSpace("a")).draft).toBeUndefined();
});
it("截断输出不覆盖旧草稿，关闭页面可取消请求", async () => {
  await S.saveDraft("a", { ...defaultDesign, name: "原草稿" });
  vi.stubGlobal(
    "fetch",
    vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            choices: [{ message: { content: raw() }, finish_reason: "length" }],
          }),
          { status: 200 },
        ),
    ),
  );
  await expect(generateDesign(args())).rejects.toThrow("截断");
  expect((await S.getSpace("a")).draft?.design.name).toBe("原草稿");
  const controller = new AbortController();
  controller.abort();
  await expect(
    generateDesign({ ...args(), signal: controller.signal }),
  ).rejects.toThrow();
  expect(await S.recentCalls("a")).toHaveLength(1);
});
