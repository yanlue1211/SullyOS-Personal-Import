import type {APIConfig} from "../../types";
import {canSynthesizeSpeech,cleanTextForTtsProvider,synthesizeSpeechDetailed} from "../../utils/ttsRouter";
import {resolveTtsProvider} from "../../utils/ttsProvider";
import {getItem,getSpaceContext,finishCall} from "./storage";
import {readOwnedMedia,attachOwnedMedia} from "./mediaRetention";
import {checkMediaAccess,preflightMediaBytes,reserveMediaRequest} from "./mediaRequests";
import {normalizeSongAudio} from "../../utils/audioApi";

const active=new Map<string,Promise<Blob>>();
/** Private, explicit User playback preparation; one outstanding take per item.
 * Cache hit does not consume a paid request. No new shared cache ownership. */
export function generateOwnedSpeech(charId:string,itemId:string,api:APIConfig,signal:AbortSignal):Promise<Blob>{
  const key=JSON.stringify([charId,itemId]);
  const old=active.get(key);
  if(old)return old;
  const work=async()=>{
    signal.throwIfAborted();
    const item=await getItem(charId,itemId);
    if(item.author!=="char"||item.type!=="voice")throw Error("只能生成角色留下的朗读语音");
    const existing=await readOwnedMedia(charId,itemId);
    if(existing)return existing;
    const space=await getSpaceContext(charId);
    if(!space)throw Error("空间已关闭");
    const generation=space.generation;
    const char=await checkMediaAccess(charId,generation);
    // MiniMax legacy router may use the main LLM key. An independent space
    // must not send that credential to a different service by accident.
    const provider=resolveTtsProvider(api);
    if(provider==="minimax"&&!api.minimaxApiKey?.trim())throw Error("请在其他API配置独立MiniMax语音Key");
    if(!canSynthesizeSpeech(char,api))throw Error("请配置当前语音服务及该角色音色");
    const spoken=cleanTextForTtsProvider(item.text,api);
    if(!spoken.trim()||spoken.length>1800)throw Error("单条朗读需为1至1800字符");
    await preflightMediaBytes(charId,generation,1);
    let callId:string|undefined,url="";
    try{
      signal.throwIfAborted();
      const audio=await synthesizeSpeechDetailed(item.text,char,api,{
        skipSharedCacheWrite:true,noRetry:true,
        beforeSynthesis:async()=>{
          signal.throwIfAborted();
          const fresh=await checkMediaAccess(charId,generation);
          const current=await getItem(charId,itemId);
          if(current.at!==item.at||current.text!==item.text||current.author!=="char"||current.type!=="voice"||
            JSON.stringify(fresh.voiceProfile)!==JSON.stringify(char.voiceProfile))throw Error("内容或音色已变化");
          callId=(await reserveMediaRequest(charId,generation,"TTS · "+resolveTtsProvider(api))).id;
          signal.throwIfAborted();
        },
      });
      url=audio.url;
      if(!audio.blob)throw Error("语音已返回但没有可持久保存的音频，请检查音频下载权限");
      const blob=await normalizeSongAudio(audio.blob);
      if(callId){await finishCall(charId,callId,"success");callId=undefined}
      signal.throwIfAborted();
      const fresh=await checkMediaAccess(charId,generation);
      if(JSON.stringify(fresh.voiceProfile)!==JSON.stringify(char.voiceProfile))throw Error("角色音色已变化");
      await attachOwnedMedia(charId,itemId,blob,"speech",item.text,generation,item.at);
      return blob;
    }catch(e){
      if(callId)await finishCall(charId,callId,"failed","角色语音未完成").catch(()=>{});
      throw e;
    }finally{if(url.startsWith("blob:"))URL.revokeObjectURL(url)}
  };
  const run=()=>work();
  // Cross-tab serialization when supported; transaction still enforces no overwrite.
  const promise=(typeof navigator!=="undefined"&&navigator.locks?.request
    ? navigator.locks.request("yiyu-voice:"+key,run):run()).finally(()=>active.delete(key));
  active.set(key,promise);
  return promise;
}
