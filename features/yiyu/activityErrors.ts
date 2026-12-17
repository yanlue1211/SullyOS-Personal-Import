import {formatUnknownError} from "../../utils/errorSelfCheck";
import {redactRelayTokensInText} from "../../utils/networkRequestSource";

export function activityErrorReason(error:unknown):string{
  if(error instanceof SyntaxError)return "模型返回的动作 JSON 格式无效";
  return redactRelayTokensInText(formatUnknownError(error,"一隅操作失败")).trim().slice(0,1000)||"一隅操作失败";
}
export function needsSongChoice(reason:string):boolean{
  return /歌曲不在可选来源|歌曲版本不明确|歌曲不在本轮目录|歌曲搜索没有返回有效结果|没有可选歌曲/.test(reason);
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
type FailureUI={showError?:(title:string,details:string)=>void;addToast:(message:string,type:"error")=>void};
export function reportActivityFailure(ui:FailureUI,actor:string,stage:"动作提交"|"后续活动",error:unknown){
  const reason=activityErrorReason(error),title="一隅"+stage+"失败";
  const details=reason+"\n角色："+redactRelayTokensInText(actor).slice(0,120)+"\n阶段："+stage+
    (needsSongChoice(reason)?"\n请确认准确歌名、歌手或版本，也可以换一首歌。":"")+
    "\n已成功的操作保留，不会自动重试失败动作。";
  if(ui.showError)ui.showError(title,details);else ui.addToast(title+"："+reason,"error");
  return reason;
}
