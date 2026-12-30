import {useEffect,useRef,useState} from 'react';
import {emptyState,type State} from './model';
import {readState,saveState,CHANGED} from './storage';

/** Serial writes; edits made during a write inherit only its committed revision. */
export function useRelationshipDraft(){
 const [state,setState]=useState<State>(emptyState),[loaded,setLoaded]=useState(false),[dirty,setDirty]=useState(false),[saving,setSaving]=useState(false),[error,setError]=useState('');
 const current=useRef(state),pending=useRef(false),flight=useRef<Promise<boolean>|null>(null),blocked=useRef(false),mounted=useRef(true),timer=useRef<ReturnType<typeof setTimeout>>();
 const publish=(next:State)=>{current.current=next;if(mounted.current)setState(next);};
 const save=async():Promise<boolean>=>{
  clearTimeout(timer.current);
  if(flight.current){if(!await flight.current)return false;return pending.current?save():true;}
  if(!pending.current)return true;
  const snapshot=current.current;blocked.current=false;if(mounted.current)setSaving(true);
  const task=(async()=>{try{
   const result=await saveState(snapshot);
   if(current.current===snapshot){publish(result);pending.current=false;if(mounted.current)setDirty(false);}
   else publish({...current.current,revision:result.revision});
   if(mounted.current)setError('');return true;
  }catch(e){blocked.current=true;if(mounted.current)setError(String(e));return false;}
  finally{if(mounted.current)setSaving(false);}})();
  flight.current=task;const ok=await task;flight.current=null;
  if(ok&&pending.current)return save();return ok;
 };
 const schedule=()=>{clearTimeout(timer.current);timer.current=setTimeout(()=>{if(!blocked.current)void save();},650);};
 const replace=(next:State)=>{publish(next);pending.current=true;setDirty(true);schedule();};
 const edit=(fn:(s:State)=>void)=>{const next:State=JSON.parse(JSON.stringify(current.current));fn(next);if(JSON.stringify(next)===JSON.stringify(current.current))return;replace(next);};
 const load=async()=>{if(flight.current)await flight.current;try{const before=current.current;const next=await readState();if(current.current!==before)return;publish(next);pending.current=false;blocked.current=false;if(mounted.current){setLoaded(true);setDirty(false);setError('');}}catch(e){if(mounted.current)setError(String(e));}};
 const saveRef=useRef(save);saveRef.current=save;
 useEffect(()=>{
  mounted.current=true;void load();
  const editor=()=>{
   const active=document.activeElement;
   return active instanceof HTMLTextAreaElement && active.matches('.iw-app .iw-inline textarea') ? active : null;
  };
  const refresh=()=>{if(!editor()&&!pending.current&&!flight.current)void load();};
  const flush=()=>{editor()?.blur();void saveRef.current();};
  const hidden=()=>{if(document.visibilityState==='hidden')flush();};
  const unload=(e:BeforeUnloadEvent)=>{editor()?.blur();if(pending.current){flush();e.preventDefault();e.returnValue='';}};
  window.addEventListener(CHANGED,refresh);window.addEventListener('focus',refresh);window.addEventListener('pagehide',flush);document.addEventListener('visibilitychange',hidden);window.addEventListener('beforeunload',unload);
  return()=>{mounted.current=false;clearTimeout(timer.current);window.removeEventListener(CHANGED,refresh);window.removeEventListener('focus',refresh);window.removeEventListener('pagehide',flush);document.removeEventListener('visibilitychange',hidden);window.removeEventListener('beforeunload',unload);void saveRef.current();};
 },[]);
 return {state,loaded,dirty,saving,error,setError,edit,replace,save,load};
}
