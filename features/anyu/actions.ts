import {summary,fromAction,type Book,type Entry} from "./model";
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
export function applyActions(b:Book,action:Record<string,string>[],source:number) {
  const updates:Entry[]=[];
  if (b.events.some((e) => e.source === source)) return updates;
  for (const a of Array.isArray(action) ? action : [action]) {
    const e = fromAction(b, a, source);
    if (!e) continue;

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
  return updates;
}
