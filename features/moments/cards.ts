import {getLocalDateKey} from '../../utils/localDate';
import {projectPost,postText} from './permissions';
import {result,type Config,type Post} from './schema';
export interface ActivityCardPart {postId:string;text:string;displayText?:string;post?:Post;events?:string[];commentIds?:string[]}
/** User-facing event times use the device zone, with an offset for unambiguous model input. */
export function activityTime(value:string|number):string {
 const date=new Date(value);if(!Number.isFinite(date.getTime()))return String(value);
 const pad=(n:number)=>String(n).padStart(2,'0'),offset=-date.getTimezoneOffset();
 return `${getLocalDateKey(date)} ${pad(date.getHours())}:${pad(date.getMinutes())} (UTC${offset>=0?'+':'-'}${pad(Math.floor(Math.abs(offset)/60))}:${pad(Math.abs(offset)%60)})`;
}
export const activityCardText=(parts:ActivityCardPart[],at:string)=>`[私人朋友圈活动记录 · ${activityTime(at)}]\n【经历记录，不是聊天台词；按原有规则判断是否值得记忆，不额外提高重要性。】\n`+parts.map(p=>p.text).join('\n\n');
export async function saveActivityCard(tx:IDBTransaction,c:Config,owner:string,eventId:string,entries:{post:Post;events:string[];commentIds?:string[]}[],sources?:ReadonlyMap<string,Post>):Promise<boolean>{
 if(!entries.length)return false;
 const messages=tx.objectStore('messages'),deliveryId=`moments:${owner}:activity:${eventId}`;
 if(await result(messages.index('charId_deliveryId').get([owner,deliveryId])))return false;
 const parts:ActivityCardPart[]=entries.flatMap(entry=>{
  const view=projectPost(c,owner,entry.post);if(!view)return [];
  const part=renderActivityPart(view,entry.events,entry.commentIds);
  // Freeze only this viewer's source at this revision. Never reopen a post from chat.
  const source=sources?.get(view.id);
  const full=source && source.revision===view.revision && projectPost(c,owner,source);
  if(full && full.owner===view.owner){
   const comments=new Map(full.comments.map(x=>[x.id,x]));
   const display={...view,text:full.text,media:full.media,
    comments:view.comments.map(x=>comments.get(x.id)??x)};
   const text=renderActivityPart(display,entry.events,entry.commentIds).text;
   if(text!==part.text)part.displayText=text;
  }
  return [part];
 });
 if(!parts.length)return false;
 const at=new Date().toISOString();messages.add({charId:owner,role:'system',type:'moments_card',timestamp:Date.now(),content:activityCardText(parts,at),metadata:{source:'moments',deliveryId,momentsPostIds:parts.map(p=>p.postId),momentsActivityParts:parts,momentsActivityAt:at,...(parts.length===1?{momentsPostId:parts[0].postId}:{})}});return true;
}

/** Ancestors first; shared parents appear once, unrelated branches never enter new cards. */
export function activityCommentChain(view:Post,ids:string[]):Post['comments']{
 const byId=new Map(view.comments.map(x=>[x.id,x])),selected=new Set<string>(),visiting=new Set<string>();
 const ordered:Post['comments']=[];
 const visit=(id:string)=>{
  const comment=byId.get(id);if(!comment||selected.has(id)||visiting.has(id))return;
  visiting.add(id);if(comment.replyTo)visit(comment.replyTo);visiting.delete(id);
  selected.add(id);ordered.push(comment);
 };
 ids.forEach(visit);return ordered;
}
export function renderActivityPart(view:Post,events:string[],commentIds?:string[]):ActivityCardPart{
 if(commentIds!==undefined)view={...view,likes:[],comments:activityCommentChain(view,commentIds)};
 const comments=view.comments.map(x=>{const parent=x.replyTo&&view.comments.find(y=>y.id===x.replyTo);return `[${activityTime(x.at)}] ${x.name}${parent?' 回复 '+parent.name:''}：${x.text}`;}).join('\n');
 return {postId:view.id,post:structuredClone(view),events:[...events],...(commentIds!==undefined?{commentIds:[...new Set(commentIds)]}:{}),text:`${events.join('；')}\n[发布于 ${activityTime(view.at)}] ${postText(view)}\n${comments}\n动态ID：${view.id}`};
}
