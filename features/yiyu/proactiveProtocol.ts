/** Environment-neutral contract for an optional private activity alongside an existing AMSG2 fire.
 * No execution, quota, API or permission is granted by parsing text.
 * The caller must recheck the live owner/generation and reserve the independent API before acting.
 */
export interface ProactiveYiyuIntent {generation:string;idea:string}
export const YIYU_LEGACY_DRAWING_GUIDE="真实涂鸦使用type=doodle，text写画面描述，drawing写笔迹数组，例如[{\"color\":\"#789477\",\"width\":3,\"points\":[[20,20],[80,80]]}]。坐标整数0至256、笔粗1至12、最多40笔512点；可用shape=ellipse（外接框两角）、curve（起点、两个控制点、终点）、polygon（至少三点）、fill六位十六进制颜色、opacity 0至1、layer -40至40、sketch true、ratio wide/tall。没有drawing只算描述，不输出SVG/HTML源码。";
export const YIYU_SVG_GUIDE = `真正画画优先使用静态 SVG：drawing 为 {"svg":"<svg viewBox='0 0 320 400'><defs><linearGradient id='sky' x2='0' y2='1'><stop offset='0' stop-color='#314668'/><stop offset='1' stop-color='#F9CAA6'/></linearGradient></defs><rect width='320' height='400' fill='url(#sky)'/><path d='M20 320 Q100 220 160 310 T300 300' fill='#788C84'/></svg>"}（只是语法示例，不要照抄画面）。根据你要画的对象选择画幅和视角，先确定主体轮廓、位置、重心与比例，再用流畅的贝塞尔曲线、色块、局部细节、柔和的明暗和留白画出完整有层次的画面。配色随心境自然变化，笔触和构图符合自己的审美；人物注意五官、发型、姿态、辨识度，复杂物体把轮廓、阴影、反光和纹理分层，而非几根抽象线条或文字冒充画。可画简笔、漫画或精致插画，不限定一种风格。允许 svg(viewBox，宽高最多1200、宽高比1:4至4:1)、g、path、rect、circle、ellipse、line、polyline、polygon、text/tspan、defs、linearGradient/radialGradient/stop；支持 fill/stroke(十六进制色、none、仅本地渐变 url(#id))、opacity、stroke-width、stroke-dasharray、transform、字体通用族。最多240元素、9层、24000字符；仅单一闭合SVG，不用 CSS/style、class、script、外部资源、image、use、filter、mask、foreignObject、动画、链接或注释，属性用引号；渐变定义须有唯一ID，所有引用须存在。JSON内SVG使用单引号写属性，不输出Markdown。避免过多重复路径，预算内完成整个画面与闭合标签；没有真实 drawing 仅算描述。`;
export const YIYU_CAPTION_GUIDE='text 是完整原画描述，专供原件阅读；另用 caption 写你自己对这幅画想留的一句简短的话（120字以内、单行，可空），自然像你本人说话，不复述颜色、构图或画面说明。';
export const YIYU_DRAWING_GUIDE = '真实涂鸦使用 type=doodle，drawing 存绘画。'+YIYU_CAPTION_GUIDE+YIYU_SVG_GUIDE;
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
