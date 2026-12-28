import { DB, openDB } from "../../utils/db";
import {
  blank,
  context,
  fromAction,
  tick,
  summary,
  type Book,
  type Entry,
} from "./model";
import { key } from "./rollback";
export async function read(id: string): Promise<Book> {
  const raw = await DB.getAsset(key(id));
  if (!raw) return blank(id);
  const b = JSON.parse(raw);
  if (b.charId !== id || !Array.isArray(b.events) || !Array.isArray(b.cases))
    throw Error("健康档案格式异常，已停止写入");
  return b;
}
export function card(b: Book, e: Entry) {
  const c = b.cases.find((c) => c.id === e.cid);
  return [
    "【安愈 · " + e.label + "】" + new Date(e.at).toLocaleDateString("zh-CN"),
    e.snapshot || (c ? summary(b, c) : ""),
    e.detail,
    e.report,
    ...e.notes
      .filter((n) => n.visibility !== "私人")
      .map(
        (n) =>
          (n.visibility === "角色" ? "本人回复 · " : "家属留言 · ") + n.text,
      ),
  ]
    .filter(Boolean)
    .join("\n");
}
export async function write(b: Book, updates: Entry[] = [], removed?: Entry) {
  const db = await openDB(),
    id = b.charId;
  const out = structuredClone(b),
    texts: string[] = [];
  await new Promise<void>((ok, no) => {
    const tx = db.transaction(
        ["assets", "messages", "characters"],
        "readwrite",
      ),
      a = tx.objectStore("assets"),
      m = tx.objectStore("messages");
    tx.oncomplete = () => ok();
    tx.onabort = () => no(tx.error || Error("档案已变化，请重新打开后重试"));
    const char = tx.objectStore("characters").get(id);
    char.onsuccess = () => {
      if (!char.result) tx.abort();
    };
    const req = a.get(key(id));
    req.onsuccess = () => {
      if (
        (JSON.parse(req.result?.data || "null")?.revision ?? 0) !== b.revision
      ) {
        tx.abort();
        return;
      }
      out.revision++;
      for (const n of removed?.cards || []) {
        const r = m.get(n);
        r.onsuccess = () => {
          if (r.result?.metadata?.anyuId === removed?.id) m.delete(n);
        };
      }
      let pending = updates.length;
      const save = () => a.put({ id: key(id), data: JSON.stringify(out) });
      if (!pending) save();
      for (const update of updates) {
        const e = out.events.find((x) => x.id === update.id)!;
        const item = out.cases.find((c) => c.id === e.cid);
        if (item && !e.snapshot) e.snapshot = summary(out, item);
        const content = card(out, e);
        texts.push(content);
        if (e.source && !e.cards?.length) {
          const src = m.get(e.source);
          src.onsuccess = () => {
            const row = src.result;
            if (
              !row ||
              row.role !== "assistant" ||
              (row.charId !== id && row.metadata?.source !== "story_theater")
            ) {
              tx.abort();
              return;
            }
            m.put({ ...row, metadata: { ...row.metadata, anyuOwner: id } });
          };
        }
        const add = m.add({
          charId: id,
          type: "anyu_card",
          role: "system",
          content,
          timestamp: Date.now(),
          metadata: {
            anyuId: e.id,
            anyuSource: e.cards?.length ? undefined : e.source,
          },
        });
        add.onsuccess = () => {
          (e.cards ??= []).push(Number(add.result));
          if (!--pending) save();
        };
      }
    };
  });
  if (typeof window === "undefined") return out;
  window.dispatchEvent(
    new CustomEvent("anyu-change", {
      detail: { id, text: texts.join("\n\n") },
    }),
  );
  if (texts.length || removed)
    window.dispatchEvent(
      new CustomEvent("workroom-history-updated", { detail: { charId: id } }),
    );
  return out;
}
export async function current(id: string) {
  const b = await read(id);
  if (!b.enabled) return b;
  const n = b.events.length,
    check = b.checked;
  tick(b);
  return n !== b.events.length || check !== b.checked
    ? write(b, b.events.slice(n))
    : b;
}
export async function prompt(
  id: string,
  char?: { systemPrompt?: string },
  omit?: number,
  actions = true,
) {
  try {
    const b = await current(id);
    if (!b.enabled) return "";
    if (omit) b.events = b.events.filter((e) => e.source !== omit);
    if (char)
      for (const c of b.cases)
        if (c.original && char.systemPrompt?.includes(c.original))
          char.systemPrompt = char.systemPrompt.replace(c.original, () =>
            summary(b, c),
          );
    return context(b, actions);
  } catch (err) {
    console.warn("安愈读取失败", err);
    return "";
  }
}
export async function record(
  id: string,
  action: Parameters<typeof fromAction>[1],
  source: number,
) {
  if (!action) return;
  const b = await read(id),
    e = fromAction(b, action, source);
  if (!e) return;
  const c = b.cases.find((c) => c.id === e.cid)!;
  if (
    c.next &&
    c.next <= Date.now() &&
    ["康复", "复查", "护理"].includes(e.label)
  ) {
    e.formerly = c.next;
    e.accompanied = c.accompany;
    c.next = Date.now() + c.interval * 86400000;
    c.accompany = false;
  }
  b.events.push(e);
  await write(b, [e]);
}
