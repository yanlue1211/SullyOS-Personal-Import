import {ApplicationErrorReport} from "../../utils/networkFailureDiagnosis";
import {formatUnknownError} from "../../utils/errorSelfCheck";
import {redactRelayTokensInText} from "../../utils/networkRequestSource";

export function activityErrorReason(error:unknown):string{
  if(error instanceof SyntaxError)return "模型返回的动作 JSON 格式无效";
  return redactRelayTokensInText(formatUnknownError(error,"一隅操作失败")).trim().slice(0,1000)||"一隅操作失败";
}
export function isBenignActivityReplay(reason:string):boolean{
  return /^本次音乐活动(?:先前调用已完成|先前调用尚无结果)，不重复请求/.test(reason);
}
export function needsSongChoice(reason:string):boolean{
  return /歌曲不在可选来源|歌曲版本不明确|歌曲不在本轮目录|歌曲搜索没有返回有效结果|没有可选歌曲|歌曲ID未在授权来源确认/.test(reason);
}
// Fixed factual receipt only; never feed arbitrary provider error text back into model context.
export function failureFact(reason:string):string{
  if(needsSongChoice(reason))return "本次指定歌曲未能唯一确认或找不到可用版本，未放入该歌曲。若仍想唱这首，直接问User歌名、歌手或具体版本，也可请User提供可用音源；不要擅自换版本或重复提交。";
  if(/简谱/.test(reason))return "本次原创清唱简谱不合法或缺失，未保存这次清唱草稿。";
  return "本次一隅动作执行失败或未完成；已经成功的部分保留，失败部分不能当作已完成。";
}
const receipts=new Map<string,{generation:string;at:number;fact:string}>();
export function rememberActivityFailure(charId:string,generation:string,reason:string){
  if(!generation)return;
  receipts.delete(charId);
  receipts.set(charId,{generation,at:Date.now(),fact:failureFact(reason)});
  while(receipts.size>64)receipts.delete(receipts.keys().next().value!);
}
export function clearActivityFailure(charId:string,generation:string){
  if(receipts.get(charId)?.generation===generation)receipts.delete(charId);
}
export function recentActivityFailure(charId:string,generation:string){
  const r=receipts.get(charId);
  if(!r)return "";
  if(r.generation!==generation||Date.now()-r.at>30*60_000){receipts.delete(charId);return "";}
  return r.fact;
}
// The original status-bar red error indicator consumes non-silent system logs.
// No blocking ErrorDialog, duplicate toast, or new UI.
export function reportActivityFailure(actor:string,stage:"动作提交"|"后续活动",error:unknown,visible=true){
  const reason=activityErrorReason(error),title="一隅"+stage+"失败";
  if(isBenignActivityReplay(reason))return "";
  if(visible){
    const charName=redactRelayTokensInText(actor).slice(0,120);
    console.error(new ApplicationErrorReport("一隅",{
      title:title+" · "+charName,
      action:reason+(needsSongChoice(reason)?"\n请确认准确歌名、歌手或版本。":"")
    },{category:"yiyu",appName:"一隅",charName,purpose:stage,attributionMode:"explicit"}));
  }
  return reason;
}

 // Each local reply run has its own identity; UUID-bearing remote deliveries
 // and callers without a run retain their original replay keys.
const localActivityRequests=new WeakMap<object,string>();
export function activityRequestId(run:{uuid?:string}|undefined,fallback:string):string{
  if(!run)return fallback;
  if(run.uuid)return run.uuid;
  let id=localActivityRequests.get(run);
  if(!id){id="local:"+crypto.randomUUID();localActivityRequests.set(run,id);}
  return id;
}
