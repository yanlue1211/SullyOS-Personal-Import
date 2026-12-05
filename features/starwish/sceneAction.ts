import {readState} from './storage';
import {sceneBottles} from './scene';
export interface SceneWishAction {charId:string;bottleId:string;operationId:string}
export async function sceneWishPrompt(characters:Array<{id:string;name:string}>):Promise<string>{
 const catalog=[];
 for(const c of characters){if(!(await readState(c.id)).enabled)continue;const bottles=await sceneBottles(c.id,'char');if(bottles.length)catalog.push({charId:c.id,name:c.name,bottles});}
 return catalog.length?'【当面拆星星】\n你可以根据当前情境自行决定拆一颗对方写的星星，不必每轮拆。仅使用下列可拆瓶。决定拆时，先写剧情，停在准备动手拆开的动作处，末尾输出 <星愿瓶>{"action":"open","charId":"角色ID","bottleId":"瓶ID","count":1}</星愿瓶> 并结束本轮。实际纸条尚未知，不提前编写纸条内容或读后反应；真实原文随后展示，下轮再承接。每轮仅一个动作。\n可拆目录（不含未拆正文）：'+JSON.stringify(catalog):'';
}
/** Parse only a single closed open command. Text after it is never a read reaction. */
export function takeSceneWishAction(raw:string,characters:Array<{id:string}>,enabled=true):{text:string;action?:SceneWishAction;error?:string}{
 const start=raw.search(/<星愿瓶\s*>/);if(start<0)return {text:raw};
 const text=raw.slice(0,start).trim();
 try{
  const tail=raw.slice(start),match=tail.match(/^<星愿瓶\s*>([\s\S]*?)<\/星愿瓶\s*>\s*$/);
  if(!enabled||!match||!text)throw Error('现场拆阅指令不完整或当前场景不支持');
  const a=JSON.parse(match[1]);const charId=a.charId||(characters.length===1?characters[0].id:'');
  if(a.action!=='open'||!characters.some(c=>c.id===charId)||typeof a.bottleId!=='string'||!a.bottleId||('count'in a&&a.count!==1)||Object.keys(a).some(k=>!['action','charId','bottleId','count'].includes(k)))throw Error('现场仅支持当前角色每次拆一颗星星');
  return {text,action:{charId,bottleId:a.bottleId,operationId:crypto.randomUUID()}};
 }catch(e){return {text,error:e instanceof Error?e.message:String(e)};}
}
