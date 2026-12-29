import React,{useState} from "react";
import type { Case, Entry } from "./model";
import type { Injury } from "./exam";
import {atTime,compatible,defaultTrack,program,tracks,type Program} from "./management";

const fields={aim:"目标与保留限制",observe:"观察重点",support:"日常照护",burden:"负荷与诱因",exception:"特殊情况",review:"复查重点"};
const numbers={care:["护理",.25],training:["治疗与训练",1],rest:["充分休养",.25],strain:["相关负荷损失",2],daily:["每日改善",2],reviewDays:["建议复查间隔（天）",365]} as const;

export function PlanView({p}:{p:Program}){
  return <div className="ay-program">
    <h3>{p.track}</h3>
    {Object.entries(fields).map(([key,label])=>{
      const v=p[key as keyof typeof fields];
      return v?<p key={key}><small>{label}</small><br/>{v}</p>:null;
    })}
    {p.track!=="体质观察" && <>
      {p.stages.map((line,i)=><p key={i}><small>{["初期","改善期","稳定期"][i]}</small>　{line}</p>)}
      <small>每次变化上限（百分点）</small>
      <p>护理 +{p.care}　训练 +{p.training}　休养 +{p.rest}　负荷 −{p.strain}　每天最多改善 {p.daily}</p>
    </>}
    {!!p.reviewDays && <small>建议每 {p.reviewDays} 天复核 · 不会替你预约或调用模型</small>}
  </div>;
}

export function PlanEditor({item,initial,apply,cancel}:{
  item:Case;initial?:Program;apply:(p:Program)=>void;cancel:()=>void
}){
  const prior=atTime(item,Date.now());
  const [p,set]=useState<Program>(()=>initial||prior||{
    track:defaultTrack(item),aim:"",observe:"",support:"",burden:"",exception:"",review:"",reviewDays:0,
    stages:[],care:0,training:0,rest:0,strain:0,daily:0.5,
  });
  const checked=program(item,p);
  return <section>
    <h2>{item.name} · 方案审核</h2>
    <small>仅改变今后事件的影响。当前进度、自然周期和既有陪同安排不变。</small>
    {prior && <details><summary>对照现行方案</summary><PlanView p={prior}/></details>}
    <select value={p.track} onChange={e=>set({...p,track:e.target.value as Program["track"]})}>
      {tracks.filter(t=>compatible(item,t)).map(t=><option key={t}>{t}</option>)}
    </select>
    {Object.entries(fields).map(([key,label])=><label key={key}>{label}{["aim","observe"].includes(key)?" *":""}
      <textarea maxLength={120} value={p[key as keyof typeof fields]} onChange={e=>set({...p,[key]:e.target.value})}/>
    </label>)}
    {p.track!=="体质观察" && ["初期","改善期","稳定期"].map((label,i)=><label key={label}>{label}的能力与限制
      <input maxLength={120} value={p.stages[i]||""} onChange={e=>{
        const stages=Array.from({length:3},(_,n)=>n===i?e.target.value:p.stages[n]||"");
        set({...p,stages});
      }}/></label>)}
    <small>每次变化上限按百分点填写。0 表示不推进。相同护理递减，重复记录不叠加。</small>
    <div className="ay-plan-inputs">
      {Object.entries(numbers).filter(([k])=>p.track!=="体质观察"||k==="reviewDays").map(([k,[name,max]])=>
        <label key={k}>{name} · 0–{max}
          <input type="number" min={0} max={max} step={k==="reviewDays"?1:0.01}
            value={p[k as keyof typeof numbers]} onChange={e=>set({...p,[k]:Math.max(0,Math.min(max,Number(e.target.value)))})}/>
        </label>)}
    </div>
    <div className="ay-row"><button onClick={cancel}>取消</button>
      <button className="primary" disabled={!checked} onClick={()=>checked&&apply(checked)}>确认方案</button></div>
  </section>;
}

export function IncidentForm({origin,assess,cancel}:{origin?:Entry;assess:(input:Injury)=>void;cancel:()=>void}){
  const [data,set]=useState<Injury>({name:origin?.incident?.name||"",kind:"急性损伤",onset:"",detail:origin?.detail||"",incidentId:origin?.id});
  return <section>
    <h2>突发伤病</h2>
    <small>可以补记以前发生的事。发生日只作病史，评估从今天的状态接着走。只写明确知道的情况。</small>
    <label>名称<input maxLength={40} placeholder="如右手骨折，未确诊时写症状" value={data.name} onChange={e=>set({...data,name:e.target.value})}/></label>
    <label>类型<select value={data.kind} onChange={e=>set({...data,kind:e.target.value})}>
      {["急性损伤","短期","临时状态","易复发","长期管理"].map(k=><option key={k}>{k}</option>)}
    </select></label>
    <label>发生日期 · 不确定可留空<input type="date" value={data.onset} onChange={e=>set({...data,onset:e.target.value})}/></label>
    <label>当时经过与现在的情况<textarea value={data.detail} maxLength={1500} placeholder="发生在什么时候？已做过什么处理？现在能做哪些动作？" onChange={e=>set({...data,detail:e.target.value})}/></label>
    <small>本次将发送所填资料、可读上下文及病历，使用完整模式。生成草稿后再决定是否建档。</small>
    <div className="ay-row"><button onClick={cancel}>返回</button>
      <button className="primary" disabled={!data.name.trim()||!data.detail.trim()} onClick={()=>assess({...data,name:data.name.trim(),detail:data.detail.trim()})}>评估并拟定方案 · 1 次</button></div>
  </section>;
}
