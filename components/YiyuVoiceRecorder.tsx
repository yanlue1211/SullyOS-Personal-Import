import React,{useEffect,useRef,useState} from "react";
import type {APIConfig} from "../types";
import {startStt,resolveSttProvider,isSttProviderConfigured,type SttSession} from "../utils/speechToText";
import {checkMediaAccess,preflightMediaBytes,reserveMediaRequest} from "../features/yiyu/mediaRequests";
import {finishCall} from "../features/yiyu/storage";
import {leaveRecordedVoice} from "../features/yiyu/mediaRetention";

/** User-only microphone flow. Preserve only the actual WAV paired with the
 * provider's completed transcript. Native text-only STT cannot fake a file. */
export default function YiyuVoiceRecorder({charId,generation,title,api,onSaved}:{charId:string;generation:string;title:string;api:APIConfig;onSaved:()=>void}){
  const [state,setState]=useState<"idle"|"starting"|"recording"|"transcribing"|"ready"|"saving">("idle");
  const [result,setResult]=useState<{blob:Blob;text:string}>();
  const [error,setError]=useState("");
  const session=useRef<SttSession>(),epoch=useRef(0),lock=useRef(false);
  const requestId=useRef(crypto.randomUUID());
  useEffect(()=>()=>{epoch.current++;session.current?.cancel?.();session.current=undefined},[]);
  const record=async()=>{
    if(lock.current)return;
    lock.current=true;setState("starting");setError("");setResult(undefined);
    const token=++epoch.current,active=()=>epoch.current===token;
    requestId.current=crypto.randomUUID();
    let callId:string|undefined,success=false;
    try{
      const provider=resolveSttProvider(api);
      if(!provider||provider==="browser"||!isSttProviderConfigured(provider,api))throw Error("请先配置能保留录音的API转写服务");
      if(api.sttProvider&&api.sttProvider!==provider)throw Error("当前选择的转写服务未配置完成");
      await preflightMediaBytes(charId,generation,2*1024*1024);
      if(!active())return;
      const started=await startStt("zh-CN",{
        beforeTranscribe:async()=>{
          if(!active())throw Error("录音已取消");
          const call=await reserveMediaRequest(charId,generation,"STT · "+provider);
          callId=call.id;
        },
        onTranscribing:working=>{if(working&&active())setState("transcribing")},
        onRecordedTranscript:(blob,text)=>{
          success=true;
          if(active()){setResult({blob,text});setState("ready")}
        },
        onError:message=>{if(active()){setError(message);setState("idle")}},
        onEnd:()=>{
          const id=callId;
          if(id)void finishCall(charId,id,success?"success":"failed",success?undefined:"录音转写未完成").catch(()=>{});
          if(active()){session.current=undefined;lock.current=false;if(!success)setState("idle")}
        },
      },api);
      if(!active()){started.cancel?.();return}
      session.current=started;
      setState(previous=>previous==="starting"?"recording":previous);
    }catch(e){
      if(active()){setError(e instanceof Error?e.message:String(e));setState("idle");lock.current=false}
    }
  };
  const save=async()=>{
    if(!result||lock.current)return;
    lock.current=true;setState("saving");setError("");
    const token=epoch.current;
    try{
      await checkMediaAccess(charId,generation);
      await leaveRecordedVoice(charId,{...result,title,generation,requestId:requestId.current});
      if(epoch.current===token)onSaved();
    }catch(e){
      if(epoch.current===token){setError(e instanceof Error?e.message:String(e));setState("ready")}
    }finally{lock.current=false}
  };
  return <section className="yy-media-management">
    <p>录一段语音（最长60秒），结束后用已配置的语音转写API识别。实际录音和转写一起保存；只在TA主动阅读时才知晓。</p>
    {(state==="idle"||state==="ready")&&<button type="button" onClick={()=>void record()}>{result?"重新录制（重新转写）":"开始录音"}</button>}
    {state==="starting"&&<p>正在申请麦克风权限…</p>}
    {state==="recording"&&<button type="button" onClick={()=>session.current?.stop()}>结束录音并转写</button>}
    {state==="transcribing"&&<p>正在转写录音…</p>}
    {state==="ready"&&result&&<><p style={{whiteSpace:"pre-wrap"}}>{result.text}</p><button type="button" onClick={()=>void save()}>留下这段语音</button></>}
    {state==="saving"&&<p>正在保存录音…</p>}
    {error&&<p role="status">{error}</p>}
  </section>;
}
