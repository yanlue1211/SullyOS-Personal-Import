import React,{useEffect,useRef,useState} from 'react';
import Modal from '../../components/os/Modal';
import {DB} from '../../utils/db';
import type {Message} from '../../types';
import {openSceneStar,type WishScene} from './scene';
import type {Outcome} from './model';
import type {SceneWishAction} from './sceneAction';
export default function AutoSceneStars({messages,ready,scene,characters,onSaved}:{messages:Message[];ready:boolean;scene:WishScene;characters:Array<{id:string;name:string}>;onSaved:()=>Promise<void>}){
 const [shown,setShown]=useState<{message:Message;action:SceneWishAction}>(),[result,setResult]=useState<Outcome>(),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 const seen=useRef(new Set<string>()),lock=useRef(false);
 useEffect(()=>{if(!ready||shown)return;const message=[...messages].reverse().find(m=>m.role==='assistant'&&m.charId===scene.scopeId&&m.metadata?.source===scene.source&&(scene.source==='date'?m.metadata?.dateEncounterId===scene.dateEncounterId:m.metadata?.theaterId===scene.theaterId)&&m.metadata?.sceneWishAction&&!m.metadata?.sceneWishHandled);if(!message)return;
 const action=message.metadata!.sceneWishAction as SceneWishAction;
 if(seen.current.has(action.operationId)||!characters.some(c=>c.id===action.charId))return;
 seen.current.add(action.operationId);setResult(undefined);setError('');setShown({message,action});
 },[messages,ready,shown,characters]);
 const open=async()=>{
  if(!shown||lock.current)return;lock.current=true;setBusy(true);setError('');
  try{
   const c=characters.find(c=>c.id===shown.action.charId);if(!c)throw Error('角色已离开当前场景');
   // perform revalidates permission and enabled state; a retry must keep the same operation ID.
   const paper=await openSceneStar(c.id,c.name,'char',shown.action.bottleId,shown.action.operationId,scene);
   setResult(paper);
   await DB.updateMessageMetadata(shown.message.id!,old=>({...old,sceneWishHandled:true}));await onSaved();
  }catch(e){setError((e instanceof Error?e.message:String(e))+'。可原样重试，不会重复抽取。');}
  finally{lock.current=false;setBusy(false);}
 };
 useEffect(()=>{if(shown)void open();},[shown]);
 if(!shown)return null;
 return <Modal portal isOpen title="星愿瓶 · 当面拆星星" onClose={()=>{if(!busy)setShown(undefined);}} footer={<button disabled={busy} className="flex-1 p-3 rounded-xl bg-stone-100" onClick={()=>setShown(undefined)}>关闭</button>}>
 {busy&&<p role="status">正在拆开星星…</p>}{error&&<div role="alert"><p>{error}</p><button disabled={busy} onClick={()=>void open()}>重试本次拆阅</button></div>}
 {result&&<section role="status" className="p-4 border rounded-xl text-sm"><b>{result.title}</b>{result.stars?.map(s=><div key={s.id} className="mt-3 whitespace-pre-wrap break-words">{s.text}{s.notes?.map(n=><p key={n.id}>{n.author==='char'?'TA':'User'}：{n.text}</p>)}</div>)}</section>}
 </Modal>;
}
