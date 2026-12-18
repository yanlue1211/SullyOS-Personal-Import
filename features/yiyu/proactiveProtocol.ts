/** Environment-neutral contract for an optional private activity alongside an existing AMSG2 fire.
 * No execution, quota, API or permission is granted by parsing text.
 * The caller must recheck the live owner/generation and reserve the independent API before acting.
 */
export interface ProactiveYiyuIntent {generation:string;idea:string}
export const YIYU_DRAWING_GUIDE="真实涂鸦使用type=doodle，text写画面描述，drawing写笔迹数组，例如[{\"color\":\"#789477\",\"width\":3,\"points\":[[20,20],[80,80]]}]。坐标整数0至256、笔粗1至12、最多40笔512点；可用shape=ellipse（外接框两角）、curve（起点、两个控制点、终点）、polygon（至少三点）、fill六位十六进制颜色、opacity 0至1、layer -40至40、sketch true、ratio wide/tall。没有drawing只算描述，不输出SVG/HTML源码。";
export function proactiveYiyuGuide(name:string,description:string,generation:string):string{
 if(!/^[\w-]{1,100}$/.test(generation))throw Error('空间授权无效');
 return '\n【你的一隅】'+name+'：'+description+
   '\n这次若有独立创作的念头，可以去自己的空间留作品，也可以正常联系对方；想去才去，不打卡。仅在真想创作时另起一行输出'+
   '<一隅创作>'+JSON.stringify({generation,idea:'自己的具体创作想法'})+'</一隅创作>。'+
   '这不是聊天卡片或聊天正文，只传创作念头，不传源码。可以只创作不说话，或正常说话并附动作；没有念头就不输出动作。'+
   '实际完成后才算留下作品，不提前声称已完成，不向对方播报私下活动。';
}
/** Invalid/duplicate/stale commands never turn into bubbles. Explicit incomplete
 * markers suppress the uncertain suffix; ordinary dialogue before them survives. */
export function extractProactiveYiyuIntent(raw:string,authorizedGeneration?:string):{text:string;intent?:ProactiveYiyuIntent}{
 const tag=/<一隅创作\s*>/g;
 const openings=[...raw.matchAll(tag)];
 if(!openings.length)return {text:raw};
 const matches=[...raw.matchAll(/<一隅创作\s*>([\s\S]*?)<\/一隅创作\s*>/g)];
 const text=raw.replace(/<一隅创作\s*>[\s\S]*?(?:<\/一隅创作\s*>|$)/g,'').trim();
 if(!authorizedGeneration||openings.length!==1||matches.length!==1)return {text};
 try{
   const v=JSON.parse(matches[0][1]);
   if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).some(k=>!['generation','idea'].includes(k))||
      v.generation!==authorizedGeneration||typeof v.idea!=='string'||!v.idea.trim()||v.idea.length>500||
      /<\/?(?:svg|html|script|style|yiyu-[\w-]+)\b|\[\/?html\]/i.test(v.idea))return {text};
   return {text,intent:{generation:authorizedGeneration,idea:v.idea.trim()}};
 }catch{return {text};}
}
