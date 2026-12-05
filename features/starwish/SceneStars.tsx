import React,{useEffect,useRef,useState} from 'react';
import Modal from '../../components/os/Modal';
import type {Actor,Outcome} from './model';
import {openSceneStar,sceneBottles,type WishScene} from './scene';
export interface SceneStarsProps {scene:WishScene;characters:Array<{id:string;name:string}>;onSaved:()=>Promise<void>;onClose:()=>void}
export default function SceneStars({scene,characters,onSaved,onClose}:SceneStarsProps){
 const pendingKey='starwish-scene-pending:'+JSON.stringify(scene);
 const [restored]=useState(()=>{try{const p=JSON.parse(sessionStorage.getItem(pendingKey)||'null');return p&&characters.some(c=>c.id===p.charId)&&['user','char'].includes(p.actor)&&typeof p.id==='string'&&typeof p.bottleId==='string'?p:null;}catch{return null;}});
 const [charId,setCharId]=useState(restored?.charId||characters[0]?.id||''),[actor,setActor]=useState<Actor>(restored?.actor||'user');
 const [bottles,setBottles]=useState<Awaited<ReturnType<typeof sceneBottles>>>([]),[loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[error,setError]=useState(''),[result,setResult]=useState<Outcome>();
 const pending=useRef<{id:string;bottleId:string}|null>(restored),lock=useRef(false),alive=useRef(true);
 useEffect(()=>{alive.current=true;return()=>{alive.current=false;};},[]);
 useEffect(()=>{let current=true;setLoading(true);setBottles([]);setError('');setResult(undefined);void sceneBottles(charId,actor).then(rows=>{if(current)setBottles(rows);}).catch(e=>{if(current)setError(String(e));}).finally(()=>{if(current)setLoading(false);});return()=>{current=false;};},[charId,actor]);
 const open=async(bottleId:string)=>{
  if(lock.current)return;const character=characters.find(c=>c.id===charId);if(!character)return;
  lock.current=true;setBusy(true);setError('');pending.current??={id:crypto.randomUUID(),bottleId};
  try{sessionStorage.setItem(pendingKey,JSON.stringify({...pending.current,charId,actor}));}catch{/* in-memory retry remains available */}
  try{const paper=await openSceneStar(charId,character.name,actor,pending.current.bottleId,pending.current.id,scene);await onSaved();pending.current=null;try{sessionStorage.removeItem(pendingKey);}catch{/* request-local fallback */}
   if(alive.current){setResult(paper);setBottles(await sceneBottles(charId,actor));}
  }catch(e){if(alive.current)setError((e instanceof Error?e.message:String(e))+'。请在此重试，同一次拆阅不会重复抽取。');}
  finally{lock.current=false;if(alive.current)setBusy(false);}
 };
 return <Modal portal isOpen title="星愿瓶 · 当面拆星星" onClose={()=>{if(!busy)onClose();}} footer={<button type="button" disabled={busy} className="flex-1 p-3 rounded-xl bg-stone-100" onClick={onClose}>关闭</button>}>
 <p className="text-xs text-stone-500 mb-3">纸条会留在当前现场记录中。拆开后不会自动生成回复。</p>
 {characters.length>1&&<label className="block text-sm mb-3">谁的星愿瓶<select aria-label="星愿瓶所属角色" disabled={busy||!!pending.current} value={charId} onChange={e=>setCharId(e.target.value)} className="block w-full p-3 border rounded-xl mt-1">{characters.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label>}
 <label className="block text-sm mb-3">谁来拆<select aria-label="谁来拆星星" disabled={busy||!!pending.current} value={actor} onChange={e=>setActor(e.target.value as Actor)} className="block w-full p-3 border rounded-xl mt-1"><option value="user">我拆 TA 写的</option><option value="char">让 TA 拆我写的</option></select></label>
 {loading&&<p role="status">正在读取…</p>}{error&&<p role="alert" className="text-sm text-rose-600 whitespace-pre-wrap">{error}</p>}
 {pending.current&&!busy&&<button className="w-full p-3 border rounded-xl my-3" onClick={()=>void open(pending.current!.bottleId)}>重试本次拆阅</button>}
 {!loading&&!bottles.length&&!error&&<p className="text-sm text-stone-500">暂无可拆的对方星星。未送出的礼物不在这里展示。</p>}
 <div className="space-y-3">{bottles.map(b=><div key={b.id} className="border rounded-xl p-3 text-sm"><b>{b.name}</b><p className="text-stone-500 my-2">还有 {b.count} 颗可拆</p><button disabled={loading||busy||!!pending.current} className="px-3 py-2 rounded-xl bg-stone-100" onClick={()=>void open(b.id)}>{busy?'正在拆阅…':'拆一颗'}</button></div>)}</div>
 {result&&<section role="status" className="mt-4 p-4 border rounded-xl text-sm"><b>拆开的星星 · {result.title}</b>{result.stars?.map(s=><div key={s.id} className="mt-3 whitespace-pre-wrap break-words">{s.text}{s.notes?.map(n=><p key={n.id} className="mt-2 text-stone-500">{n.author==='char'?'TA':'User'}：{n.text}</p>)}</div>)}</section>}
 </Modal>;
}
