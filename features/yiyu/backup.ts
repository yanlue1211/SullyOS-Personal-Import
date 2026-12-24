import {validPerformance} from "./performance";
import {
  YIYU_STORE as TABLE,
  result,
  complete,
  readDesign,
  validDecoration,
  TYPES,
  validMusicReference,
  validResponses,
  type Row,
  type Space,
} from "./schema";
import {validGuide} from "./guide";
import { validDoodle,validDrawingCaption } from "./doodle";
import {
  createV2ArrayFieldWriter,
  type ZipFileWriter,
  type BackupManifest,
} from "../../utils/backupFormat";
export function validateBackup(value: unknown): Row[] {
  if (!Array.isArray(value)) throw Error("一隅备份格式无效");
  const ids = new Set<string>(),
    spaces = new Map<string, Space>();
  for (const r of value) {
    if (
      !r ||
      typeof r.id !== "string" ||
      !r.id ||
      r.id.length > 1000 ||
      ids.has(r.id) ||
      typeof r.charId !== "string" ||
      !r.charId ||
      r.charId.length > 200 ||
      !Number.isFinite(r.at) ||
      r.at < 0
    )
      throw Error("一隅记录无效");
    if(r.singingPending!==undefined&&(r.kind!=="item"||r.author!=="char"||typeof r.singingPending!=="string"||!/^[a-f0-9-]{36}$/.test(r.singingPending)))throw Error("演唱提交标记无效");
    if(r.singingTask!==undefined&&(!["space","item"].includes(r.kind)||typeof r.singingTask!=="string"||!/^[a-zA-Z0-9_-]{1,80}$/.test(r.singingTask)))throw Error("清唱任务编号无效");
    if(r.score!==undefined&&(r.kind!=="item"||r.type!=="singing"||r.author!=="char"||!validGuide(r.score)))throw Error("清唱旋律无效");
    ids.add(r.id);
    if (r.kind === "space") {
      const b=r.background,p=b?.pending;
      if(b!==undefined&&(!b||typeof b.source!=="string"||!/^[a-f0-9]{64}$/.test(b.source)||
        !Number.isSafeInteger(b.owner)||b.owner<0||typeof b.zone!=="string"||!b.zone||
        (p!==undefined&&(!p||!/^booking:[a-f0-9]{64}$/.test(p.call)||!Number.isSafeInteger(p.due)||
          !/^\d{4}-\d{2}-\d{2}$/.test(p.day)||!/^[a-f0-9-]{36}$/i.test(p.id)))))throw Error("后台预约记录无效");
      if (
        r.id !== "space:" + r.charId ||
        typeof r.generation !== "string" ||
        !r.generation ||
        !Number.isSafeInteger(r.revision) ||
        r.revision < 1 ||
        typeof r.enabled !== "boolean" ||
        (r.current !== null && typeof r.current !== "string") ||
        !Number.isInteger(r.displayLimit) ||
        r.displayLimit < 1 ||
        r.displayLimit > 100 ||
        !Number.isInteger(r.pinLimit) ||
        r.pinLimit < 1 ||
        r.pinLimit > 50
      )
        throw Error("一隅设置无效");
      if(r.decoration!==undefined&&!validDecoration(r.decoration))throw Error("一隅装修断点无效");
      if (
        r.dailyLlmLimit !== undefined &&
        (!Number.isSafeInteger(r.dailyLlmLimit) ||
          r.dailyLlmLimit < 0 ||
          r.dailyLlmLimit > 100)
      )
        throw Error("一隅调用额度无效");
      if (
        r.dailyActivityLimit !== undefined &&
        (!Number.isSafeInteger(r.dailyActivityLimit) ||
          r.dailyActivityLimit < 0 ||
          r.dailyActivityLimit > 200)
      )
        throw Error("一隅活动额度无效");
      if (r.recordsClearedAt !== undefined && (!Number.isSafeInteger(r.recordsClearedAt) || r.recordsClearedAt < 0)) throw Error("一隅记录清空时间无效");
      spaces.set(r.charId, r);
    } else if (r.kind === "version" || r.kind === "draft") {
      readDesign(r.design);
      if (
        r.startupReport &&
        (!Number.isFinite(r.startupReport.at) ||
          !Array.isArray(r.startupReport.errors) ||
          r.startupReport.errors.length > 20 ||
          r.startupReport.errors.some(
            (v: unknown) => typeof v !== "string" || v.length > 2000,
          ) ||
          typeof r.startupReport.notes !== "string" ||
          r.startupReport.notes.length > 2000)
      )
        throw Error("一隅启动观察记录无效");
      if (r.kind === "draft" && r.id !== "draft:" + r.charId)
        throw Error("一隅草稿无效");
    } else if (r.kind === "item") {
      if (
        (r.revisions !== undefined && (r.author!=="char" || !Array.isArray(r.revisions) || r.revisions.length>20 ||
          r.revisions.some((v:any)=>!v||!Number.isSafeInteger(v.at)||typeof v.text!=="string"||v.text.length>16000||
            (v.drawing!==undefined&&(r.type!=="doodle"||!validDoodle(v.drawing)))||
            (v.caption!==undefined&&(!v.drawing||!validDrawingCaption(v.caption)))))) ||
        (r.responses !== undefined && !validResponses(r.responses)) ||
        (r.editedAt !== undefined && (!Number.isFinite(r.editedAt) || r.editedAt < 0)) ||
        (r.wasPinned !== undefined && typeof r.wasPinned !== "boolean") ||
        (r.discoveredAt !== undefined &&
          (!Number.isFinite(r.discoveredAt) || r.discoveredAt < 0)) ||
        (r.charCollected !== undefined &&
          typeof r.charCollected !== "boolean") ||
        (r.performance!==undefined&&(!r.music||r.author!=="char"||!validPerformance(r.performance))) ||
        (r.music !== undefined && (r.type !== "music" || !validMusicReference(r.music))) ||
        (r.drawing !== undefined && (r.type !== "doodle" || !validDoodle(r.drawing) || (r.author==="user"&&!Array.isArray(r.drawing)))) ||
        (r.caption!==undefined&&(r.type!=="doodle"||r.author!=="char"||!r.drawing||!validDrawingCaption(r.caption))) ||
        !TYPES.includes(r.type) ||
        !["user", "char"].includes(r.author) ||
        typeof r.text !== "string" ||
        r.text.length > 16000 ||
        typeof r.title !== "string" ||
        r.title.length > 300 ||
        r.shelf !== (r.archived ? "history" : "current") ||
        typeof r.pinned !== "boolean" ||
        typeof r.archived !== "boolean" ||
        (r.pinned && r.archived) ||
        typeof r.requestId !== "string" ||
        !r.requestId ||
        r.requestId.length > 100
      )
        throw Error("一隅内容无效");
    } else if (r.kind === "activity") {
      if (
        typeof r.generation !== "string" ||
        typeof r.activityDay !== "string" ||
        !/^\d{4}-\d{2}-\d{2}$/.test(r.activityDay) ||
        ![
          "leave",
          "musicDecision", "revise",
          "respond",
          "browse",
          "read",
          "pin",
          "unpin",
          "archive",
          "display",
          "collect",
          "uncollect",
        ].includes(r.action) ||
        typeof r.text !== "string" ||
        r.text.length > 100000 ||
        (r.notice !== undefined &&
          !["pending", "dismissed"].includes(r.notice)) ||
        !r.result ||
        typeof r.result !== "object"
      )
        throw Error("一隅活动记录无效");
    } else if (r.kind === "call") {
      if (
        typeof r.day !== "string" ||
        !/^\d{4}-\d{2}-\d{2}$/.test(r.day) ||
        !["reserved", "success", "failed"].includes(r.status) ||
        typeof r.model !== "string" ||
        (r.manualDecoration!==undefined&&r.manualDecoration!==true) ||
        (r.decorationStage!==undefined&&(r.manualDecoration!==true||typeof r.decorationStage!=="string"||r.decorationStage.length>80)) ||
        (r.requestBytes!==undefined&&(!Number.isSafeInteger(r.requestBytes)||r.requestBytes<0||r.requestBytes>2*1024*1024)) ||
        (r.requestMessages!==undefined&&(!Number.isSafeInteger(r.requestMessages)||r.requestMessages<0)) ||
        (r.error !== undefined && typeof r.error !== "string")
      )
        throw Error("一隅调用记录无效");
    } else if (r.kind === "favorite") {
      if (r.id !== "favorite:" + r.itemId) throw Error("一隅收藏无效");
    } else throw Error("未知的一隅记录类型");
  }
  const records = new Map(value.map((r) => [r.id, r]));
  for (const r of value) {
    if (!spaces.has(r.charId)) throw Error("一隅记录缺少空间");
    if (r.kind === "space" && r.current) {
      const v = records.get(r.current);
      if (v?.kind !== "version" || v.charId !== r.charId)
        throw Error("一隅正式美化引用无效");
    }
    if (r.kind === "space" && r.enabled && !r.current)
      throw Error("未初始化空间不能启动");
    if (r.kind === "favorite") {
      const i = records.get(r.itemId);
      if (i?.kind !== "item" || i.charId !== r.charId)
        throw Error("一隅收藏引用无效");
    }
  }
  return value;
}
export async function exportBackup(db: IDBDatabase) {
  const tx = db.transaction(TABLE),
    done = complete(tx);
  const rows = await result<Row[]>(tx.objectStore(TABLE).getAll());
  await done;
  return rows;
}
export async function restoreBackup(db: IDBDatabase, rows: Row[]) {
  validateBackup(rows);
  const tx = db.transaction(TABLE, "readwrite"),
    done = complete(tx);
  void done.catch(() => {});
  try {
    const s = tx.objectStore(TABLE);
    s.clear();
    for (const r of rows)
      s.put(
        r.kind === "call" && r.status === "reserved"
          ? {
              ...r,
              status: "failed",
              error: "备份恢复后结束旧请求，不自动重试",
            }
          : r.kind==="space"&&r.decoration
            ? {...r,decoration:{...r.decoration,id:crypto.randomUUID(),active:undefined}}
            : r,
      );
    await done;
  } catch (e) {
    try {
      tx.abort();
    } catch {}
    await done.catch(() => {});
    throw e;
  }
}
export async function streamBackup(
  db: IDBDatabase,
  zip: ZipFileWriter,
  onSerialized?: (json: string) => void,
  onOwner?: (id: string) => void,
): Promise<BackupManifest["stores"]> {
  const writer = createV2ArrayFieldWriter(zip, "yiyuRecords", { onSerialized }),
    tx = db.transaction(TABLE),
    done = complete(tx),
    r = tx.objectStore(TABLE).openCursor();
  let error: unknown;
  r.onsuccess = () => {
    const c = r.result;
    if (!c) return;
    try {
      if (c.value.kind === "space") onOwner?.(c.value.charId);
      writer.appendSync([c.value]);
      c.continue();
    } catch (e) {
      error = e;
      tx.abort();
    }
  };
  try {
    await done;
  } catch (e) {
    throw error || e;
  }
  return { yiyuRecords: await writer.finish() };
}
