import React,{useEffect,useRef,useState} from 'react';
import type {CharacterProfile,APIConfig} from '../../types';
import {useOS} from '../../context/OSContext';
import {assessmentPrompt,personalRest} from "../../utils/restAssessment";
import {localQuiet,profile,exampleRest,restPatch,type RestProfile} from '../../utils/restProfile';
import {safeFetchJson,extractContent} from '../../utils/safeApi';
import {resolveDialogueApi} from '../../utils/characterApi';

async function assess(c:CharacterProfile,config:APIConfig,signal:AbortSignal){
  const api=resolveDialogueApi(config,c);
  if(!api.baseUrl||!api.model)throw Error('请先设置模型');
  const prompt=assessmentPrompt(c);
  const result=await safeFetchJson(api.baseUrl.replace(/\/+$/,'')+'/chat/completions',{
    method:'POST',signal,headers:{'Content-Type':'application/json',Authorization:'Bearer '+api.apiKey},
    body:JSON.stringify({model:api.model,messages:[{role:'user',content:prompt}],stream:false})
  },0,90000,{appName:'生活作息',charId:c.id,charName:c.name,purpose:'评估日常作息'});
  const text=extractContent(result);
  const value=profile(JSON.parse(text.slice(text.indexOf('{'),text.lastIndexOf('}')+1)));
  if(!value||!localQuiet(value))throw Error('作息格式有误');
  return value;
}

function useAssessment(){
  const {apiConfig}=useOS();
  const active=useRef<AbortController|null>(null);
  const [status,setStatus]=useState(''),[busy,setBusy]=useState(false);
  useEffect(()=>()=>active.current?.abort(),[]);
  async function run(list:CharacterProfile[],accept:(c:CharacterProfile,p:RestProfile)=>void){
    if(active.current)return;
    const controller=active.current=new AbortController();
    setBusy(true);
    let ok=0;
    try{
      for(const c of list){
        if(controller.signal.aborted)break;
        setStatus('正在评估 '+c.name);
        try{
          const value=await assess(c,apiConfig,controller.signal);
          if(!controller.signal.aborted){accept(c,value);ok++;}
        }catch{ /* keep existing values on service/parse failure */ }
      }
      if(!controller.signal.aborted)setStatus(ok===list.length?'已生成草稿，核对后保存':ok+' 人成功，其余请检查模型设置或重试');
    }finally{active.current=null;setBusy(false);}
  }
  return {status,busy,run};
}
const summary=(p:RestProfile)=>p.bedFrom+'–'+p.bedTo+' 入睡 · '+p.riseFrom+'–'+p.riseTo+' 起床';
export function RestEditor({c,save,showName}:{showName?:boolean;c:CharacterProfile;save:(value:RestProfile|undefined)=>void}){
  const current=profile(c.restProfile);
  const preset=personalRest(c.name);
  const [draft,set]=useState<RestProfile|undefined>(current);
  const {busy,status,run}=useAssessment();
  const quiet=localQuiet(draft);
  const field=(key:keyof RestProfile,label:string,type='text')=>
    <label className="min-w-0 text-xs">{label}
      <input type={type} className="block mt-1 p-2 rounded-xl w-full min-w-0 box-border bg-white text-slate-700" value={draft?.[key]??''}
        disabled={busy} maxLength={32} step={type==='number'?0.5:undefined}
        onChange={e=>draft&&set({...draft,[key]:type==='number'?Number(e.target.value):e.target.value})}/>
    </label>;
  return <details className="rounded-2xl p-3 bg-slate-50 text-slate-700 my-3">
    <summary className="text-sm font-bold cursor-pointer">☾　{showName?c.name:'生活作息'}
      <span className="block text-xs font-normal mt-1">{current?summary(current)+' · '+current.hours+' 小时':'按人设评估或手动填写'}</span>
    </summary>
    <div className="mt-3 flex flex-wrap gap-2 text-xs">
      <button type="button" className="bg-white rounded-xl px-3 py-2" disabled={busy} onClick={()=>run([c],(_,p)=>set(p))}>✦ {current?'重新评估':'根据人设评估'}</button>
      {preset&&<button type="button" disabled={busy} onClick={()=>set(preset)}>恢复内置习惯</button>}
      {c.previousRestProfile&&<button type="button" disabled={busy} onClick={()=>set(profile(c.previousRestProfile))}>查看更新前作息</button>}
      {!draft&&<button type="button" disabled={busy} onClick={()=>set(exampleRest)}>手动填写</button>}
    </div>
    <p aria-live="polite" className="my-2 text-xs">{status}</p>
    {draft&&<>
      <div className="grid grid-cols-2 gap-2">
        {field('bedFrom','通常入睡 · 最早','time')}{field('bedTo','最晚','time')}
        {field('riseFrom','自然醒 · 最早','time')}{field('riseTo','最晚','time')}
        {field('hours','睡眠时长（小时）','number')}{field('late','熬夜倾向')}
        {field('snooze','赖床倾向')}{field('nap','午睡习惯')}
      </div>
      <textarea aria-label="作息补充" disabled={busy} className="w-full mt-2 p-2 text-xs rounded-xl" rows={3} maxLength={360} placeholder="补充平时的习惯" value={draft.note} onChange={e=>set({...draft,note:e.target.value})}/>
      <p className="text-xs mb-2">{quiet?'仅更新生活习惯，不改变群聊、朋友圈、离开后消息时段。':'请检查作息范围和时长，最晚入睡至最早起床需相隔 1 分钟至 16 小时。'}</p>
      <button type="button" className="rounded-xl py-2 px-3 bg-slate-700 text-white text-xs disabled:opacity-40" disabled={busy||!quiet} onClick={e=>{save(profile(draft));e.currentTarget.closest('details')?.removeAttribute('open')}}>保存作息</button>
      <button type="button" className="text-xs ml-3" disabled={busy} onClick={()=>set(current)}>撤销编辑</button>
    </>}
  </details>;
}

export function GroupAssessment({members}:{members:CharacterProfile[]}){
  const {updateCharacter}=useOS(),{busy,status,run}=useAssessment();
  const [drafts,set]=useState<Record<string,RestProfile>>({});
  const known=members.filter(c=>!c.restProfile&&personalRest(c.name));

  const missing=members.filter(c=>!profile(c.restProfile)&&!drafts[c.id]);
  const ready=members.filter(c=>!profile(c.restProfile)&&drafts[c.id]);
  return <section>
    <h3>生活作息</h3>
    <p className="text-xs mt-2">自由日参考 · 点击成员可编辑。禁发时段单独设置。</p>
    {members.map(c=><RestEditor key={c.id+':'+c.restRevision} showName c={c} save={p=>updateCharacter(c.id,prev=>prev.restRevision===c.restRevision?restPatch(prev,p):{})}/>)}
    {!!known.length&&<button type="button" disabled={busy} onClick={()=>{
      for(const c of known)updateCharacter(c.id,prev=>!prev.restProfile&&prev.name===c.name?restPatch(prev,personalRest(c.name)):{});
    }}>为未设置成员填入内置习惯（{known.length} 人）</button>}
    {!!missing.length&&<button type="button" disabled={busy} onClick={()=>run(missing,(c,p)=>set(old=>({...old,[c.id]:p})))}>✦ 评估未设置成员（{missing.length} 人，每人一次）</button>}
    <p aria-live="polite">{status}</p>
    {ready.map(c=><p key={c.id} className="text-xs">{c.name} · 草稿 {summary(drafts[c.id])}</p>)}
    {!!ready.length&&<button type="button" disabled={busy} onClick={()=>{
      for(const c of ready)updateCharacter(c.id,prev=>profile(prev.restProfile)?{}:restPatch(prev,drafts[c.id]));
      set({});
    }}>保存到 {ready.length} 人的角色资料</button>}
  </section>;
}
