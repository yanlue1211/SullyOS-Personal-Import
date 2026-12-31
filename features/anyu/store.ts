import { resolveCharTimeZone } from "../../utils/timezone";
import type { CharacterProfile } from "../../types";
import {incidentHint} from "./management";
import {card, applyActions, silent, visit, milestone} from "./actions";
import {validAction} from "./protocol";
import {type sleepGap} from "./sleep";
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
export {card} from "./actions";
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
        const automatic=!!(e.source || e.remoteId) && !e.report && !e.notes.length;
        const hidden=automatic && silent(e);
        if(!automatic || visit(e) || milestone(e))texts.push(content);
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
        if(hidden){
          if(!--pending)save();
          continue;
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
          (e) => (e.source || e.remoteId) && !e.report && ["复查", "就诊"].includes(e.label),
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
  char?: Partial<Pick<CharacterProfile, "systemPrompt" | "customTimezoneEnabled" | "customTimezone" | "dateTimeAwarenessEnabled" | "timeAwarenessEnabled">>,
  omit?: number | number[],
  actions = true,
  offline = false,
  sceneText = "",
) {
  try {
    const b = Array.isArray(omit) ? await read(id) : await current(id);
    if (!b.enabled) return "";
    if (omit)
      for (const e of b.events.filter((e) => Array.isArray(omit) ? !!e.source && omit.includes(e.source) : e.source === omit).reverse())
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
    const aware = offline ? char?.dateTimeAwarenessEnabled : char?.timeAwarenessEnabled;
    const main = context(b, actions, !char || aware === false ? null : resolveCharTimeZone(char));
    if (!main) return actions && b.auto ? incidentHint : main;
    const recent = b.events
      .filter(
        (e) => !e.incident && (e.source || e.remoteId) && !b.cases.some((c) => c.id === e.cid && routine(c)),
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
  gap?: ReturnType<typeof sleepGap>,
) {
  const actions=Array.isArray(action)?action.slice():action?[action]:[];
  if(!gap && !actions.length)return;
  const b=await read(id);
  const updates=applyActions(b,actions,source,Date.now(),gap);
  if(updates.length)await write(b,updates);
}

export async function canUseCloudCare(){
  const {ActiveMsgStore}=await import("../../utils/activeMsgStore");
  const {compareBundleVersions}=await import("../../utils/amsgBundleVersion");
  const version=(await ActiveMsgStore.getGlobalConfig()).workerBundleVersion;
  return typeof version==="string" && (compareBundleVersions(version,"2026-12-29")??-1)>=0;
}

// Only a compact status goes in the scheduled snapshot, never reports or notes.
export async function scheduledCare(id:string,tz:string) {
  const b=await read(id);
  if(!b.enabled || !b.auto)return;
  const text=context(b,true,tz);
  if(!text)return;
  const due=b.cases.filter(c=>!routine(c) && !c.paused && c.next && (c.mode==="自主" || c.accompany))
    .map(c=>c.name+" "+c.plan+" "+new Date(c.next).toLocaleString("zh-CN",{timeZone:tz})+
      (c.accompany?" 等用户陪同，不可自行完成":" 到期后自行决定")).join("；");
  const recent=b.events.filter(e=>!e.incident).slice(-5).map(e=>e.label+" "+(e.category||e.detail.slice(0,46))).join("；");
  return text+"\n快照中的时间以角色当地为准，按执行时钟核对，不提前结算。"+due+
    "。已记过："+recent+"。是否联系用户和是否行动分开。即使不发消息也可只返回安愈标签，不要为了记账发言。无人陪同，禁止代替用户出席。";
}

export async function receiveCare(payload:unknown) {
  const x=payload as {charId:string;id:string;at:number;actions:Record<string,string>[];v:number};
  if(x.v!==1 || typeof x.charId!=="string" || typeof x.id!=="string" || !x.id || x.id.length>400 ||
     !Number.isSafeInteger(x.at) || x.at>Date.now()+300000 || !Array.isArray(x.actions))return true;
  const b=await read(x.charId);
  if(!b.enabled || !b.auto || b.receivedCare?.includes(x.id) || b.events.some(e=>e.remoteId===x.id) ||
     !await DB.getCharacter(x.charId))return true;
  const actions=x.actions.slice(0,3).filter(a=>a && validAction(a) && String(a.用户在场)!=="true" &&
    !b.cases.some(c=>c.name===a.病项 && c.accompany && ["就诊","复查","康复","治疗","取消预约","预约"].includes(a.事件)));
  const updates=applyActions(b,actions,0,x.at);
  for(const e of updates){delete e.source;e.remoteId=x.id;}
  b.receivedCare=[...(b.receivedCare||[]).slice(-511),x.id];
  await write(b,updates);
  return true;
}
