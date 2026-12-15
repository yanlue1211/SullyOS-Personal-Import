import { beforeEach, describe, it, expect } from "vitest";
import rendererSource from "../features/yiyu/renderBootstrap.js?raw";
import { DB, openDB } from "./db";
import * as S from "../features/yiyu/storage";
import {
  YIYU_STORE,
  complete,
  result,
  defaultDesign,
  builtinDesign,
  frameTheme,
  cabinetMotif,
  portableDesign,
  importDesign,
  type Row,
} from "../features/yiyu/schema";
import {
  exportBackup,
  restoreBackup,
  validateBackup,
  streamBackup,
} from "../features/yiyu/backup";
import { buildDocument, readRpc, YIYU_SANDBOX } from "../features/yiyu/runner";
import { parseDesign } from "../features/yiyu/creation";
import {
  assembleV2Backup,
  writeV2Backup,
  type ZipFileWriter,
  type ZipFileReader,
} from "./backupFormat";
import JSZip from "jszip";
beforeEach(async () => {
  const db = await openDB(),
    tx = db.transaction([YIYU_STORE, "characters"], "readwrite"),
    done = complete(tx);
  tx.objectStore(YIYU_STORE).clear();
  tx.objectStore("characters").clear();
  for (const id of ["a", "b"])
    tx.objectStore("characters").put({ id, name: id });
  await done;
});
async function init(id = "a") {
  await S.connect(id);
  const d = await S.saveDraft(id, defaultDesign);
  return S.publish(id, 1, d.at);
}
async function leave(n: number) {
  return S.leave("a", { type: "text", text: "日常" + n, requestId: String(n) });
}
describe("一隅独立空间", () => {
  it("删除并重建同ID角色后拒绝旧空间代次的迟到草稿及付费预留", async () => {
    await S.connect("a");
    const old = (await S.getSpace("a")).space!;
    await DB.deleteCharacter("a");
    await DB.saveCharacter({ id: "a", name: "重建角色" } as any);
    await S.connect("a");
    await expect(
      S.saveDraft("a", defaultDesign, old.revision, 0, old.generation),
    ).rejects.toThrow("原空间已失效");
    await expect(
      S.reserveCall("a", "2026-12-09", "m", old.generation),
    ).rejects.toThrow("原空间已失效");
    expect((await S.getSpace("a")).draft).toBeUndefined();
  });

  it("初始化门禁、同角色唯一、发布与换装保留内容及私人收藏", async () => {
    await S.connect("a");
    await S.connect("a");
    await expect(S.setEnabled("a", true)).rejects.toThrow("首次");
    await expect(leave(1)).rejects.toThrow("首次");
    const d = await S.saveDraft("a", defaultDesign);
    await S.publish("a", 1, d.at);
    const i = await leave(1);
    await S.favorite("a", i.id, true);
    const before = await S.getSpace("a");
    const draft = await S.saveDraft("a", { ...defaultDesign, name: "海" });
    await S.publish("a", before.space!.revision, draft.at);
    await S.rollback(
      "a",
      before.version!.id,
      (await S.getSpace("a")).space!.revision,
    );
    expect((await S.list("a")).items.map((i) => i.id)).toEqual([i.id]);
    expect((await S.list("a", { view: "favorites" })).items).toHaveLength(1);
    expect((await S.getSpace("a")).version!.design.name).toBe(
      defaultDesign.name,
    );
  });
  it("场景容量真实归档并保留两类收藏", async () => {
    await init();
    for(let n=0;n<9;n++) await leave(n);
    const old = await S.getSpace("a"), all = (await S.list("a",{view:"all"})).items;
    await S.favorite("a",all[0].id,true);
    await S.transact("a",true,async s=>{s.put({...all[8],pinned:true,charCollected:true});});
    const d = await S.saveDraft("a",{...defaultDesign,sceneCapacity:6});
    await S.publish("a",old.space!.revision,d.at);
    expect((await S.list("a")).items).toHaveLength(6);
    expect((await S.list("a",{view:"history"})).items).toHaveLength(3);
    await leave(20);
    expect((await S.list("a")).items).toHaveLength(6);
    expect((await S.list("a",{view:"all"})).items).toHaveLength(10);
    expect((await S.list("a",{view:"favorites"})).items.map(i=>i.id)).toEqual([all[0].id]);
    expect((await S.list("a",{view:"charFavorites"})).items.map(i=>i.id)).toEqual([all[8].id]);
    expect(importDesign(portableDesign(d.design)).sceneCapacity).toBe(6);
    expect(()=>importDesign({...portableDesign(d.design),design:{...d.design,sceneCapacity:7}})).toThrow();
    expect(parseDesign(["name","description","html","css","js"].map(k=>"<yiyu-"+k+">"+defaultDesign[k as keyof typeof defaultDesign]+"</yiyu-"+k+">").join("")+"<yiyu-layout>6</yiyu-layout>").sceneCapacity).toBe(6);
  });
  it("整理柜物件独立保存、旧包回退与类型筛选跨页兼容",async()=>{
    await init();
    const i=await leave(1);
    await S.leave("a",{type:"photo",text:"虚拟照片描述",requestId:"photo-cabinet"});
    expect((await S.list("a",{view:"all",type:"text"})).items.map(x=>x.id)).toEqual([i.id]);
    expect(cabinetMotif({name:"冰箱",frameTheme:"yellow"})).toBe("paper");
    expect(cabinetMotif({name:"海洋",frameTheme:"green"})).toBe("shell");
    expect(importDesign(portableDesign({...defaultDesign,cabinetMotif:"shell"})).cabinetMotif).toBe("shell");
    expect(()=>importDesign({...portableDesign(defaultDesign),design:{...defaultDesign,cabinetMotif:"arbitrary-css"}})).toThrow();
    expect(parseDesign(["name","description","html","css","js"].map(k=>"<yiyu-"+k+">"+defaultDesign[k as keyof typeof defaultDesign]+"</yiyu-"+k+">").join("")+"<yiyu-cabinet>shell</yiyu-cabinet>").cabinetMotif).toBe("shell");
  });
  it("自动归档保留历史、幂等提交及跨角色隔离", async () => {
    await init();
    await init("b");
    for (let n = 0; n < 52; n++) await leave(n);
    expect((await S.list("a", { limit: 30 })).items).toHaveLength(20);
    const p = await S.list("a", { view: "history", limit: 30 });
    expect(p.items).toHaveLength(30);
    expect(
      (await S.list("a", { view: "history", cursor: p.cursor, limit: 30 }))
        .items,
    ).toHaveLength(2);
    await leave(51);
    expect((await S.list("a")).items).toHaveLength(20);
    const i = await leave(52);
    await expect(S.getItem("b", i.id)).rejects.toThrow();
    await expect(S.favorite("b", i.id, true)).rejects.toThrow();
    expect((await S.list("b")).items).toEqual([]);
  });
  it("搜索覆盖当前与历史，长内容及稀疏分页不无限加载", async () => {
    await init();
    for (let n = 0; n < 310; n++) await leave(n);
    const p = await S.list("a", { view: "all", query: "日常0" });
    expect(p.items).toHaveLength(0);
    expect(p.cursor).toBeDefined();
    const q = await S.list("a", {
      view: "all",
      query: "日常0",
      cursor: p.cursor,
    });
    expect(q.items).toHaveLength(1);
  });
  it("并发额度在实际请求前原子预留，失败不返还，按日分开", async () => {
    await init();
    await S.setLimit("a", 2);
    const r = await Promise.allSettled([
      S.reserveCall("a", "2026-12-09", "m"),
      S.reserveCall("a", "2026-12-09", "m"),
      S.reserveCall("a", "2026-12-09", "m"),
    ]);
    expect(r.filter((v) => v.status === "fulfilled")).toHaveLength(2);
    const call = (
      r.find((v) => v.status === "fulfilled") as PromiseFulfilledResult<any>
    ).value;
    await S.finishCall("a", call.id, "failed");
    await expect(S.reserveCall("a", "2026-12-09", "m")).rejects.toThrow("额度");
    await expect(S.reserveCall("a", "2026-12-10", "m")).resolves.toBeDefined();
  });
  it("并发草稿、发布和迟到创作不会覆盖其他窗口", async () => {
    await S.connect("a");
    const d = await S.saveDraft("a", defaultDesign);
    const newer = await S.saveDraft("a", { ...defaultDesign, name: "新" });
    await expect(S.publish("a", 1, d.at)).rejects.toThrow();
    await expect(S.saveDraft("a", defaultDesign, 1, d.at)).rejects.toThrow(
      "其他窗口",
    );
    await S.publish("a", 1, newer.at);
    await expect(S.saveDraft("a", defaultDesign, 1)).rejects.toThrow(
      "空间已变化",
    );
    expect((await S.getSpace("a")).version!.design.name).toBe("新");
  });
  it("关闭接入不删除内容，角色删除后旧写入不可复活", async () => {
    await init();
    await leave(1);
    await S.setEnabled("a", false);
    expect((await S.list("a")).items).toHaveLength(1);
    await DB.deleteCharacter("a");
    await expect(leave(2)).rejects.toThrow("角色");
    const db = await openDB(),
      tx = db.transaction(YIYU_STORE),
      rows = await result(tx.objectStore(YIYU_STORE).getAll());
    expect(rows).toEqual([]);
  });
  it("美化包与私人数据分离、截断及重复标签拒绝", () => {
    const pack = portableDesign(defaultDesign);
    expect(Object.keys(pack)).toEqual(["format", "version", "design"]);
    expect(
      importDesign({ ...pack, apiKey: "secret", items: [{ text: "私密" }] }),
    ).toEqual(defaultDesign);
    const raw = ["name", "description", "html", "css", "js"]
      .map(
        (k) =>
          "<yiyu-" +
          k +
          ">" +
          defaultDesign[k as keyof typeof defaultDesign] +
          "</yiyu-" +
          k +
          ">",
      )
      .join("");
    expect(parseDesign(raw)).toEqual(defaultDesign);
    expect(() => parseDesign(raw.slice(0, -8))).toThrow();
    expect(() => parseDesign(raw + "<yiyu-name>重复</yiyu-name>")).toThrow();
  });
  it("内置外框与内景随草稿、发布、导出、回退及备份绑定，旧包仍可读取", async () => {
    await init();
    await init("b");
    const original = await S.getSpace("a");
    const item = await leave(1);
    const yellow = builtinDesign("yellow");
    expect(yellow.css).toContain("#fff8e9");
    expect(importDesign(portableDesign(yellow))).toEqual(yellow);
    expect(frameTheme(importDesign(portableDesign(defaultDesign)).frameTheme)).toBe("green");
    expect(frameTheme("arbitrary css")).toBe("green");
    const draft = await S.saveDraft("a", yellow);
    expect((await S.getSpace("a")).version!.design.frameTheme).toBeUndefined();
    await S.publish("a", original.space!.revision, draft.at);
    expect((await S.getSpace("a")).version!.design.frameTheme).toBe("yellow");
    expect((await S.getSpace("b")).version!.design.frameTheme).toBeUndefined();
    const db = await openDB(), rows = await exportBackup(db);
    validateBackup(rows);
    expect(rows.some(r => r.kind === "version" && r.charId === "a" && r.design.frameTheme === "yellow")).toBe(true);
    const blue = builtinDesign("blue");
    expect(blue.css).toContain("#eef7ff");
    expect(importDesign(portableDesign(blue))).toEqual(blue);
    await S.rollback("a", original.version!.id, (await S.getSpace("a")).space!.revision);
    expect(frameTheme((await S.getSpace("a")).version!.design.frameTheme)).toBe("green");
    expect((await S.list("a")).items[0].id).toBe(item.id);
  });
  it("完整与流式文字备份保留代码、内容、收藏、版本和调用额度", async () => {
    await init();
    const i = await leave(1);
    await S.favorite("a", i.id, true);
    await S.reserveCall("a", "2026-12-09", "m");
    const db = await openDB(),
      rows = await exportBackup(db);
    validateBackup(rows);
    await restoreBackup(db, []);
    await restoreBackup(db, rows);
    expect((await S.list("a", { view: "favorites" })).items).toHaveLength(1);
    expect((await S.recentCalls("a"))[0].status).toBe("failed");
    const zip = new JSZip(),
      stores = await streamBackup(db, zip as unknown as ZipFileWriter);
    await writeV2Backup(
      zip as unknown as ZipFileWriter,
      { version: 3, timestamp: Date.now() },
      {
        mode: "text_only",
        createdAt: Date.now(),
        assetCount: 0,
        prewrittenStores: stores,
      },
    );
    const restored = await assembleV2Backup(
      zip as unknown as ZipFileReader,
      JSON.parse(await zip.file("manifest.json")!.async("string")),
    );
    expect(restored.yiyuRecords).toEqual(await exportBackup(db));
    const bad = structuredClone(rows) as any[];
    bad.find((r) => r.kind === "favorite").charId = "b";
    expect(() => validateBackup(bad)).toThrow();
  });
  it("受控沙盒不提供数据库、模型、事件及写入能力", () => {
    const doc = buildDocument(defaultDesign, "safe");
    expect(YIYU_SANDBOX).toBe("allow-scripts");
    expect(doc).toContain("connect-src 'none'");
    expect(doc).not.toContain("allow-same-origin");
    expect(readRpc({ id: "1", method: "generate", args: [] })).toBeUndefined();
    expect(readRpc({ id: "2", method: "saveState", args: [] })).toBeUndefined();
    expect(
      readRpc({ id: "3", method: "openItem", args: ["id"] }),
    ).toBeDefined();
  });
});

it("清空其他美化只保留当前及草稿，拒绝过期代次，不触碰内容收藏与其他角色",async()=>{
  await init("a");await init("b");
  const first=(await S.getSpace("a")).version!;
  const next=await S.saveDraft("a",{...defaultDesign,name:"第二版"});
  await S.publish("a",(await S.getSpace("a")).space!.revision,next.at);
  const draft=await S.saveDraft("a",{...defaultDesign,name:"未发布"});
  const i=await leave(999);await S.favorite("a",i.id,true);
  const sp=(await S.getSpace("a")).space!;
  await expect(S.clearVersions("a","stale",sp.revision)).rejects.toThrow();
  await S.clearVersions("a",sp.generation,sp.revision);
  expect((await S.versionPage("a")).versions.map(v=>v.id)).toEqual([sp.current]);
  expect((await S.getSpace("a")).draft?.at).toBe(draft.at);
  expect((await S.versionPage("b")).versions).toHaveLength(1);
  expect((await S.list("a",{view:"favorites"})).items[0].id).toBe(i.id);
  await expect(S.rollback("a",first.id,(await S.getSpace("a")).space!.revision)).rejects.toThrow();
});
it("清空活动调用管理展示保留额度、活动幂等、通知与备份，后续记录继续出现",async()=>{
  await init("a");await init("b");
  const {perform,pendingNotices}=await import("../features/yiyu/activities");
  const {getScheduleDateKey}=await import("./scheduleTime");
  const day=getScheduleDateKey((await DB.getCharacter("a"))!);
  const sp=(await S.getSpace("a")).space!;
  await S.setLimit("a",1);await S.setSpaceLimits("a",{dailyActivityLimit:1});
  const i=await leave(1000);
  const read={action:"read",ids:[i.id]};await perform("a",read,"read-clear",sp.generation);
  const call=await S.reserveCall("a",day,"m",sp.generation);
  await S.reserveCall("b",day,"other");
  await S.clearActivityRecords("a",sp.generation);
  await S.finishCall("a",call.id,"success");
  expect(await S.recentCalls("a")).toEqual([]);expect(await S.recentActivities("a")).toEqual([]);
  expect(await S.recentCalls("b")).toHaveLength(1);
  expect((await pendingNotices()).some(n=>n.charId==="a")).toBe(true);
  expect((await perform("a",read,"read-clear",sp.generation)).replayed).toBe(true);
  await expect(S.reserveCall("a",day,"m")).rejects.toThrow("额度");
  await expect(perform("a",{action:"browse"},"fresh",sp.generation)).rejects.toThrow("额度");
  const backup=await exportBackup(await openDB());expect(validateBackup(backup).some(r=>r.kind==="space"&&r.charId==="a"&&r.recordsClearedAt!==undefined)).toBe(true);
  await S.setLimit("a",2);const later=await S.reserveCall("a",day,"new");
  const cutoff=(await S.getSpace("a")).space!.recordsClearedAt!;
  await S.transact("a",true,async s=>{s.put({...later,at:cutoff+1});});
  expect((await S.recentCalls("a")).map(c=>c.id)).toEqual([later.id]);
});

it("自定义整理柜代码随版本及备份保存，不限预设，拒绝半份或临时资源",async()=>{
  const art={css:".cloud{border-radius:60%}",js:"function renderObject(i,c){return document.createElement('div')} function renderDetail(i,c){return document.createElement('div')}"};
  const d={...defaultDesign,cabinetArt:art};
  expect(importDesign(portableDesign(d)).cabinetArt).toEqual(art);
  const raw=["name","description","html","css","js"].map(k=>"<yiyu-"+k+">"+defaultDesign[k as keyof typeof defaultDesign]+"</yiyu-"+k+">").join("");
  expect(parseDesign(raw+"<yiyu-cabinet-css>"+art.css+"</yiyu-cabinet-css><yiyu-cabinet-js>"+art.js+"</yiyu-cabinet-js>").cabinetArt).toEqual(art);
  expect(()=>parseDesign(raw+"<yiyu-cabinet-css>x</yiyu-cabinet-css>")).toThrow();
  expect(()=>portableDesign({...d,cabinetArt:{...art,css:"blob:private"}})).toThrow();
  await init();
  const v=await S.saveDraft("a",d);await S.publish("a",(await S.getSpace("a")).space!.revision,v.at);
  expect((await S.getSpace("a")).version!.design.cabinetArt).toEqual(art);
  expect(validateBackup(await exportBackup(await openDB())).some(r=>r.kind==="version"&&r.design.cabinetArt?.css===art.css)).toBe(true);
});

it("可信渲染器完整脚本可解析，避免raw资源绕过构建语法检查",()=>{
  expect(()=>new Function(rendererSource)).not.toThrow();
});

it("普通文字不重复展示正文开头的标题；非文字及独立标题保留",async()=>{
 const {readableTitle}=await import("../features/yiyu/presentation");
 expect(readableTitle({type:"text",title:"早上。她说…",text:"早上。她说今天下雪了。"})).toBe("");
 expect(readableTitle({type:"text",title:"今天",text:"早上。她说今天下雪了。"})).toBe("今天");
 expect(readableTitle({type:"music",title:"歌曲",text:"歌曲很好听"})).toBe("歌曲");
});
it("字体只按设计的明确本地别名加载，CSP与沙盒权限不扩大",async()=>{
 const {yiyuFontFamilies}=await import("../features/yiyu/fonts");
 expect(yiyuFontFamilies({...defaultDesign,css:"font-family:YiyuCasual; color:red;"})).toEqual(["YiyuCasual"]);
 expect(yiyuFontFamilies({...defaultDesign,css:"font-family:random;"})).toEqual([]);
 expect(yiyuFontFamilies({...defaultDesign,css:"YiyuRounded YiyuCasual YiyuRounded"})).toEqual(["YiyuRounded","YiyuCasual"]);
 expect(buildDocument(defaultDesign,"test")).toContain("font-src 'none'");
 expect(YIYU_SANDBOX).toBe("allow-scripts");
});
