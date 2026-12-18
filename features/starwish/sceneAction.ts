import {cardText,readState} from './storage';
import type {Message} from '../../types';
import {DB} from '../../utils/db';
import {appendPaperColors} from './paperColor';
import type {Actor,Outcome} from './model';
import type {WishScene} from './scene';
import {sceneBottles} from './scene';
export interface SceneWishAction {charId:string;bottleId:string;operationId:string}
type SceneActor={id:string;name:string};
function belongsToScene(message:Message,scene:WishScene):boolean {
 return message.charId===scene.scopeId&&!message.groupId&&message.metadata?.source===scene.source
  &&(scene.source==='date'?!!scene.dateEncounterId&&message.metadata?.dateEncounterId===scene.dateEncounterId
   :!!scene.theaterId&&message.metadata?.theaterId===scene.theaterId);
}
/** Only real, shared open receipts after the last saved scene reply are pending.
 * ID order is the durable commit order, including same-timestamp events. Never read unopened state.
 */
export function pendingSceneWishPrompt(rows:Message[],scene:WishScene,characters:SceneActor[]):string{
 const receipts:string[]=[];
 for(const m of [...rows].sort((a,b)=>b.id-a.id)){
  if(!belongsToScene(m,scene))continue;
  if(m.role==='assistant'&&m.content?.trim())break;
  if(m.role!=='system'||m.type!=='starwish_card'||m.metadata?.sceneWish!==true)continue;
  const actor=characters.find(c=>c.id===m.metadata?.sceneWishCharId);
  const event=m.metadata?.wishEvent as (Outcome & {actor?:Actor})|undefined;
  if(!actor||event?.action!=='open'||event.privateRead!==false||!['user','char'].includes(event.actor||'')||!event.stars?.length||!event.stars.every(s=>s.openedAt&&s.author!==event.actor))continue;
  receipts.push('【'+actor.name+'的现场星愿瓶】\n'+(event.actor==='char'?actor.name:'User')+'已经当面拆开，以下是真实纸条：\n'+appendPaperColors(cardText(event),event.stars));
 }
 if(!receipts.length)return '';
 return '【刚完成的现场拆阅 · 本轮承接】\n以下动作已经发生，不是拆阅请求。结合User本轮言行，自然承接实际读到的纸条和现场发展；讨论、回应或回顾这些纸条无需再拆，不要用新拆阅代替对当前情境的回应。无需逐条发表感想。若当前情境确实要拆另一颗，才使用新动作。\n'+receipts.reverse().join('\n\n');
}
/** Date's display and memory windows can omit the just-opened card. Read only the
 * current scene's trailing source pages, independently of recall/HWM.
 * Reroll stops before the replaced reply; a failed request saves no assistant.
 */
export async function datePendingSceneWishPrompt(scene:WishScene,characters:SceneActor[],beforeId?:number):Promise<string>{
 if(scene.source!=='date'||!scene.dateEncounterId)return '';
 const tail:Message[]=[];
 let before=beforeId;
 for(;;){
  const page=await DB.getRecentMessagesByCharIdAndSource(scene.scopeId,'date',64,before);
  let reachedReply=false;
  for(const m of [...page].reverse()){
   if(!belongsToScene(m,scene))continue;
   tail.push(m);
   if(m.role==='assistant'&&m.content?.trim()){reachedReply=true;break;}
  }
  if(reachedReply||page.length<64)break;
  before=page[0].id;
 }
 return pendingSceneWishPrompt(tail,scene,characters);
}
/** Story normally has real history before the pending turn. Without a history
 * slot, place the transient reminder after that turn so native Anthropic
 * does not fold the paper into its fixed top-level system.
 */
export function insertStorySceneWishContext<T extends {role:string;content:any}>(messages:T[],prompt:string,pendingIndex:number):void{
 if(!prompt)return;
 const hasConversation=messages.slice(0,pendingIndex).some(m=>m.role==='user'||m.role==='assistant');
 messages.splice(hasConversation?pendingIndex:pendingIndex+1,0,{role:'system',content:prompt} as T);
}
export async function sceneWishPrompt(characters:SceneActor[]):Promise<string>{
 const catalog=[];
 for(const c of characters){if(!(await readState(c.id)).enabled)continue;const bottles=await sceneBottles(c.id,'char');if(bottles.length)catalog.push({charId:c.id,name:c.name,bottles});}
 return catalog.length?'【当面拆星星】\n已拆纸条可以直接讨论、回应或回顾，不需要再次拆阅。只有当前情境确实想打开另一颗尚未拆阅的星星时，才使用下列可拆瓶。拆新星星是新的动作，不必每轮拆。决定拆时，先写剧情，停在准备动手拆开的动作处，末尾输出 <星愿瓶>{"action":"open","charId":"角色ID","bottleId":"瓶ID","count":1}</星愿瓶> 并结束本轮。实际纸条尚未知，不提前编写纸条内容或读后反应；真实原文随后展示，下轮再承接。每轮仅一个动作。\n可拆目录（不含未拆正文）：'+JSON.stringify(catalog):'';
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
