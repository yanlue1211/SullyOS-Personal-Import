import { beforeEach, afterEach, it, expect, vi } from "vitest";
import { DB, openDB } from "./db";
import { generateDesign, saveRepairedDecorationStage, exportDecorationSource } from "../features/yiyu/creation";
import { exportBackup,restoreBackup } from "../features/yiyu/backup";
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
const cabinetRaw = '<yiyu-cabinet-css>.note{color:#123}</yiyu-cabinet-css><yiyu-cabinet-js>function renderObject(item,ctx){return document.createElement("div")} function renderDetail(item,ctx){return document.createElement("div")}</yiyu-cabinet-js>';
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
  const sent:any[]=[];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (u, init) => {
      url = String(u);
      body = JSON.parse(init.body);sent.push(body);
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: sent.length===1?raw():cabinetRaw }, finish_reason: "stop" }],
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
  expect(sent).toHaveLength(2);
  expect(sent[1].messages.some((m:any)=>String(m.content).includes(defaultDesign.html))).toBe(true);
  expect(JSON.stringify(sent[1].messages)).not.toContain("讨论过一片海的历史标记");
  const context = JSON.stringify(sent[0].messages);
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
  expect((await S.getSpace("a")).draft?.design).toMatchObject({...defaultDesign, sceneCapacity:6,cabinetArt:{css:".note{color:#123}"}});
  expect((await S.getSpace("a")).space?.decoration).toBeUndefined();
  expect((await S.getSpace("a")).space?.current).toBeNull();
  expect((await S.recentCalls("a"))[0].status).toBe("success");
  expect(api.model).toBe("main");
});
it("独立API失败不回退、不自动重试，手动装修不占自主额度", async () => {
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
  await S.setLimit("a", 0);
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
  expect((await S.recentCalls("a"))[0].manualDecoration).toBe(true);
  await expect(S.reserveCall("a","2026-12-17","main")).rejects.toThrow("额度");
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

it("整理柜失败后继续只请求未完成阶段，保留旧草稿",async()=>{
  await S.saveDraft("a",{...defaultDesign,name:"原草稿"});
  const sent:any[]=[];
  vi.stubGlobal("fetch",vi.fn(async (_u,init)=>{
    sent.push(JSON.parse(init.body));
    return new Response(JSON.stringify({choices:[{message:{content:sent.length===1?raw():sent.length===2?"不完整":cabinetRaw},finish_reason:"stop"}]}),{status:200});
  }));
  await expect(generateDesign(args())).rejects.toThrow("整理柜");
  expect((await S.getSpace("a")).draft?.design.name).toBe("原草稿");
  expect((await S.getSpace("a")).space?.decoration?.parts).toHaveLength(1);
  await generateDesign({...args(),resume:true});
  expect(sent).toHaveLength(3);
  expect(JSON.stringify(sent[2].messages)).not.toContain("讨论过一片海的历史标记");
  expect((await S.getSpace("a")).draft?.design.cabinetArt?.css).toBe(".note{color:#123}");
});

const planRaw="<yiyu-plan>奶白冰箱与星星磁贴、吉他和呼安</yiyu-plan>";
const markupRaw=()=>raw().replace(/<yiyu-(css|js)>[\s\S]*?<\/yiyu-\1>/g,"");
const cssRaw=()=>"<yiyu-css>"+defaultDesign.css+"</yiyu-css>";
const jsRaw=()=>"<yiyu-js>"+defaultDesign.js+"</yiyu-js>";
it("五阶段依次读蓝图、HTML、CSS、JS，只首段读聊天",async()=>{
  const replies=[planRaw,markupRaw(),cssRaw(),jsRaw(),cabinetRaw];
  const sent:any[]=[];
  vi.stubGlobal("fetch",vi.fn(async (_u,init)=>{
    sent.push(JSON.parse(init.body));
    return new Response(JSON.stringify({choices:[{message:{content:replies[sent.length-1]},finish_reason:"stop"}]}),{status:200});
  }));
  await generateDesign({...args(),mode:"detailed"});
  expect(sent).toHaveLength(5);
  expect(sent[1].messages.some((m:any)=>String(m.content).includes("奶白冰箱与星星磁贴"))).toBe(true);
  expect(sent[2].messages.some((m:any)=>String(m.content).includes(defaultDesign.html))).toBe(true);
  expect(sent[3].messages.some((m:any)=>String(m.content).includes(defaultDesign.css))).toBe(true);
  expect(sent[4].messages.some((m:any)=>String(m.content).includes(defaultDesign.js))).toBe(true);
  expect(sent.slice(1).every(r=>!JSON.stringify(r.messages).includes("讨论过一片海的历史标记"))).toBe(true);
  expect((await S.getSpace("a")).draft?.design.cabinetArt?.css).toBe(".note{color:#123}");
});
it("手动装修两次仍可使用当天独立的一次自主额度",async()=>{
  await S.setLimit("a",1);
  let n=0;
  vi.stubGlobal("fetch",vi.fn(async()=>new Response(JSON.stringify({choices:[{message:{content:++n===1?raw():cabinetRaw},finish_reason:"stop"}]}),{status:200})));
  await generateDesign(args());
  const calls=await S.recentCalls("a");
  expect(calls).toHaveLength(2);
  expect(calls.every(c=>c.manualDecoration&&c.requestBytes&&c.requestMessages)).toBe(true);
  await S.reserveCall("a",calls[0].day,"main");
  await expect(S.reserveCall("a",calls[0].day,"main")).rejects.toThrow("额度");
});
it("装修首段只发送已缓存的图像描述，不把历史原图发送给主模型",async()=>{
  await DB.saveMessage({charId:"a",role:"user",type:"image",content:"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB",metadata:{visionDescription:"缓存的蓝色星星图片描述"}});
  const sent:any[]=[];
  vi.stubGlobal("fetch",vi.fn(async (_u,init)=>{
    sent.push(JSON.parse(init.body));
    return new Response(JSON.stringify({choices:[{message:{content:sent.length===1?raw():cabinetRaw},finish_reason:"stop"}]}),{status:200});
  }));
  await generateDesign({...args(),api:{...api,visionApi:{enabled:true,baseUrl:"https://vision.invalid/v1",model:"vision",apiKey:"vision-key"}} as any});
  expect(sent).toHaveLength(2);
  const text=JSON.stringify(sent[0].messages);
  expect(text).toContain("缓存的蓝色星星图片描述");
  expect(text).not.toContain("data:image/png;base64");
  expect(text).not.toContain("iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB");
});
it("仅重做整理柜保留原主页源码与主题",async()=>{
  const previous={...defaultDesign,name:"冰箱",frameTheme:"yellow" as const,sceneCapacity:4};
  await S.saveDraft("a",previous);
  let n=0;
  vi.stubGlobal("fetch",vi.fn(async()=>{n++;return new Response(JSON.stringify({choices:[{message:{content:cabinetRaw},finish_reason:"stop"}]}),{status:200})}));
  const result=await generateDesign({...args(),mode:"cabinetOnly"});
  expect(n).toBe(1);
  expect(result).toMatchObject(previous);
  expect(result.cabinetArt?.css).toBe(".note{color:#123}");
});
it("恢复备份保留已完成阶段、终止未完成预约且不自动调用",async()=>{
  const sent:any[]=[];
  vi.stubGlobal("fetch",vi.fn(async (_u,init)=>{
    sent.push(JSON.parse(init.body));
    return new Response(JSON.stringify({choices:[{message:{content:sent.length===1?raw():sent.length===2?"缺失":cabinetRaw},finish_reason:"stop"}]}),{status:200});
  }));
  await expect(generateDesign(args())).rejects.toThrow("整理柜");
  const cp=(await S.getSpace("a")).space!.decoration!;
  const db=await openDB(),rows=await exportBackup(db);
  await restoreBackup(db,rows);
  const restored=(await S.getSpace("a")).space!.decoration!;
  expect(restored.parts).toEqual(cp.parts);
  expect(restored.id).not.toBe(cp.id);
  expect(sent).toHaveLength(2);
  await generateDesign({...args(),resume:true});
  expect(sent).toHaveLength(3);
});

it("旧版已有蓝图直接升级为五阶段，不重新读取角色历史",async()=>{
  const sp=(await S.getSpace("a")).space!;
  await S.transact("a",true,async s=>{s.put({...sp,decoration:{id:crypto.randomUUID(),generation:sp.generation,revision:sp.revision,draftAt:0,mode:"detailed",text:"旧要求",parts:[planRaw]}});});
  const sent:any[]=[],responses=[markupRaw(),cssRaw(),jsRaw(),cabinetRaw];
  vi.stubGlobal("fetch",vi.fn(async(_u,init)=>{sent.push(JSON.parse(init.body));return new Response(JSON.stringify({choices:[{message:{content:responses[sent.length-1]},finish_reason:"stop"}]}),{status:200});}));
  await generateDesign({...args(),resume:true});
  expect(sent).toHaveLength(4);
  expect(sent[0].messages.some((m:any)=>String(m.content).includes(planRaw))).toBe(true);
  expect(sent.every(r=>!JSON.stringify(r.messages).includes("讨论过一片海的历史标记"))).toBe(true);
});
it("旧版HTML/CSS及JS完整的断点不重复请求，拆分后仅生成整理柜",async()=>{
  const sp=(await S.getSpace("a")).space!;
  const oldStructure=raw().replace(/<yiyu-js>[\s\S]*?<\/yiyu-js>/,"");
  await S.transact("a",true,async s=>{s.put({...sp,decoration:{id:crypto.randomUUID(),generation:sp.generation,revision:sp.revision,draftAt:0,mode:"detailed",text:"旧要求",parts:[planRaw,oldStructure,jsRaw()]}});});
  const sent:any[]=[];
  vi.stubGlobal("fetch",vi.fn(async(_u,init)=>{sent.push(JSON.parse(init.body));return new Response(JSON.stringify({choices:[{message:{content:cabinetRaw},finish_reason:"stop"}]}),{status:200});}));
  const d=await generateDesign({...args(),resume:true});
  expect(sent).toHaveLength(1);
  expect(d.html).toBe(defaultDesign.html);expect(d.css).toBe(defaultDesign.css);expect(d.js).toBe(defaultDesign.js);
});
it("CSS标签未闭合时保存可见源码，恢复后只接着写，保留精确空白",async()=>{
  const incomplete="<yiyu-css>.guitar{color:blue;";
  const suffix="\n background:white;}</yiyu-css>";
  const responses=[planRaw,markupRaw(),incomplete,suffix,jsRaw(),cabinetRaw],sent:any[]=[];
  vi.stubGlobal("fetch",vi.fn(async(_u,init)=>{
    sent.push(JSON.parse(init.body));const n=sent.length;
    return new Response(JSON.stringify({choices:[{message:{content:responses[n-1],reasoning_content:"不保存思考"},finish_reason:n===3?"length":"stop"}]}),{status:200});
  }));
  await expect(generateDesign({...args(),mode:"detailed"})).rejects.toThrow("未完成源码已保存");
  let cp=(await S.getSpace("a")).space!.decoration!;
  expect(cp.parts).toHaveLength(2);expect(cp.partial?.raw).toBe(incomplete);
  expect(exportDecorationSource(cp)).toContain(defaultDesign.html);
  expect(exportDecorationSource(cp)).toContain(incomplete);
  expect(exportDecorationSource(cp)).not.toContain("不保存思考");
  const db=await openDB();await restoreBackup(db,await exportBackup(db));
  cp=(await S.getSpace("a")).space!.decoration!;
  expect(cp.partial?.raw).toBe(incomplete);
  const d=await generateDesign({...args(),resume:true});
  expect(sent).toHaveLength(6);
  expect(sent[3].messages.some((m:any)=>String(m.content).includes(incomplete))).toBe(true);
  expect(sent[3].messages.some((m:any)=>String(m.content).includes("严格从下方前缀"))).toBe(true);
  expect(d.css).toBe(".guitar{color:blue;\n background:white;}");
  expect((await S.getSpace("a")).space?.decoration).toBeUndefined();
});
it("整理柜仅缺JS则保留完整CSS，重复续写时保留原文及新回复，再可手工修补",async()=>{
  const css="<yiyu-cabinet-css>.note{color:#123}</yiyu-cabinet-css>";
  const sent:any[]=[],responses=[raw(),css,cabinetRaw];
  vi.stubGlobal("fetch",vi.fn(async(_u,init)=>{sent.push(JSON.parse(init.body));return new Response(JSON.stringify({choices:[{message:{content:responses[sent.length-1]},finish_reason:"stop"}]}),{status:200});}));
  await expect(generateDesign(args())).rejects.toThrow("未完成源码已保存");
  await expect(generateDesign({...args(),resume:true})).rejects.toThrow("未完成源码已保存");
  const cp=(await S.getSpace("a")).space!.decoration!;
  expect(cp.parts).toHaveLength(1);
  expect(cp.partial?.raw).toBe(css);expect(cp.partial?.lastReply).toBe(cabinetRaw);
  expect(exportDecorationSource(cp)).toContain(cabinetRaw);
  await expect(saveRepairedDecorationStage("a",cp.id,cp.partial!.at,"无效代码")).rejects.toThrow();
  expect((await S.getSpace("a")).space?.decoration?.partial?.raw).toBe(css);
  await saveRepairedDecorationStage("a",cp.id,cp.partial!.at,cabinetRaw);
  expect(sent).toHaveLength(3);
  expect((await S.getSpace("a")).space?.decoration?.parts).toHaveLength(2);
  const d=await generateDesign({...args(),resume:true});
  expect(sent).toHaveLength(3);
  expect(d.cabinetArt?.css).toBe(".note{color:#123}");
});
it("可明确重写未完成阶段，完整旧草稿和已完成蓝图不受影响",async()=>{
  await S.saveDraft("a",{...defaultDesign,name:"原空间"});
  const sent:any[]=[],responses=[planRaw,markupRaw(),"<yiyu-css>.x{",cssRaw(),jsRaw(),cabinetRaw];
  vi.stubGlobal("fetch",vi.fn(async(_u,init)=>{sent.push(JSON.parse(init.body));return new Response(JSON.stringify({choices:[{message:{content:responses[sent.length-1]},finish_reason:"stop"}]}),{status:200});}));
  await expect(generateDesign({...args(),mode:"detailed"})).rejects.toThrow("未完成源码已保存");
  expect((await S.getSpace("a")).draft?.design.name).toBe("原空间");
  await generateDesign({...args(),resume:true,rewriteStage:true});
  expect(sent).toHaveLength(6);
  expect(sent[3].messages.some((m:any)=>String(m.content).includes("已收到未闭合"))).toBe(false);
});
