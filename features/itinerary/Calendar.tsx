import {birthdayOf} from "./birthdays";
import React, { useEffect, useRef, useState } from "react";
import ChatAvatarImage from "../../components/chat/ChatAvatarImage";
import { useOS } from "../../context/OSContext";
import {
  check,
  clock,
  conflicts, ordinaryRates, workNotice, correctWorkNotice, transfers, unknownTime, kindLabel, seesEntry, followsSource, projectWork, monthReset,
  day,
  occurs,
  team,
  travels,
  unique,
  valid,
  type Entry,
  type Plan,
} from "./model";
import { readPlan, savePlan } from "./store";
import { calendarMonth, festivalPosts } from "./festivalPosts";
import { shootBounds,performanceOf,planPreparations,reconcilePreparations,preserveEditedPreparation,cancelledPreparations } from "./performances";
import { supplementSongs, type Release } from "./plan";
import { importMonth } from "./import";
const card = "p-3 rounded-2xl bg-white border border-stone-200 space-y-2";
const btn =
  "rounded-xl bg-stone-100 px-3 py-2 text-xs font-bold disabled:opacity-40";
const gold = btn + " !bg-amber-300";
const input =
  "block w-full min-w-0 box-border rounded-xl bg-stone-100 p-2 text-sm";
const toggle = (ids: string[], id: string) =>
  ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id];
export default function Calendar({ date }: { date: string }) {
  const { characters, apiPresets, apiConfig, userProfile, addToast } = useOS();
  const [p, set] = useState<Plan>(),
    [d, select] = useState(date || clock().slice(0, 10)),
    [filter, filterBy] = useState<string[]>([]);
  const [type, kind] = useState("全部"),
    [monthView, monthMode] = useState(!date),
    [reset, confirmReset] = useState(false),
    [resetCross,setResetCross]=useState(false),
    [editing, edit] = useState<Entry>(),
    [raw, text] = useState(""),
    [preset, pick] = useState("");
  const [songName,nameSong]=useState(""),[releaseDate,dateSong]=useState(""),
    [singers,chooseSingers]=useState<string[]>([]),[songNotes,annotate]=useState("");
  const [batch, preview] = useState<Entry[]>(),
    [info, describe] = useState(""),
    [batchMonthly,setBatchMonthly]=useState(true),
    [summary,summarize]=useState(""),
    [busy, lock] = useState(false),
    [problem, error] = useState("");
  const abort = useRef<AbortController | null>(null);
  const month = d.slice(0, 7),
    role = (id: string) =>
      characters.find((c) => c.id === id)?.name || "已移除成员";
  useEffect(() => {
    let stop = false;
    readPlan()
      .then((plan) => {
        if (!plan.rev)
          plan.members = team.flatMap((name) => {
            const matches = characters.filter((c) => c.name.trim() === name);
            return matches.length === 1 ? [matches[0].id] : [];
          });
        if (!stop) set(plan);
      })
      .catch(() => error("无法读取行程，请重新打开"));
    return () => {
      stop = true;
      abort.current?.abort();
    };
  }, []);
  useEffect(() => {
    if (date) {select(date);monthMode(false);}
  }, [date]);
  const editor = useRef<HTMLFieldSetElement>(null);
  useEffect(() => {
    if (editing) editor.current?.scrollIntoView?.({ block: "start" });
  }, [editing?.id]);
  if (!p) return <p>{problem || "正在读取行程…"}</p>;
  const plan = p;
  const limits={...p.limits,...(p.ordinaryLimits||ordinaryRates)};
  const list = batch
    ? [
        ...p.entries,
        ...unique([...p.entries, ...batch]).filter((e) => batch.includes(e)),
      ]
    : p.entries;
  const roster = characters.filter((c) => p.members.includes(c.id));
  const followers = characters.filter(c=>!!followsSource(p,c.id));
  const people = [...roster,...followers];
  const viewed = [...new Set(filter)];
  const projected = list.map(e=>projectWork(p,e,viewed));
  const applicable = (e:Entry)=>projectWork(p,e,viewed);
  const changeMonth = (n:number) => {
    const [y,m]=month.split("-").map(Number);
    select(new Date(Date.UTC(y,m-1+n,1)).toISOString().slice(0,10));
    monthMode(true); confirmReset(false);setResetCross(false);
  };
  const dates = Array.from({length:31},(_,i)=>day(month+"-01",i)).filter(x=>x.startsWith(month));
  const monthEntries = list.filter(e=>day(e.start)<=dates.at(-1)! && day(e.end)>=dates[0]);
  const resetInfo=monthReset(p,month);
  const finalReset=monthReset(p,month,resetCross);
  const noticeCorrection=correctWorkNotice(p,month);
  const resetCancelled=cancelledPreparations(finalReset.plan).length;
  const timeText=(e:Entry)=>e.kind==="播出" && e.festivalDate && unknownTime(e) ? day(e.start)+" · 当天各自安排" : unknownTime(e) ? day(e.start)+(day(e.end)!==day(e.start)?" ～ "+day(e.end):"")+" · 时间待定"
    : e.start.replace("T"," ")+" ～ "+(day(e.end)===day(e.start)?e.end.slice(11):e.end.replace("T"," "));
  const badge=(c:typeof characters[number]) => c.avatar && /^(https?:|data:|blob:|blobref:|assets\/)/.test(c.avatar)
    ? <ChatAvatarImage value={c.avatar} alt="" className="w-6 h-6 rounded-full object-cover bg-amber-100"/>
    : <span className="flex items-center justify-center w-6 h-6 rounded-full bg-amber-100 text-[11px] text-stone-700">{c.avatar||c.name.slice(0,1)}</span>;
  const setRoster=(ids:string[])=>{
    const follows=Object.fromEntries(Object.entries(p.follows||{}).filter(([id,source])=>!ids.includes(id)&&ids.includes(source)));
    if(filter.some(id=>!ids.includes(id)&&!follows[id]))filterBy([]);
    set({...p,members:ids,follows});
  };
  const visible = list.filter(
    (e) =>
      ((!filter.length && (!p.members.length || e.members.some(id=>p.members.includes(id)))) || filter.some((id) => seesEntry(p,e,id))) &&
      (type === "全部" || type === e.kind || (type==="工作" && e.kind==="模拟")),
  );
  const today = visible
    .filter((e) => occurs(e, d))
    .sort((a, b) => a.start.localeCompare(b.start));
  async function commit(next: Plan, message="") {
    if (busy) return;
    lock(true);
    error("");
    try {
      set(
        await savePlan({
          ...next,
          names: Object.fromEntries(
            characters
              .filter(
                (c) =>
                  next.members.includes(c.id) || !!followsSource(next,c.id) ||
                  next.entries.some((e) => e.members.includes(c.id)),
              )
              .map((c) => [c.id, c.name]),
          ),
        }),
      );
      edit(undefined);
      preview(undefined);
      describe("");
      summarize(message);
      addToast("行程已保存", "success");
    } catch (e) {
      error(String(e));
      addToast("未保存，请检查行程或重新打开", "error");
    } finally {
      lock(false);
    }
  }
  function add() {
    edit({
      id: crypto.randomUUID(),
      members: filter.length ? filter : plan.members,
      title: "",
      kind: filter.some(id=>!!followsSource(p,id)) ? "私人" : "工作",
      place: "北京",
      state: "确定",
      notice: filter.some(id=>!!followsSource(p,id))?clock():workNotice(d+"T10:00"),
      start: d + "T10:00",
      end: d + "T12:00",
    });
  }
  function previewSongs(releases:Release[],notes:string[]=[]){
    const out=supplementSongs(month,plan,releases);
    setBatchMonthly(false);
    preview(out.entries);
    describe(["只补新歌宣传，不重排其他工作",...notes,
      ...releases.map(r=>r.date+" "+r.title+" · "+r.members.map(role).join("、")),
      ...out.warnings].join(" · "));
  }
  async function parse(songsOnly=false) {
    if (busy || abort.current) return;
    lock(true);
    error("");
    const controller = (abort.current = new AbortController());
    try {
      const api = preset
        ? apiPresets.find((x) => x.id === preset)?.config
        : apiConfig;
      if (!api) throw Error("预设已变更");
      const parsed = await importMonth(
        month,
        songsOnly?songNotes:raw,
        plan.members,
        api,
        userProfile.name,
        controller.signal,
        songsOnly,
      );
      if (controller.signal.aborted) return;
      if(songsOnly){
        previewSongs(parsed.releases,["已读取相关世界书 "+parsed.bookCount+" 条",...parsed.warnings]);
        return;
      }
      const entries = [
        ...plan.entries,
        ...unique([...plan.entries, ...parsed.entries]).filter((e) =>
          parsed.entries.includes(e),
        ),
      ];
      const scheduled=calendarMonth(month,{...plan,entries},parsed.releases,clock(),Math.random,plan.months.includes(month),roster);
      setBatchMonthly(true);
      preview([...entries.slice(plan.entries.length),...scheduled.entries]);
      describe(
        [
          "已读取相关世界书 " + parsed.bookCount + " 条",
          "发行记录 " +
            parsed.releases.map((r) => r.date + " " + r.title).join("、"),
          ...parsed.warnings,
          ...scheduled.warnings,
        ].join(" · "),
      );
    } catch (e) {
      if (!controller.signal.aborted)
        error(e instanceof Error ? e.message : "解析失败");
    } finally {
      abort.current = null;
      lock(false);
    }
  }
  const row = (e: Entry) => {
    const shown=applicable(e);
    const clash = conflicts(shown,projected,viewed);
    const transit = transfers(shown,projected,viewed);
    const inherited=filter.length===1 && !e.members.includes(filter[0]) && seesEntry(p,e,filter[0]);
    return (
      <article key={e.id} className={card+" !space-y-1.5"}>
        <div className="flex items-center justify-between gap-2">
          <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-amber-100 text-amber-900">{e.kind==="播出" && e.festivalDate ? "节日提醒" : kindLabel(e)}</span>
          <span className="text-[10px] text-stone-500">{e.state}{inherited?" · 跟随共享":""}</span>
        </div>
        <b className={"block text-sm "+(e.state === "取消" ? "line-through opacity-60" : "")}>{e.title}</b>
        <div className="text-xs text-stone-600 tabular-nums">{timeText(e)}</div>
        <div className="flex items-center gap-1 text-xs text-stone-600"><span>⌖</span><span>{e.place||"地点待定"}</span></div>
        <div className="flex items-center gap-1 flex-wrap text-xs">
          {e.members.map(id=>{const c=characters.find(x=>x.id===id);return <span key={id} className="inline-flex gap-1 items-center bg-stone-50 rounded-full px-1 py-0.5">{c?badge(c):null}{role(id)}</span>})}
        </div>
        {e.preparation&&<p className="text-[10px] text-stone-500">{e.preparation.manual?"手动准备":"关联演出"} · {e.preparation.phase}</p>}
        {e.note&&<p className="text-xs text-stone-500">{e.note}</p>}
        {!!clash.length&&<div className="rounded-xl bg-red-50 px-2 py-1.5 text-xs text-red-800"><b>时间重叠</b>{clash.map(x=><div key={x.id}>{x.title} · {timeText(x)}</div>)}</div>}
        {!!transit.length&&<div className="rounded-xl bg-amber-100/60 px-2 py-1.5 text-xs text-amber-900"><b>注意转场</b>{transit.map(x=><div key={x.id}>{x.place} · {x.title}</div>)}</div>}
        <div className="flex justify-end gap-1">
          {!inherited&&(!batch||batch.some(x=>x.id===e.id))&&<button className={btn} onClick={()=>edit(e)}>编辑 / 取消</button>}
          {!!batch&&batch.some(x=>x.id===e.id)&&<button className={btn} onClick={()=>preview(batch.filter(x=>x.id!==e.id&&(x.preparation?.manual||x.preparation?.sourceId!==e.id)))}>移出草稿</button>}
        </div>
      </article>
    );
  };
  const chips = (
    ids: string[],
    change: (ids: string[]) => void,
    all = roster,
  ) => (
    <div className="flex gap-1 flex-wrap">
      {all.map((c) => (
        <button
          key={c.id}
          className={(ids.includes(c.id) ? gold : btn)+" inline-flex items-center gap-1"}
          aria-pressed={ids.includes(c.id)}
          onClick={() => change(toggle(ids, c.id))}
        >
          {badge(c)}{c.name}
        </button>
      ))}
    </div>
  );
  const e = editing,
    patch = (v: Partial<Entry>) => {
      if(!e)return;
      const next={...e,...v};
      if(v.notice!==undefined)next.noticeManual=true;
      else if(!e.noticeManual&&!list.some(x=>x.id===e.id)&&(v.start!==undefined||v.kind!==undefined)&&valid(next.start))
        next.notice=["工作","模拟"].includes(next.kind)?workNotice(next.start):clock();
      edit(next);
    };
  return (
    <section className="rounded-3xl bg-amber-50 text-stone-900 p-3 text-sm space-y-3 break-words">
      <header className="flex justify-between items-center">
        <b className="text-base">团体行程</b>
        <small>北京时间</small>
      </header>
      {summary&&<p className="text-xs bg-amber-100 rounded-xl p-2">{summary}</p>}
      {problem && (
        <p role="alert" className="text-red-700">
          {problem}
        </p>
      )}
      {e ? (
        <fieldset ref={editor} disabled={busy} className={card + " min-w-0"}>
          <input
            className={input}
            aria-label="行程名称"
            placeholder="工作或约定名称"
            value={e.title}
            onChange={(a) => patch({ title: a.target.value })}
          />
          {chips(e.members, (members) => patch({ members }), characters)}
          <button className={btn} onClick={() => patch({ members: p.members })}>
            全团
          </button>
          {(["kind", "state"] as const).map((k) => (
            <select
              key={k}
              aria-label={k === "kind" ? "行程类型" : "状态"}
              value={e[k]}
              className={input}
              onChange={(a) => patch({ [k]: a.target.value })}
            >
              {(k === "kind"
                ? ["工作", "播出", "模拟", "私人", "休假"]
                : ["确定", "暂定", "取消"]
              ).map((x) => (
                <option key={x} value={x}>{x==="模拟"?"工作安排":x}</option>
              ))}
            </select>
          ))}
          {e.kind==="工作"&&<label className="block text-xs">舞台类型<select className={input} aria-label="舞台类型" value={performanceOf(e)} onChange={a=>patch({performance:a.target.value as Entry["performance"]})}>
            <option value="无">普通工作</option><option value="演唱会">演唱会（学习、联排、舞台彩排）</option><option value="观众舞台">有表演的舞台（前一天彩排）</option><option value="仅出席">仅出席 / 无表演</option>
          </select></label>}
          {e.preparation&&<p className="text-xs text-stone-500">{e.preparation.manual?"已手动调整，此项不会随源演出自动撤销。":"手动调整时间、成员或内容后，将独立保留此项；关联演出取消只取消未开始的自动准备。"}</p>}
          {(["start", "end", "notice"] as const).map((k, i) => (
            <label key={k} className="block">
              {["开始", "结束", "成员知情"][i]}
              <input
                type="datetime-local"
                className={input}
                value={e[k]}
                onChange={(a) => patch({ [k]: a.target.value })}
              />
            </label>
          ))}
          <label className="text-xs flex items-center gap-2"><input type="checkbox" checked={unknownTime(e)} onChange={a=>patch({timeUnknown:a.target.checked})}/> 时间待定（不按全天占用判冲突）</label>
          <input
            className={input}
            aria-label="地点"
            placeholder="城市或地点"
            value={e.place}
            onChange={(a) => patch({ place: a.target.value })}
          />
          {travels(e) &&
            valid(e.start) &&
            valid(e.end) &&
            (["arrival", "back"] as const).map((k, i) => (
              <label key={k} className="block">
                {i ? "离开 / 转场" : "到达"}
                <input
                  type="date"
                  className={input}
                  value={e[k] || day(i ? e.end : e.start)}
                  onChange={(a) => patch({ [k]: a.target.value })}
                />
              </label>
            ))}
          <textarea
            className={input}
            aria-label="备注"
            placeholder="录制身份、妆发或其他备注"
            value={e.note || ""}
            onChange={(a) => patch({ note: a.target.value })}
          />
          {conflicts(applicable(e), projected, viewed).map((x) => (
            <p key={x.id} className="text-red-700">
              时间重叠 · {x.title}，保存不会调整其他安排
            </p>
          ))}
          {transfers(applicable(e), projected, viewed).map(x=><p key={x.id} className="text-amber-800 text-xs">注意转场 · {x.title}（{x.place}）</p>)}
          <div className="flex gap-2 flex-wrap">
            <button
              className={gold}
              onClick={() => {
                try {
                  check(e);
                  error("");
                } catch (x) {
                  error(String(x));
                  return;
                }
                const old=list.find(x=>x.id===e.id);
                const modified=old&&["title","start","end","place","members","note","performance","state"].some(k=>JSON.stringify(old[k as keyof Entry])!==JSON.stringify(e[k as keyof Entry]));
                const edited=preserveEditedPreparation(old,e);
                const isShow=["演唱会","观众舞台"].includes(performanceOf(edited));
                if (batch) {
                  const draft=batch.filter(x=>x.preparation?.manual||x.preparation?.sourceId!==edited.id||!modified&&isShow&&edited.state==="确定").map(x=>x.id===edited.id?edited:x);
                  const prepared=isShow?planPreparations({...p,entries:[...p.entries,...draft]},month,clock(),Math.random,[edited.id]):{entries:[],warnings:[]};
                  preview([...draft,...prepared.entries]);
                  if(prepared.warnings.length)describe(info+" · "+prepared.warnings.join(" · "));
                  edit(undefined);
                  return;
                }
                select(edited.start.slice(0, 10));
                const next={...p,entries:[...p.entries.filter(x=>x.id!==edited.id),edited]};
                const prepared=isShow?planPreparations(next,month,clock(),Math.random,[edited.id]):{entries:[],warnings:[]};
                const reconciled=reconcilePreparations(next);
                const cancelled=reconciled.entries.filter(x=>x.state==="取消"&&next.entries.some(y=>y.id===x.id&&y.state!=="取消")).length;
                const notes=[prepared.entries.length?"新增 "+prepared.entries.length+" 项关联准备":"",cancelled?"取消 "+cancelled+" 项未来关联准备":"",...prepared.warnings].filter(Boolean).join(" · ");
                void commit({...next,entries:[...next.entries,...prepared.entries]},notes);
              }}
            >
              {batch ? "更新草稿" : "保存安排"}
            </button>
            <button
              className={btn}
              onClick={() => {
                edit(undefined);
                error("");
              }}
            >
              返回
            </button>
            {!batch &&
              (e.kind === "模拟"||e.preparation?.manual) &&
              p.entries.some((x) => x.id === e.id && (x.kind === "模拟"||x.preparation?.manual)) && (
                <button
                  className={btn}
                  onClick={() => {
                    if (window.confirm(e.preparation?"删除这项关联准备？下次补齐时可能重新安排。":"删除这项工作安排？"))
                      void commit({
                        ...p,
                        entries: p.entries.filter((x) => x.id !== e.id),
                      });
                  }}
                >
                  删除工作安排
                </button>
              )}
          </div>
        </fieldset>
      ) : batch ? (
        <fieldset disabled={busy} className="min-w-0 space-y-2">
          <p>
            {month} · 待添加 {batch.length} 项
          </p>
          <p className="text-xs">{info}</p>
          {batch.some(x=>!x.start.startsWith(month))&&<p className="text-xs text-amber-900">其中 {batch.filter(x=>!x.start.startsWith(month)).length} 项关联准备在其他月份，确认后一并保存。</p>}
          <button
            className={gold}
            disabled={!batch.length}
            onClick={() =>
              void commit({
                ...p,
                entries: list,
                months: batchMonthly?[...new Set([...p.months, month])]:p.months,
              })
            }
          >
            确认合并到日历
          </button>
          <button className={btn} onClick={() => preview(undefined)}>
            放弃草稿
          </button>
          {batch.map(row)}
        </fieldset>
      ) : (
        <fieldset disabled={busy} className="min-w-0 space-y-3">
          <div className={card+" !space-y-3"}>
            <div className="flex items-center gap-2">
              <button className={btn+" !px-3"} aria-label="上个月" onClick={()=>changeMonth(-1)}>‹</button>
              <strong className="flex-1 text-center text-base tabular-nums">{month.replace("-","年")}月</strong>
              <button className={btn+" !px-3"} aria-label="下个月" onClick={()=>changeMonth(1)}>›</button>
            </div>
            <div className="flex gap-1.5 overflow-x-auto pb-1 items-center">
              <button className={filter.length?btn:gold} aria-pressed={!filter.length} onClick={()=>{filterBy([]);monthMode(true)}}>全团</button>
              {people.map(c=><button key={c.id} aria-label={c.name+(followsSource(p,c.id)?"（跟随行程）":"")} aria-pressed={filter[0]===c.id}
                onClick={()=>{filterBy([c.id]);monthMode(true)}} className={(filter[0]===c.id?gold:btn)+" flex flex-col gap-1 items-center shrink-0 !px-2"}>
                {badge(c)}<span>{c.name}{followsSource(p,c.id)?" ↗":""}</span></button>)}
            </div>
            <div className="grid grid-cols-7 gap-1 text-center text-[10px] text-stone-400">{["日","一","二","三","四","五","六"].map(x=><span key={x}>{x}</span>)}</div>
            <div className="grid grid-cols-7 gap-1 text-center">
              {Array.from({length:new Date(dates[0]+"T00:00Z").getUTCDay()},(_,i)=><span key={"empty"+i}/>)}
              {dates.map(date=>{const events=visible.filter(e=>occurs(e,date)&&e.state!=="取消");return <button key={date} aria-label={date+" "+events.length+"项"} aria-pressed={!monthView&&d===date}
                  className={"h-9 flex flex-col items-center justify-center rounded-xl text-xs tabular-nums "+(!monthView&&d===date?"bg-amber-300 font-bold":d===date?"bg-amber-50":"hover:bg-stone-50")}
                  onClick={()=>{select(date);monthMode(false)}}>
                  <span>{Number(date.slice(-2))}</span><span className="h-2 text-[9px] text-amber-700">{events.length?"• "+events.length:""}</span></button>})}
            </div>
            <div className="flex justify-between items-center">
              <button className={monthView?gold:btn} onClick={()=>monthMode(true)}>整月</button>
              <button className={btn} onClick={()=>{select(clock().slice(0,10));monthMode(false)}}>今天</button>
              <button className={gold} onClick={add}>＋ 新建</button>
            </div>
          </div>
          <details className={card}>
            <summary className="font-semibold">行程设置 <span className="font-normal text-xs text-stone-500">· {roster.length} 位成员 · {followers.length} 位跟随</span></summary>
            <details className="border-t pt-2 space-y-2">
              <summary>成员与独立角色</summary>
              {chips(p.members,setRoster,characters)}
              <details className="space-y-2 text-xs">
                <summary>生日预录 · 核对人设日期</summary>
                <p>提前 15–30 天找七人空档录制一次。月份和日期按 MM-DD 填写，留空读取人设。更改后保存设置，已排好的录制请直接在日历改。</p>
                {roster.map(c=><label key={c.id} className="flex items-center gap-2">{c.name}
                  <input className="w-24 rounded bg-stone-100 p-2" placeholder={birthdayOf(c,{...p,birthdays:{}})||"MM-DD"}
                    value={p.birthdays?.[c.id]??""} maxLength={5} onChange={a=>{
                      const birthdays={...p.birthdays};
                      if(a.target.value)birthdays[c.id]=a.target.value;else delete birthdays[c.id];
                      set({...p,birthdays});
                    }}/>{birthdayOf(c,p)||"日期未确认，跳过"}</label>)}
              </details>
              {p.members.filter(id=>!characters.some(c=>c.id===id)).map(id=><button key={id} className={btn} onClick={()=>setRoster(toggle(p.members,id))}>移除失效成员</button>)}
              <p className="text-xs text-stone-500">独立角色跟随正式成员的工作、营业、出差和变更，不加入团体邀约或共享私人计划。</p>
              {characters.filter(c=>!p.members.includes(c.id)).map(c=><label key={c.id} className="flex gap-2 items-center min-w-0">
                {badge(c)}<span className="min-w-0 truncate text-xs">{c.name}</span>
                <select className="ml-auto min-w-0 max-w-[55%] rounded-lg bg-stone-100 p-2 text-xs" aria-label={c.name+"行程跟随"}
                  value={p.follows?.[c.id]||""} onChange={a=>{const follows={...p.follows};if(a.target.value)follows[c.id]=a.target.value;else {delete follows[c.id];if(filter.includes(c.id))filterBy([])}set({...p,follows})}}>
                  <option value="">独立行程</option>{roster.map(x=><option value={x.id} key={x.id}>{x.name} · 跟随工作</option>)}
                </select>
              </label>)}
              <label className="block text-xs"><input type="checkbox" checked={!!p.enableInvites} onChange={a=>set({...p,enableInvites:a.target.checked})}/> 允许正式成员私下约队友</label>
            </details>
            <details className="border-t pt-2 space-y-2">
              <summary>月度工作频次</summary>
              <p className="text-xs text-stone-500">每月最少 / 最多尝试次数，0 关闭。宣传期可额外安排个人物料。</p>
              <div className="flex items-center gap-2"><span className="flex-1 text-xs">个人营业录制（正常范围）</span>{shootBounds(p).map((v,i)=><input key={i} aria-label={"个人营业录制"+(i?"最大":"最小")} type="number" min={0} max={31} className="w-14 bg-stone-100 rounded-lg p-2 text-xs" value={v} onChange={a=>{const pair=[...shootBounds(p)] as [number,number];pair[i]=Math.min(31,Math.max(0,Math.floor(Number(a.target.value)||0)));pair[1-i]=i?Math.min(pair[0],pair[1]):Math.max(pair[0],pair[1]);set({...p,personalShoot:pair,personalShootUnified:true})}}/>)}</div>
              <p className="text-[10px] text-stone-500">忙月尽量保底 1 次，节日短录计入统一次数；抖音、微博、高会由角色自己选。随手微博和个人练习由每日生活自行安排。</p>
              {(Object.keys(limits) as (keyof typeof limits)[]).filter(k=>k!=="短视频营业"&&k!=="微博营业").map(k=><div key={k} className="flex items-center gap-2">
                <span className="flex-1 text-xs">{k}</span>
                {limits[k].map((v,i)=><input key={i} aria-label={k+(i?"最大":"最小")} className="w-14 bg-stone-100 rounded-lg p-2 text-xs" type="number" min={0} max={31} value={v} onChange={a=>{
                  const pair=limits[k].slice(),n=Math.min(31,Math.max(0,Math.floor(Number(a.target.value)||0)));
                  pair[i]=n;pair[1-i]=i?Math.min(pair[0],n):Math.max(pair[1],n);if(k==="私人策划")set({...p,ordinaryLimits:{...(p.ordinaryLimits||ordinaryRates),[k]:pair}});else set({...p,limits:{...p.limits,[k]:pair}});
                }}/>)}
              </div>)}
            </details>
            <button className={gold+" w-full"} onClick={()=>void commit(p)}>保存设置</button>
          </details>
          <details className={card}>
            <summary>根据新歌补行程</summary>
            <p className="text-xs text-stone-600">只补 {month} 从明天起的空档，优先发行后，前后各 7 天。安排短视频宣传，个人单曲按设置可加专业物料。先预览，确认后才写入。</p>
            <label className="block text-xs">歌名
              <input className={input} maxLength={90} value={songName} placeholder="输入新歌名称" onChange={e=>nameSong(e.target.value)}/>
            </label>
            <label className="block text-xs">发行日期
              <input className={input} type="date" value={releaseDate} onChange={e=>dateSong(e.target.value)}/>
            </label>
            <div className="flex items-center gap-2 flex-wrap">
              <b className="text-xs">演唱成员</b>
              <button className={btn} onClick={()=>chooseSingers(roster.map(c=>c.id))}>全团</button>
              <button className={btn} onClick={()=>chooseSingers([])}>清空</button>
            </div>
            <div className="flex flex-wrap gap-2">{roster.map(c=>
              <button key={c.id} className={singers.includes(c.id)?gold:btn} aria-pressed={singers.includes(c.id)} onClick={()=>chooseSingers(toggle(singers,c.id))}>{c.name}</button>
            )}</div>
            {!roster.length&&<p className="text-xs">请先在成员设置中选择行程成员。</p>}
            <button className={gold+" w-full"} disabled={!songName.trim()||!valid(releaseDate+"T00:00")||!roster.some(c=>singers.includes(c.id))}
              onClick={()=>{error("");previewSongs([{title:songName.trim(),date:releaseDate,members:roster.filter(c=>singers.includes(c.id)).map(c=>c.id)}])}}>手填预览 · 不调用 API</button>
            <details className="border-t border-stone-100 pt-2 space-y-2">
              <summary className="text-sm">从世界书或发歌通知补排</summary>
              <p className="text-xs text-stone-500">发送成员人设节选、相关日程世界书和下方资料，可一次识别多首。留空只查世界书。</p>
              <textarea className={input} rows={3} placeholder="可选，粘贴发歌通知或指定要查的歌曲" value={songNotes} onChange={e=>annotate(e.target.value)}/>
              <select className={input} aria-label="新歌解析预设" value={preset} onChange={e=>pick(e.target.value)}>
                <option value="">当前 API</option>
                {apiPresets.map(x=><option key={x.id} value={x.id}>{x.name}</option>)}
              </select>
              <button className={gold+" w-full"} disabled={!roster.length} onClick={()=>void parse(true)}>{busy?"正在识别…":"识别新歌并预览 · 1 次调用"}</button>
            </details>
          </details>
          <details className={card}>
            <summary>{month} 月度导入</summary>
            <p className="text-xs">
              {p.months.includes(month)
                ? "已排程，只追加新记录，不重抽。"
                : "首次导入同时安排剩余日期的日常工作和营业。"}{" "}
              将发送原文和成员挂载的日程相关世界书。
            </p>
            <button className={btn+" w-full"} onClick={()=>{const out=calendarMonth(month,p,[],clock(),Math.random,true,roster);setBatchMonthly(false);preview(out.entries);describe(["补齐演出准备、生日预录和营业（不另调用）",...out.warnings].join(" · "))}}>补齐舞台准备、生日预录与营业</button>
            <p className="text-xs text-stone-500">月排自动加节日营业，各自随拍或用存图，不占录制次数，不联动哔哔。已有行程可单独补齐。</p>
            <button className={btn+" w-full"} disabled={!p.members.length} onClick={()=>{
              const rows=festivalPosts(month,p);
              setBatchMonthly(false);
              preview(rows);
              describe(rows.length?"只补本月节日营业，不改其他行程。":"本月没有待补的节日营业。");
            }}>只补本月节日营业</button>
            <select
              className={input}
              aria-label="解析预设"
              value={preset}
              onChange={(a) => pick(a.target.value)}
            >
              <option value="">当前 API</option>
              {apiPresets.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name}
                </option>
              ))}
            </select>
            <textarea
              rows={6}
              className={input}
              placeholder="粘贴整月行程原文"
              value={raw}
              onChange={(a) => text(a.target.value)}
            />
            <button
              className={gold}
              disabled={!raw.trim() || !roster.length}
              onClick={() => void parse()}
            >
              {busy ? "正在解析…" : "解析并预览 · 1 次调用"}
            </button>
          </details>
          <details className={card}>
            <summary className="text-xs text-stone-600">整月重排</summary>
            <p className="text-xs">计划工作至少提前三天知情，临时新增即知情。旧工作安排可自选校正，不改变实际时间。</p>
            <button className={btn} disabled={!noticeCorrection.count} onClick={()=>{const correction=correctWorkNotice(p,month);if(correction.count&&window.confirm("将提前 "+correction.count+" 项 "+month+" 尚未开始、尚未知情的旧工作安排的知情时间。旧版未记录是否人工改过知情时间，请确认这些自动工作可按前三天校正；历史、私人、已明确手动设置及导入工作不变。"))void commit(correction.plan,"已校正 "+correction.count+" 项工作知情时间")}}>校正工作知情时间（{noticeCorrection.count}）</button>
            <p className="text-xs">删除 {month} 完全位于本月的 {resetInfo.removed.length} 项计划（含导入的工作与日常安排）。保留其他月份（源演出关联的未来自动准备除外）及 {resetInfo.retainedCrossMonth.length} 项跨月计划、邀约聊天记录。确认后可重新导入重排。</p>
            <p className="text-[10px] text-stone-500">云端自动消息请保持联网同步；更新 Worker 后使用新版时间与转场规则。</p>
            {!reset?<button className={btn+" text-red-700"} disabled={!resetInfo.removed.length&&!resetInfo.retainedCrossMonth.length&&!resetInfo.pending.length&&!p.months.includes(month)} onClick={()=>{setResetCross(false);confirmReset(true)}}>清空当月计划</button>
            :<div role="alert" className="bg-red-50 rounded-xl p-2 text-xs space-y-2"><b>确定清空 {month} 的 {finalReset.removed.length} 项计划？此操作不能撤销。</b>
              {!!resetInfo.retainedCrossMonth.length&&<label className="block"><input type="checkbox" checked={resetCross} onChange={e=>setResetCross(e.target.checked)}/> 同时删除 {resetInfo.retainedCrossMonth.length} 项与本月重叠的跨月安排（会影响相邻月份）</label>}
              {resetCancelled>0&&<p>同时取消 {resetCancelled} 项未开始的自动关联准备（其他月份或跨月保留记录）；历史准备及手动安排不受影响。</p>}
              {!!finalReset.pending.length&&<p>同时取消 {finalReset.pending.length} 条待确认邀约，保留聊天记录。</p>}
              <div className="flex gap-2"><button className={btn} onClick={()=>{confirmReset(false);setResetCross(false)}}>保留计划</button>
                <button className={btn+" !bg-red-700 text-white"} onClick={()=>{confirmReset(false);setResetCross(false);void commit(finalReset.plan)}}>确认清空</button></div></div>}
          </details>
          {!monthView&&<p className="text-xs">
            当日未排工作 ·{" "}
            {(filter.length?people.filter(c=>filter.includes(c.id)):roster)
              .filter(
                (c) =>
                  !list.some(
                    (e) =>
                      e.state !== "取消" &&
                      e.kind !== "播出" &&
                      seesEntry(p,e,c.id) &&
                      occurs(e, d),
                  ),
              )
              .map((c) => c.name)
              .join("、") || "无"}
          </p>}
          <div className="flex justify-between items-center gap-2">
            <b>{monthView?month+" · 整月":d+" · 当日"} · {(monthView?visible.filter(e=>monthEntries.includes(e)):today).length}项</b>
            <select className="w-24 bg-white border rounded-xl p-1.5 text-xs" aria-label="行程筛选" value={type} onChange={e=>kind(e.target.value)}>
              {["全部","工作","私人","播出","休假"].map(x=><option key={x}>{x}</option>)}
            </select>
          </div>
          {(monthView?visible.filter(e=>monthEntries.includes(e)).sort((a,b)=>a.start.localeCompare(b.start)):today).map(row)}
          {!(monthView?visible.some(e=>monthEntries.includes(e)):today.length)&&<p className="p-5 text-center text-stone-500 text-xs">暂无行程</p>}
        </fieldset>
      )}
    </section>
  );
}
