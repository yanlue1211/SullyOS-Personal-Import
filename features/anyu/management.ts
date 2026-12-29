import type { Book, Case, Entry } from "./model";

export const tracks = ["短期恢复","损伤康复","慢性调理","旧伤维持","体质观察","长期适应"] as const;
export type Track = typeof tracks[number];
export type Program = {
  track: Track;
  aim: string;
  observe: string;
  support: string;
  burden: string;
  exception: string;
  stages: string[];
  review: string;
  reviewDays: number;
  care: number;
  training: number;
  rest: number;
  strain: number;
  daily: number;
};
export type Version = { at: number; value?: Program };
const day = 86400000;
export function defaultTrack(c: Case): Track {
  if (["长期体质","身体特征","日常特征"].includes(c.kind)) return "体质观察";
  if (c.kind==="长期康复" || c.kind==="急性损伤") return "损伤康复";
  if (c.kind==="永久影响") return "长期适应";
  if (c.kind==="易复发" && /伤|骨折|关节/.test(c.name)) return "旧伤维持";
  return ["易复发","长期管理"].includes(c.kind) ? "慢性调理" : "短期恢复";
}
export function compatible(c: Case, track: Track) {
  const base=defaultTrack(c);
  return base===track || (["慢性调理","旧伤维持"].includes(base) && ["慢性调理","旧伤维持"].includes(track));
}
const clean = (x: unknown) => typeof x==="string" ? x.replace(/[<>\r\n]/g," ").trim().slice(0,120) : "";
const bounded = (x: unknown, max: number, fallback=0) =>
  typeof x==="number" && Number.isFinite(x) && x>=0 && x<=max ? Math.round(x*1000)/1000 : fallback;
export function program(c: Case, raw: unknown): Program | undefined {
  if (!raw || typeof raw!=="object" || c.kind==="日常特征") return;
  const x=raw as Partial<Program>;
  const aim=clean(x.aim), observe=clean(x.observe);
  if (!aim || !observe || !x.track || !compatible(c,x.track)) return;
  const passive=x.track==="体质观察";
  const stages=Array.isArray(x.stages) ? x.stages.map(clean).slice(0,3) : [];
  return {
    track:x.track, aim, observe, stages,
    support:clean(x.support), burden:clean(x.burden), exception:clean(x.exception),
    review:clean(x.review), reviewDays:Math.round(bounded(x.reviewDays,365)),
    care:passive?0:bounded(x.care,0.25),
    training:passive?0:bounded(x.training,1),
    rest:passive?0:bounded(x.rest,0.25),
    strain:passive?0:bounded(x.strain,2),
    daily:passive?0:bounded(x.daily,2,0.5),
  };
}
export function atTime(c:Case,at:number) {
  const versions=c.programs || [];
  for(let i=versions.length-1;i>=0;i--) if(versions[i].at<=at) return versions[i].value;
}
export function revise(c:Case,value?:Program,at=Date.now()):Case {
  const valid=program(c,value);
  if(value && !valid) throw Error("请检查方案类型、观察重点和目标");
  return {...c,programs:[...(c.programs||[]),{at,value:valid}]};
}
export function planRequest() {
  return `每个非日常病项另含 management 对象。仅针对本人，不把照顾他人、用户经历、假设、风险或玩笑写成病史。已存在的方案和进度不重置。先判断当前是否有症状、专项活动与长期耐受，不能由做过一次动作推断长期能力。基础倾向、当次发作、暂时舒适和长期变化分开。不同病项独立设计，保留原设例外。不能由暴露直接推断发病，不能把安慰、普通休息或随手揉按算成明显康复。无依据留空或写待观察。无处方、不自行定药量。
track 按 kind 选择：短期/临时状态用短期恢复，急性损伤/长期康复用损伤康复，长期管理/易复发用慢性调理或旧伤维持，长期体质/身体特征用体质观察，永久影响用长期适应。后三类长期问题不设自然治愈倒计时。目标包括可改善能力和不可改变限制，观察点按病项选，复查只提建议。负荷和干预要写具体行为；阶段按低、中、稳定三档说明表现，体质无阶段。每个文本字段约20字。以下数值仅指虚构剧情每次已完成行为可变动的百分点上限，不是临床数据；无效或无依据填0，体质全0。care日常护理0–0.25，training专项治疗训练0–1，rest充分休养0–0.25，strain相关高负荷损失0–2，daily每天总改善上限0–2，reviewDays复查建议间隔0–365天。保守估算，不照搬示例或每项都取最大。
"management":{"track":"对应类型","aim":"长期目标和限制","observe":"观察重点","support":"有效干预","burden":"相关负荷与复发条件","exception":"例外","stages":["初期","改善期","稳定期"],"review":"复查重点","reviewDays":0,"care":0,"training":0,"rest":0,"strain":0,"daily":0}`;
}
export function requestFor(b:Book,c:Case,current:string){
  return "只为这一项拟定可审核的管理方案。只返回 JSON 对象 {name:原病名,management:方案}，使用双引号。不得修改病名、类别、原始设定、进度或既有约定。\n"+
    planRequest()+"\n资料仅作观察依据："+JSON.stringify({name:c.name,kind:c.kind,current,limit:c.limit,
      previous:atTime(c,Date.now()),goals:c.goals,events:b.events.filter(e=>e.cid===c.id).sort((a,z)=>z.at-a.at)
      .slice(0,12).map(e=>[e.label,e.detail.slice(0,100)])});
}
export function parseProposal(raw:string,c:Case){
  const data=JSON.parse(raw.replace(/^```(?:json)?|\s*```$/gi,"").trim());
  const value=data?.name===c.name ? program(c,data.management) : undefined;
  if(!value) throw Error("未返回匹配的有效方案，原档案未修改");
  return value;
}

// Adjust only newly recorded events. No retroactive recalculation on review.
export function managedDelta(p:Program,logs:Entry[],at:number,label:string,text:string,
  original:number,load:boolean,level:string) {
  if(!original || p.track==="体质观察" || /随手|揉两下|揉了两下|安慰|陪伴/.test(text)) return 0;
  const recent=logs.filter(e=>Math.abs(at-e.at)<day);
  const family=load?"load":label==="护理"?"care":label==="休息"?"rest":"training";
  const similar=recent.filter(e=>family==="load"?e.load:family==="care"?e.careAction:
    family==="rest"?/休息/.test(e.label):/治疗|康复/.test(e.label));
  const factor=[1,0.5,0.2,0][Math.min(3,similar.length)];
  const spent=recent.reduce((n,e)=>n+Math.max(0,load?-e.delta:e.delta),0);
  const room=Math.max(0,(load?2:p.daily)-spent);
  const scale=level==="低"?0.5:level==="高"?1:0.8;
  return (load?-1:1)*Math.min(room,p[family==="load"?"strain":family]*scale*factor,Math.abs(original));
}
export function observations(b:Book,c:Case,now:number,fatigue:number) {
  const p=atTime(c,now);
  const recent=b.events.filter(e=>e.at>=Math.max(c.start,now-7*day) && e.at<=now);
  const loads=recent.filter(e=>e.cid===c.id && e.load);
  const sleep=recent.flatMap(e=>/休息/.test(e.label) ? [...e.detail.matchAll(/实睡(\d+)分钟/g)].map(m=>Number(m[1])) : []);
  const parts:string[]=[];
  if(loads.length)parts.push("近七天相关负荷 "+loads.length+" 次");
  if(sleep.length && /睡眠|失眠|入睡|夜醒/.test(c.name+(p?.observe||"")))
    parts.push("七天内已记睡眠 "+sleep.length+" 段，共 "+sleep.reduce((a,v)=>a+v,0)+" 分钟");
  if(p?.track==="体质观察" || c.kind==="长期体质"){
    if(fatigue>=65)parts.push("近期疲劳较高，仅留意");
    if(!parts.length)parts.push("近期无额外风险记录");
    parts.push("不能据此推断发病");
  }
  return parts.join(" · ");
}

export const incidentHint='仅当本轮对话明确提及本人真实发生的新伤病或首次补述既往事件（可结合世界书核对），且现有档案未记该次，才可在原回复末尾附<安愈>{"主体":"角色本人","事件":"突发记录","状态":"已完成","病项":"原话中的伤病名","时段":"当次或既往二选一","依据":"本轮明确事实短句","详情":"经过及已知近况"}</安愈>。不从背景自动发病，不记他人、否定、假设、演戏或疑似情况；已恢复或时间不明填既往，症状不推断诊断。';
export function pendingEvent(b:Book,a:Record<string,string>,source:number,at:number):Entry|undefined {
  if(!b.enabled || !b.auto || at<(b.resumedAt||0) || a.事件!=="突发记录" ||
     a.主体!=="角色本人" || a.状态!=="已完成" || !["当次","既往"].includes(a.时段))return;
  const name=clean(a.病项).slice(0,40), basis=clean(a.依据), detail=clean(a.详情);
  if(!name || !detail || !basis || /可能|猜测|如果|假如|疑似|担心|差点|假装|演戏|并未|没有受伤|没骨折|并非|未发生|预防|万一/.test(name) ||
     /^(?:可能|猜测|如果|假如|疑似|担心|差点|假装|演戏|并未|没有受伤|没骨折|并非|未发生|预防|万一)/.test(basis) ||
     ["没","没有","并未","可能","担心","疑似","假装","差点","预防"].some(word=>basis.includes(word+name)))return;
  if(b.cases.some(c=>c.name===name && !["长期体质","身体特征","易复发"].includes(c.kind)) ||
     b.events.some(e=>e.incident?.name===name && (!e.incident.resolved ||
       e.incident.basis===basis || Math.abs(e.at-at)<day)))return;
  return {id:crypto.randomUUID(),cid:"incident",at,label:"伤病待核对",detail,delta:0,notes:[],source,
    incident:{name,basis,past:a.时段==="既往" || /已恢复|已经好了|以前|之前|前阵子|去年/.test(basis+detail)}};
}

export function fillMissing(c:Case,proposal:Program,at:number) {
  const current=atTime(c,at);
  if(!current)return proposal;
  const merged={...current};
  for(const k of ["review","support","burden","exception"] as const)
    if(!merged[k])merged[k]=proposal[k];
  if(!merged.stages.length)merged.stages=proposal.stages;
  return merged;
}
export function brief(b:Book,c:Case,now:number,fatigue:number,progress:number) {
  const p=atTime(c,now);
  const latest=b.events.filter(e=>e.cid===c.id && e.at<=now && e.finding)
    .sort((a,z)=>z.at-a.at)[0]?.finding;
  const phase=p?.track==="体质观察"?"":p?.stages[progress>=85?2:progress>=45?1:0];
  const items=[p?.exception && "例外："+p.exception.slice(0,32),phase && "阶段参考："+phase.slice(0,32),
    latest && "上次观察："+latest.slice(0,36),p?.observe && "留意"+p.observe.slice(0,28),
    p?.burden && "相关负荷"+p.burden.slice(0,22),
    p&&observations(b,c,now,fatigue)];
  return items.filter(Boolean).join("；").slice(0,146);
}
