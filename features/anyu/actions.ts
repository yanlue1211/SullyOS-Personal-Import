import {pendingEvent} from "./management";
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
export function applyActions(b:Book,action:Record<string,string>[],source:number,now=Date.now(),gap?:{start:number;at:number;minutes:number}) {
  const updates:Entry[]=[];
  if (source && b.events.some((e) => e.source === source)) return updates;
  for (const a of action) {
    if(a?.事件==="突发记录"){
      const row=pendingEvent(b,a,source,now);
      if(row){ b.events.push(row); updates.push(row); }
      continue;
    }
    const e = fromAction(b, a, source,now,gap);
    if (!e) continue;

    const c = b.cases.find((c) => c.id === e.cid)!;
    if (
      c.next &&
      c.next <= now &&
      (/复查|就诊|医院/.test(c.plan)
        ? ["复查", "就诊"]
        : ["康复", "护理"]
      ).includes(e.label) &&
      (!c.accompany || (!!e.companion && !/独自|自己|无人/.test(e.companion)))
    ) {
      e.formerly = c.next;
      e.accompanied = c.accompany;
      c.next = now + c.interval * 86400000;
      c.accompany = false;
    }
    b.events.push(e);
    updates.push(e);
  }
  return updates;
}

export const visit = (e:Entry) => ["就诊","复查"].includes(e.label);
export const milestone = (e:Entry) => !!e.milestones?.length || e.label==="动作达成";
export function silent(e:Entry){
  if(e.incident)return true;
  if(milestone(e) || e.report)return false;
  if(e.label==="睡眠起点")return true;
  if(e.label==="休息")return !["半天休养","全天休养","集中休养"].includes(e.category||"");
  return !!e.load && Math.abs(e.delta)<0.2 && (e.fatigue||0)<20;
}
