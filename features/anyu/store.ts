import { routine } from "./rhythm";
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
import { undo, key } from "./rollback";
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
    e.delta && Math.abs(e.delta) <= 10
      ? "恢复 " + (e.delta > 0 ? "+" : "") + e.delta + " 个百分点"
      : "",
    e.companion && "陪同 · " + e.companion,
    ...(e.milestones || []).map((m) => m.label + " · " + m.goal),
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
export async function write(
  b: Book,
  updates: Entry[] = [],
  removed?: Entry | Entry[],
  quiet = false,
) {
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
      out.rhythmFrom ??= Date.now();
      out.revision++;
      for (const row of Array.isArray(removed)
        ? removed
        : removed
          ? [removed]
          : [])
        for (const n of row.cards || []) {
          const r = m.get(n);
          r.onsuccess = () => {
            if (r.result?.metadata?.anyuId === row.id) m.delete(n);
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
            anyuSource: e.source,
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
      detail: {
        id,
        text: quiet ? "" : texts.join("\n\n"),
        visit: updates.find(
          (e) => e.source && !e.report && ["复查", "就诊"].includes(e.label),
        )?.id,
      },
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
  const first = !b.rhythmFrom;
  b.rhythmFrom ??= Date.now();
  tick(b);
  return first || n !== b.events.length || check !== b.checked
    ? write(b, b.events.slice(n), undefined, true)
    : b;
}
export async function prompt(
  id: string,
  char?: { systemPrompt?: string },
  omit?: number,
  actions = true,
  offline = false,
  sceneText = "",
) {
  try {
    const b = await current(id);
    if (!b.enabled) return "";
    if (omit)
      for (const e of b.events.filter((e) => e.source === omit).reverse())
        undo(b, e.id);
    if (char)
      for (const c of b.cases)
        if (
          !routine(c) &&
          c.original &&
          char.systemPrompt?.includes(c.original)
        )
          char.systemPrompt = char.systemPrompt.replace(c.original, () =>
            summary(b, c),
          );
    const main = context(b, actions);
    if (!main) return main;
    const recent = b.events
      .filter(
        (e) => e.source && !b.cases.some((c) => c.id === e.cid && routine(c)),
      )
      .slice(-3)
      .map((e) => e.label + " · " + e.detail.slice(0, 80))
      .join("；");
    const carry = main + (recent ? "\n已记过，不重复结算：" + recent : "");
    if (!offline) return carry;
    const reviewing =
      /检查|复查|医院|病历|报告|医生|诊断|就诊|批注|上次.*伤/.test(sceneText);
    const history = b.events
      .filter((e) => ["复查", "就诊", "陪同复查", "自主就诊"].includes(e.label))
      .sort((a, z) => z.at - a.at)
      .filter((e) => reviewing || Date.now() - e.at < 30 * 60000)
      .slice(0, reviewing ? 3 : 1)
      .map((e, i) =>
        [
          new Date(e.at).toLocaleDateString(),
          b.cases.find((c) => c.id === e.cid)?.name,
          e.detail,
          e.delta && Math.abs(e.delta) <= 10
            ? "恢复 " + (e.delta > 0 ? "+" : "") + e.delta + " 个百分点"
            : "",
          e.companion,
          e.report?.slice(0, i ? 450 : 4500),
          ...e.notes
            .filter((n) => ["重要", "公开"].includes(n.visibility))
            .slice(-6)
            .map((n) => n.text.slice(0, 300)),
        ]
          .filter(Boolean)
          .join(" · "),
      );
    return (
      carry +
      "仅在检查完成时记录，候诊或计划不结算，不提前编造检查结果。结合实际陪同情况区分知情人，不泄露内心或未公开的病历。" +
      (history.length
        ? "近期就诊资料（只作史实，不重复执行）" + history.join("\n")
        : "")
    );
  } catch (err) {
    console.warn("安愈读取失败", err);
    return "";
  }
}
export async function record(
  id: string,
  action: Parameters<typeof fromAction>[1] | Record<string, string>[],
  source: number,
) {
  if (!action || (Array.isArray(action) && !action.length)) return;
  const b = await read(id),
    updates: Entry[] = [];
  if (b.events.some((e) => e.source === source)) return;
  for (const a of Array.isArray(action) ? action : [action]) {
    const e = fromAction(b, a, source);
    if (!e) continue;
    if (e.load && updates.some((v) => v.load && v.detail === e.detail))
      continue;
    const c = b.cases.find((c) => c.id === e.cid)!;
    if (
      c.next &&
      c.next <= Date.now() &&
      (/复查|就诊|医院/.test(c.plan)
        ? ["复查", "就诊"]
        : ["康复", "护理"]
      ).includes(e.label) &&
      (!c.accompany || (!!e.companion && !/独自|自己|无人/.test(e.companion)))
    ) {
      e.formerly = c.next;
      e.accompanied = c.accompany;
      c.next = Date.now() + c.interval * 86400000;
      c.accompany = false;
    }
    b.events.push(e);
    updates.push(e);
  }
  if (updates.length)
    await write(
      b,
      updates,
      undefined,
      !updates.some((e) => ["就诊", "复查"].includes(e.label)),
    );
}
