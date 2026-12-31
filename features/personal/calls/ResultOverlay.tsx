import {callVars, resolveCallSkin} from './skins';
import {chatCharacterDisplayName} from '../../../utils/characterRemark';
import React, {useEffect,useState} from 'react';
import {createPortal} from 'react-dom';
import {Phone,VideoCamera} from '@phosphor-icons/react';
import {useOS} from '../../../context/OSContext';
import {useLocalBackHandler} from '../../../hooks/useLocalBackHandler';
import {AppID} from '../../../types';
import TokenImg from '../../../components/os/TokenImg';
import {isLocalCallActive,readIncomingCall} from './incoming';
import {RESULT,REDIAL,queueRedial,labels,type Result,type Target} from './results';

export default function ResultOverlay() {
  const {theme,characters,enterConversation,openApp,setActiveCharacterId,suspendedCall,addToast}=useOS();
  const [result,setResult]=useState<Result>();
  const char=characters.find(c=>c.id===result?.charId);
  const back=()=>{
    setResult(undefined);
    if (char) enterConversation(char.id,false);
    return true;
  };
  useLocalBackHandler(back,100,!!char);
  const redial=({charId,mode}:Target)=>{
    if (isLocalCallActive() || suspendedCall || readIncomingCall()) {
      addToast('请先结束当前通话','info');
      return;
    }
    if (!characters.some(c=>c.id===charId)) return;
    setResult(undefined);
    queueRedial({charId,mode});
    setActiveCharacterId(charId);
    openApp(AppID.Call);
  };
  useEffect(()=>{
    const show=(event:Event)=>setResult((event as CustomEvent<Result>).detail);
    const launch=(event:Event)=>redial((event as CustomEvent<Target>).detail);
    window.addEventListener(RESULT,show);
    window.addEventListener(REDIAL,launch);
    return ()=>{
      window.removeEventListener(RESULT,show);
      window.removeEventListener(REDIAL,launch);
    };
  },[characters,suspendedCall,openApp]);
  if (!char || !result) return null;
  const skin=resolveCallSkin(theme,char.id);
  const video=result.mode==='video';
  const Icon=video?VideoCamera:Phone;
  return createPortal(<div className="fixed inset-0 z-[9999] grid place-items-center bg-slate-950/45 backdrop-blur-lg p-6">
    <section role="dialog" aria-modal="true" aria-label="通话结果" style={callVars(skin)} className={skin?'tel-result w-full max-w-xs text-center p-6':"w-full max-w-xs rounded-[32px] bg-gradient-to-b from-emerald-50 via-white to-teal-50 text-center text-emerald-950 p-6 shadow-2xl border border-white"}>
      <div className="mx-auto mt-3 h-20 w-20 rounded-full ring-4 ring-white bg-emerald-100 shadow-lg overflow-hidden grid place-items-center text-2xl">
        {char.avatar?<TokenImg value={char.avatar} className="w-full h-full object-cover" alt=""/>:char.name.slice(0,1)}
      </div>
      <h2 className="mt-5 text-xl truncate">{skin?chatCharacterDisplayName(char):char.name}</h2>
      <p className="flex items-center justify-center gap-2 mt-2 text-sm text-emerald-900/75"><Icon size={18}/>{video?'视频':'语音'}通话 · {labels[result.outcome]}</p>
      <button className="mt-7 w-full rounded-full py-3 bg-emerald-600 text-white flex items-center justify-center gap-2" onClick={()=>redial(result)}><Icon size={19} weight="fill"/>重新拨打</button>
      <button className="mt-2 py-3 text-sm w-full" onClick={back}>返回聊天</button>
    </section>
  </div>,document.body);
}
