import type {CompanionVideoApiConfig} from '../types';
import {createCompanionClipRecorder,prepareCompanionMp4} from './companion/capture';
import {observeCompanionVideo,observationText} from './companion/vision';
/** Clone video tracks only; never stop or reconfigure the call's original camera/mic. */
export async function understandLiveVideo(stream:MediaStream,api:CompanionVideoApiConfig,signal:AbortSignal,owner?:{id?:string;name?:string}){
 const run=new AbortController();const cancel=()=>run.abort(signal.reason);signal.throwIfAborted();signal.addEventListener('abort',cancel,{once:true});
 try{
  const record=createCompanionClipRecorder(stream,run.signal,api.provider==='minimax'||api.provider==='minimax-overseas');
  const clip=await prepareCompanionMp4(await record(),run.signal);
  const observation=await observeCompanionVideo(clip,api,owner?.id??'',owner?.name??'',run.signal);
  return observationText(observation)+'\n此视频无音轨；本轮声音仅依据既有独立语音识别材料，不补猜声音。';
 }finally{run.abort();signal.removeEventListener('abort',cancel);}
}
