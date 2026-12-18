import React, {useEffect, useState} from "react";
import type {Space} from "../features/yiyu/schema";
const fields = [
  {key:"dailyLlmLimit",label:"每日额外模型请求硬上限（手动装修除外，其他失败也计数）",min:0,max:100,fallback:5},
  {key:"displayLimit",label:"普通内容展示数量",min:1,max:100,fallback:20},
  {key:"pinLimit",label:"固定展示数量上限",min:1,max:50,fallback:10},
  {key:"dailyActivityLimit",label:"每日空间活动硬上限",min:0,max:200,fallback:20},
] as const;
type Key = typeof fields[number]["key"];
export type YiyuLimits = Record<Key,number>;
export default function YiyuLimitsEditor({space,capacity,busy,onSave}:{space:Space;capacity?:number;busy:boolean;onSave:(values:Partial<YiyuLimits>)=>Promise<void>}) {
  const maximum=(key:Key,max:number)=>capacity&&key==="displayLimit"?capacity:capacity&&key==="pinLimit"?Math.min(2,capacity):max;
  const values=()=>Object.fromEntries(fields.map(f=>[f.key,String(Math.min(space[f.key]??f.fallback,maximum(f.key,f.max)))])) as Record<Key,string>;
  const [draft,setDraft]=useState(values),[dirty,setDirty]=useState(false),[error,setError]=useState("");
  useEffect(()=>{if(!dirty)setDraft(values());},[space,capacity,dirty]);
  const save=async()=>{
    const parsed={} as YiyuLimits;
    for(const f of fields){
      const value=Number(draft[f.key]);
      if(!draft[f.key].trim()||!Number.isSafeInteger(value)||value<f.min||value>maximum(f.key,f.max)){
        setError(f.label+"请输入 "+f.min+" 至 "+maximum(f.key,f.max)+" 的整数");return;
      }
      parsed[f.key]=value;
    }
    setError("");
    try{const changed=Object.fromEntries(fields.filter(f=>draft[f.key]!==values()[f.key]).map(f=>[f.key,parsed[f.key]]));
      await onSave(changed);setDirty(false);}catch(e){setError(e instanceof Error?e.message:String(e));}
  };
  return <section className="yy-card yy-limits"><h2>请求与展示上限</h2>
    {capacity&&<p>当前美化最多同时展示 {capacity} 件（含至多2件固定）。超额自动收进历史。</p>}
    {fields.map(f=><label key={f.key}>{f.label}<input type="number" aria-label={f.key==="dailyLlmLimit"?"每日模型上限":f.label}
      min={f.min} max={maximum(f.key,f.max)} value={draft[f.key]} disabled={busy}
      onChange={e=>{const value=e.currentTarget.value;setDraft(d=>({...d,[f.key]:value}));setDirty(true);setError("");}}/></label>)}
    {error&&<p role="alert">{error}</p>}
    <div className="yy-actions"><button className="yy-button" type="button" disabled={busy||!dirty} onClick={()=>void save()}>保存上限</button>
    <button className="yy-button" type="button" disabled={busy||!dirty} onClick={()=>{setDraft(values());setDirty(false);setError("");}}>取消修改</button></div>
  </section>;
}
