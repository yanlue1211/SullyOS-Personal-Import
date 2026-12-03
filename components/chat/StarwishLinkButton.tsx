import React, { useEffect, useRef, useState } from 'react';
import { perform, readState, WISH_UPDATED } from '../../features/starwish/storage';

/** Uses the same per-character setting as the app and all existing context gates. */
export default function StarwishLinkButton({charId,dark=false}:{charId:string;dark?:boolean}) {
 const [view,setView]=useState({id:charId,enabled:false,loading:true});
 const [error,setError]=useState('');
 const [saving,setSaving]=useState(false);
 const lock=useRef(false),active=useRef(charId);active.current=charId;
 useEffect(()=>{
  let live=true,sequence=0;active.current=charId;
  setError('');setView({id:charId,enabled:false,loading:true});
  const refresh=async()=>{const seq=++sequence;try{const state=await readState(charId);if(live&&seq===sequence)setView({id:charId,enabled:state.enabled,loading:false});}catch(e){if(live&&seq===sequence){setError(e instanceof Error?e.message:String(e));setView({id:charId,enabled:false,loading:true});}}};
  const changed=(event:Event)=>{if((event as CustomEvent).detail?.charId===charId)void refresh();};
  window.addEventListener(WISH_UPDATED,changed);void refresh();
  return()=>{live=false;if(active.current===charId)active.current='';window.removeEventListener(WISH_UPDATED,changed);};
 },[charId]);
 const enabled=view.id===charId&&view.enabled;
 const toggle=async()=>{
  if(lock.current)return;lock.current=true;setSaving(true);setError('');const id=charId;
  try{const state=await readState(id);await perform(id,'user',{action:'settings',enabled:!state.enabled});const saved=await readState(id);if(active.current===id)setView({id,enabled:saved.enabled,loading:false});}
  catch(e){if(active.current===id)setError(e instanceof Error?e.message:String(e));}
  finally{lock.current=false;if(active.current)setSaving(false);}
 };
 return <div className="flex flex-col items-center gap-1"><button type="button" aria-label="星愿瓶联动" aria-pressed={enabled} disabled={saving||(view.loading&&!error)||view.id!==charId} onClick={()=>void toggle()} className={`flex flex-col items-center gap-2 active:scale-95 transition-transform ${dark?'text-slate-200':'text-slate-600'}`}><span className={`w-14 h-14 rounded-2xl flex items-center justify-center border text-2xl ${enabled?(dark?'bg-violet-500/20 border-violet-400/40':'bg-violet-100 border-violet-300'):(dark?'bg-slate-800 border-slate-600':'bg-slate-50 border-slate-200')}`} aria-hidden="true">🌟</span><span className="text-xs font-bold">{saving?'正在保存…':enabled?'星愿瓶联动已开':'星愿瓶联动'}</span></button>{error&&<small role="alert" className="text-xs text-red-500 max-w-24 break-words">{error}</small>}</div>;
}
