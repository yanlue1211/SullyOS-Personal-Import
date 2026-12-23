/** Shared by browser and Worker. No DOM, DB or model dependencies. */
import {sanitizeForBubble,sanitizeIntoSegments} from '../../utils/sanitize';
export type Actor = 'user' | 'char';
export const SHAPES = { classic:'软木塞瓶', shell:'海螺瓶', lollipop:'棒棒糖瓶', star:'五角星瓶', bear:'小熊头瓶', moon:'月亮瓶', heart:'爱心瓶' } as const;
export type Shape = keyof typeof SHAPES;
export const PALETTES = {
 strawberry: {name:'草莓牛奶',colors:['#fff4ed','#f8bdd2','#df7caa'],bg:'#f7dfeb',ink:'#88556d'},
 soda: {name:'海盐汽水',colors:['#a7d6f1','#b4e7df','#fafcff'],bg:'#dceef5',ink:'#4f778d'},
 honey: {name:'蜂蜜布丁',colors:['#ffe5a3','#f8bd94','#fff7df'],bg:'#faebd1',ink:'#947142'},
 grape: {name:'葡萄软糖',colors:['#cbb3ee','#e8bcd8','#fff5ec'],bg:'#e9dff2',ink:'#77618b'},
 matcha: {name:'抹茶奶盖',colors:['#d4e9b7','#9fbb8c','#fff6e1'],bg:'#e5eddb',ink:'#627957'},
 sunset: {name:'晚霞',colors:['#f1b8c7','#f8c59d','#cbb9e7'],bg:'#f5e1e3',ink:'#946975'},
 rainbow: {name:'彩虹糖',colors:['#f4b9cc','#ead99f','#b5dcb8','#a6cde4','#c9b2e3'],bg:'#f1e7ee',ink:'#826c85'},
 night: {name:'星空',colors:['#647aa7','#e8eaf4','#c7b7e4'],bg:'#c6cce1',ink:'#4a557c'},
} as const;
export type Palette = keyof typeof PALETTES;
export interface StarNote { id:string; author:Actor; text:string; at:number }
export interface Star { id:string; author:Actor; text:string; color:string; writtenAt:number; openedAt?:number; charCollectedAt?:number; fulfilledAt?:number; notes?:StarNote[] }
export interface Bottle { id:string; charId:string; name:string; albumName?:string; kind:'shared'|'gift'; owner:Actor; shape:Shape; palette:Palette; colors:string[]; userColors?:string[]; charColors?:string[]; capacity:number; createdAt:number; firstWrittenAt?:number; giftedAt?:number; archivedAt?:number; purpose:string; summary:string; stars:Star[] }
export interface WishState { cloudLinked?:boolean; cloudScope?:string; charCollectionName?:string; version:1; charId:string; revision:number; enabled:boolean; theme:Palette; bottles:Bottle[]; operations:Record<string,{at:number;result:Outcome}> }
export type Action = {action:'refold';bottleId:string;openId:string;starId:string} | {action:'rename';bottleId:string;name:string;target?:'bottle'|'album'} | {action:'annotate';bottleId:string;starId:string;text:string} | { action:'create'; name:string; kind:'shared'|'gift'; capacity:number; shape:Shape; palette:Palette; purpose?:string } | {action:'write'; bottleId:string; texts:string[]; colors?:string[]; summary?:string} | {action:'open';bottleId:string; count?:number|'all';starIds?:string[];leadIn?:string[]} | {action:'gift'|'archive';bottleId:string} | {action:'share'|'fulfill';bottleId:string;starIds:string[]} | {action:'review';bottleId:string;starIds?:string[];offset?:number;limit?:number} | {action:'collect';bottleId:string;starIds?:string[];quote?:string;collectionName?:string} | {action:'collection';name:string} | {action:'list'} | {action:'settings';enabled?:boolean;theme?:Palette} | {action:'beautify';bottleId:string;name?:string;albumName?:string;shape?:Shape;palette?:Palette;colors?:string[];userColors?:string[];charColors?:string[]};
export interface Outcome { reviewIds?:string[]; reviewCount?:number; reviewTotal?:number; nextOffset?:number; action:Action['action']; bottleId?:string; title:string; detail:string; stars?:Star[]; leadIn?:string[]; public:boolean; privateRead?:boolean; shape?:Shape; palette?:Palette; createdAt?:number; at:number; stats?:ReturnType<typeof stats> }
export const emptyState = (charId:string):WishState => ({version:1,charId,revision:0,enabled:false,theme:'grape',bottles:[],operations:{}});
export const stats = (b:Bottle,actor:Actor='user') => ({total:b.stars.length,capacity:b.capacity,remaining:Math.max(0,b.capacity-b.stars.length),unopened:b.stars.filter(s=>!s.openedAt).length,opened:b.stars.filter(s=>s.openedAt).length,available:b.stars.filter(s=>!s.openedAt&&s.author!==actor).length,mine:b.stars.filter(s=>s.author===actor).length,fulfilled:b.stars.filter(s=>s.fulfilledAt).length});
export const visible = (b:Bottle,actor:Actor) => b.kind==='shared'||b.owner===actor||!!b.giftedAt;
export const canWrite = (b:Bottle,actor:Actor) => !b.archivedAt&&!b.giftedAt&&b.stars.length<b.capacity&&(b.kind==='shared'||b.owner===actor);
export function status(b:Bottle):string { if(b.archivedAt)return '已封存';if(b.giftedAt)return b.stars.every(s=>s.openedAt)?'已拆完':'已赠送';if(b.kind==='gift')return b.stars.length>=b.capacity?'待赠送':'秘密准备中';if(b.stars.length>=b.capacity)return b.stars.every(s=>s.openedAt)?'已拆完':'已写满';return '积攒中'; }
export const isActive = (b:Bottle,actor:Actor) => !b.archivedAt&&visible(b,actor)&&(canWrite(b,actor)||(b.kind==='gift'&&b.owner===actor&&!b.giftedAt)||(b.kind==='shared'&&b.stars.some(s=>!s.openedAt))||b.stars.some(s=>!s.openedAt&&s.author!==actor));
const text = (v:unknown,max=300) => typeof v==='string'&&v.trim().length>0&&v.length<=max;
const validColors=(colors:unknown):colors is string[]=>Array.isArray(colors)&&colors.length>0&&colors.length<=12&&colors.every(c=>typeof c==='string'&&/^#[0-9a-f]{6}$/i.test(c));
function assert(ok:unknown,message:string):asserts ok {if(!ok)throw Error(message);}
/** Only ordinary dialogue (including existing speech/subtitle/translation markup) may precede a read card.
 * Other controls stay in their original post-processing path. Never publish private thought blocks. */
export function prepareOpenLeadIn(raw:string):string[] {
 const clean=raw.replace(/<(think|thinking|thought|心声)(?:\s[^>]*)?>[\s\S]*?(?:<\/\1\s*>|$)/gi,'').replace(/\[\[INNER_STATE:[\s\S]*?\]\]/g,'').trim();
 if(!clean||clean.length>12000)return [];
 const residue=clean.replace(/<(语音|語音|字幕|翻译|原文|译文)(?:\s[^<>]*)?>[\s\S]*?<\/\1\s*>/g,'');
 if(/[<>]|\[\[|\[html\]|\[schedule_message/i.test(residue)||/\[\[|<心声|<think/i.test(clean))return [];
 // Use the existing shared bubble cleanup and protected-block splitter, not a second chat parser.
 // Only each voice/subtitle or translation block stays atomic, never the entire reply.
 return sanitizeIntoSegments(sanitizeForBubble(clean)).map(segment=>sanitizeForBubble(segment.raw)).filter(Boolean);
}
/** Atomic reducer; randomness is injectable for tests, committed receipts are replayed without drawing again. */
export function applyAction(source:WishState,charId:string,actor:Actor,action:Action,operationId:string,now:number,random:()=>number=Math.random):{state:WishState;result:Outcome;duplicate:boolean} {
 assert(source.version===1&&source.charId===charId,'星愿瓶角色归属不符');assert(text(operationId,240),'操作编号无效');
 const known=source.operations[operationId];if(known){
  const saved=known.result;
  assert(saved.action!=='refold'||action.action==='refold'&&actor==='user','这次现场拆阅已经撤回');

  if(saved.action==='review'&&saved.reviewIds){
   const bottle=source.bottles.find(b=>b.id===saved.bottleId&&b.charId===charId&&visible(b,actor));
   assert(bottle&&saved.action===action.action&&action.bottleId===saved.bottleId,'回顾回执不匹配');
   const selectedIds=new Set(saved.reviewIds);
   const stars=bottle.stars.filter(s=>selectedIds.has(s.id)&&(s.author===actor||s.openedAt));
   return {state:source,result:{...saved,stars:structuredClone(stars)},duplicate:true};
  }
  return {state:source,result:saved,duplicate:true};
 }
 assert(actor==='user'||source.enabled,'星愿瓶联动已关闭');
 const state=structuredClone(source);let bottle='bottleId' in action?state.bottles.find(b=>b.id===action.bottleId):undefined;
 let result:Outcome={action:action.action,at:now,title:'星愿瓶',detail:'',public:false};
 if('bottleId' in action){assert(bottle&&bottle.charId===charId&&visible(bottle,actor),'瓶子不存在或不可见');result={...result,bottleId:bottle.id,title:bottle.name,shape:bottle.shape,palette:bottle.palette,createdAt:bottle.createdAt};}
 const b=bottle!;
 switch(action.action){
 case 'refold': {
  assert(actor==='user'&&operationId==='user:refold:'+action.openId,'仅允许重写现场回复时折回');
  const receipt=state.operations['char:'+action.openId], read=receipt?.result;
  assert(read?.action==='open'&&read.bottleId===b.id&&read.stars?.length===1&&read.stars[0].id===action.starId,'拆阅回执不匹配');
  const star=b.stars.find(s=>s.id===action.starId);
  assert(star&&star.author==='user'&&star.openedAt===read.at&&!b.archivedAt,'星星状态已变化，请刷新后再试');
  assert(!star.charCollectedAt&&!star.fulfilledAt&&!star.notes?.length&&!Object.values(state.operations).some(({result:r})=>r.action==='share'&&r.bottleId===b.id&&r.stars?.some(s=>s.id===star.id)),'这颗星星已有后续操作，已保留原回复');
  delete star.openedAt;
  // Keep the operation ID occupied without retaining the disclosed paper in its receipt.
  receipt.result={action:'refold',at:now,title:'星愿瓶',detail:'现场拆阅已撤回',public:false,bottleId:b.id};
  break;
 }
 case 'settings': assert(actor==='user','只能由用户调整联动开关');if(action.enabled!==undefined)state.enabled=!!action.enabled;if(action.theme){assert(Object.prototype.hasOwnProperty.call(PALETTES,action.theme),'主题无效');state.theme=action.theme;}break;
 case 'create': {
 assert(text(action.name)&&['shared','gift'].includes(action.kind)&&Number.isSafeInteger(action.capacity)&&action.capacity>0&&action.capacity<=10000,'瓶名、类型或容量无效');assert(Object.prototype.hasOwnProperty.call(SHAPES,action.shape)&&Object.prototype.hasOwnProperty.call(PALETTES,action.palette),'瓶型或主题无效');
 const id=`b:${operationId}`;bottle={id,charId,name:action.name.trim(),owner:actor,kind:action.kind,shape:action.shape,palette:action.palette,colors:[...PALETTES[action.palette].colors],capacity:action.capacity,createdAt:now,purpose:typeof action.purpose==='string'?action.purpose.slice(0,400):'',summary:'',stars:[]};state.bottles.push(bottle);result={...result,bottleId:id,title:bottle.name,shape:bottle.shape,palette:bottle.palette,createdAt:bottle.createdAt,detail:action.kind==='shared'?'邀请一起积攒一瓶星星。':'开始准备一份礼物。',public:action.kind==='shared'};break;}
 case 'write': {
 assert(canWrite(b,actor),'瓶子已停止写入或没有写入权限');assert(Array.isArray(action.texts)&&action.texts.length>0&&action.texts.every(t=>text(t,100000)),'请填写星星内容');assert(b.stars.length+action.texts.length<=b.capacity,'超过瓶子剩余容量');
 const colors=action.colors??(actor==='user'?b.userColors:b.charColors)??b.colors;assert(validColors(colors),'折纸颜色无效');
 b.stars.push(...action.texts.map((value,i)=>({id:`s:${operationId}:${i}`,author:actor,text:value.trim(),color:colors[(b.stars.length+i)%colors.length],writtenAt:now})));b.firstWrittenAt??=now;
 if(actor==='char'){if(typeof action.summary==='string'&&action.summary.trim())b.summary=action.summary.slice(0,1000);else if(b.stars.length>5)b.summary=b.stars.slice(0,-5).map(s=>s.text.slice(0,70)).join('；').slice(-1000);}
 result.detail=`${actor==='char'?'TA':'User'}折入了${action.texts.length}颗星星。`;result.public=b.kind==='shared';break;}
 case 'open': {
 assert(b.kind==='shared'||(!!b.giftedAt&&b.owner!==actor),'还不能拆阅这份礼物');
 const available=b.stars.filter(s=>!s.openedAt&&s.author!==actor);
 let selected:Star[];
 if(action.starIds){assert(Array.isArray(action.starIds)&&new Set(action.starIds).size===action.starIds.length&&action.starIds.every(id=>available.some(s=>s.id===id)),'选择中包含不可拆阅的星星');selected=action.starIds.map(id=>available.find(s=>s.id===id)!);}
 else {const count=action.count==='all'?available.length:action.count??1;assert(Number.isSafeInteger(count)&&count>0&&count<=available.length,'没有足够的可拆星星');if(actor==='char'){for(let i=0;i<count;i++){const j=i+Math.floor(random()*(available.length-i));[available[i],available[j]]=[available[j],available[i]];}}selected=available.slice(0,count);}
 assert(selected.length>0,'请选择星星');selected.forEach(s=>s.openedAt=now);result.stars=structuredClone(selected);result.public=true;result.privateRead=actor==='user';if(actor==='char'&&Array.isArray(action.leadIn)&&action.leadIn.every(s=>typeof s==='string')){const leadIn=prepareOpenLeadIn(action.leadIn.join('\n'));if(leadIn.length)result.leadIn=leadIn;}result.detail=`${actor==='char'?'TA':'User'}拆开了${selected.length}颗星星。`;break;}
 case 'gift':assert(b.kind==='gift'&&b.owner===actor&&!b.archivedAt&&!b.giftedAt,'没有赠送权限或已经送出');b.giftedAt=now;result.public=true;result.detail=`${actor==='char'?'TA':'User'}送来一瓶星星，共${b.stars.length}颗。`;break;
 case 'archive':assert(b.kind==='shared'||b.owner===actor||!!b.giftedAt,'没有封存权限');assert(!b.archivedAt,'瓶子已封存');b.archivedAt=now;result.public=b.kind==='shared'||!!b.giftedAt;result.detail='这段积攒已封存。';break;
 case 'rename': {
 assert(action.target===undefined||action.target==='bottle'||action.target==='album','改名对象无效');assert(text(action.name,80),'名字请控制在80字以内');
 if(action.target==='album'){b.albumName=action.name.trim();result.detail=`将这瓶星星的收藏册命名为「${b.albumName}」。`;}
 else {assert(!b.archivedAt,'已封存瓶子的名字保持原样');b.name=action.name.trim();result.title=b.name;result.detail=`将瓶子命名为「${b.name}」。`;}
 result.public=b.kind==='shared'||!!b.giftedAt;break;}
 case 'annotate': {
 const star=b.stars.find(s=>s.id===action.starId);assert(star?.openedAt,'只能在已拆开的星星旁写下感言');assert(text(action.text,10000),'请填写感言（最多10000字）');
 const note:StarNote={id:`n:${operationId}`,author:actor,text:action.text.trim(),at:now};(star.notes??=[]).push(note);
 result.stars=[{...structuredClone(star),notes:[note]}];result.detail=`${actor==='char'?'TA':'User'}在星星旁留下一则小笺。`;result.public=true;break;}
 case 'collection':assert(actor==='char','收藏册由角色自己命名');assert(text(action.name,80),'收藏册名称请控制在80字以内');state.charCollectionName=action.name.trim();result.public=true;result.title=state.charCollectionName;result.detail='为珍藏的星星取好了收藏册名字。';break;
 case 'collect': {
 assert(actor==='char','由角色选择自己珍藏的星星');let selected:Star[];
 if(action.starIds){assert(Array.isArray(action.starIds)&&action.starIds.length>0&&new Set(action.starIds).size===action.starIds.length,'请选择星星');selected=action.starIds.map(id=>b.stars.find(s=>s.id===id)!);assert(selected.every(s=>s?.openedAt),'只能珍藏已经拆开的星星');}
 else {assert(text(action.quote,1000),'请给出可唯一定位的原文片段');selected=b.stars.filter(s=>s.openedAt&&s.text.includes(action.quote!));assert(selected.length===1,'原文片段未匹配或匹配多颗，请先回顾再指定星星编号');}
 if(action.collectionName!==undefined){assert(text(action.collectionName,80),'收藏册名称请控制在80字以内');state.charCollectionName=action.collectionName.trim();}
 selected.forEach(s=>s!.charCollectedAt??=now);result.public=true;result.detail=`将${selected.length}颗星星珍藏进了自己的收藏册。`;break;}
 case 'fulfill':throw Error('实现标记已停用，原文和旧标记仍保留');
 case 'share': {
 assert(Array.isArray(action.starIds)&&action.starIds.length>0,'请选择已拆星星');const selected=action.starIds.map(id=>b.stars.find(s=>s.id===id));assert(selected.every(s=>s?.openedAt),'只能分享已拆阅的星星');
 result.stars=structuredClone(selected as Star[]);result.public=true;result.detail='又翻到了这些星星。';break;}
 case 'review':{
 const {offset=0,limit,starIds}=action;
 assert(Number.isSafeInteger(offset)&&offset>=0&&(limit===undefined||Number.isSafeInteger(limit)&&limit>0),'回顾范围无效');
 assert(starIds===undefined||Array.isArray(starIds)&&starIds.length&&new Set(starIds).size===starIds.length,'星星编号无效');
 const readable=b.stars.filter(s=>(s.author===actor||s.openedAt)&&(!action.starIds||action.starIds.includes(s.id)));assert(!starIds||readable.length===starIds.length,'指定星星不存在或尚不可读');
 assert(!offset||offset<readable.length,'已超过可读范围');
 const selected=readable.slice(offset,limit===undefined?undefined:offset+limit);
 result.stars=structuredClone(selected);
 result.reviewTotal=readable.length;
 if(offset+selected.length<readable.length)result.nextOffset=offset+selected.length;
 result.public=actor==='char'&&visible(b,'user');
 result.reviewCount=selected.filter(s=>s.author==='user'||s.openedAt).length;
 result.detail='回顾了'+result.reviewCount+'颗可共同查看的星星。';break;}
 case 'list':result.detail=JSON.stringify(state.bottles.filter(b=>visible(b,actor)).map(b=>({id:b.id,name:b.name,albumName:b.albumName||b.name,type:b.kind,status:status(b),collected:b.stars.filter(s=>s.charCollectedAt).length,...stats(b,actor)})));break;
 case 'beautify':assert(actor==='user','美化请在应用内设置');if(action.name!==undefined){assert(text(action.name),'瓶名无效');b.name=action.name.trim();}if(action.albumName!==undefined){assert(typeof action.albumName==='string'&&action.albumName.length<=80,'收藏册名最多80字');b.albumName=action.albumName.trim()||undefined;}if(action.shape){assert(Object.prototype.hasOwnProperty.call(SHAPES,action.shape),'瓶型无效');b.shape=action.shape;}if(action.palette){assert(Object.prototype.hasOwnProperty.call(PALETTES,action.palette),'主题无效');b.palette=action.palette;}for(const key of ['colors','userColors','charColors'] as const)if(action[key]){assert(validColors(action[key]),'折纸配色无效');b[key]=action[key]!;}break;
 default:throw Error('未识别的星愿瓶动作');
 }
 if(bottle)result.stats=stats(bottle,actor);
 state.revision++;const stored=result.action==='review'?{...result,stars:undefined,reviewIds:result.stars!.map(s=>s.id)}:result;
 state.operations[operationId]={at:now,result:stored};return {state,result,duplicate:false};
}
export const KNOWLEDGE='【星愿瓶】星愿瓶是你和User生活中可以拿取、摆放和赠送的实物瓶子，里面装着亲手折好的纸星星，纸条写着愿望、想说的话或生活碎片。瓶子的来源和出现方式由你根据已有上下文自然理解和衔接。界面记录的写入、拆阅和赠送，对应你们对这些实物的行为。读过后把纸条重新折好，放回原瓶；已拆不减少瓶内星星。内容可以是心愿，也可以是普通心意和生活碎片。遇到想特别留住的已拆星星，可以自主珍藏并给自己的收藏册命名。珍藏以原星星为索引，仍保留在原瓶中。可以给个人收藏册和每瓶的收藏册改名，也能给尚未封存的瓶子改名。已拆的每颗星星旁，你和User都可以留下批注、回复或感言；这些小笺保留双方署名与时间，原纸条保持原样。想起来时可以写、拆、赠送或封存，自主决定时机和数量，无需每日任务。私密礼物送出前，不能在台词、心声、活动记录或推送透露其存在与内容。只能拆对方的星星；未拆的User正文不可见。User私下拆阅不等于你已知情。自己写入但User尚未拆开的正文，不在台词、心声或公开活动中提前展示。动作执行成功才算完成，不虚构正文或结果。';
export const ACTION_GUIDE='自然有想法时可附一条<星愿瓶>JSON</星愿瓶>，每次生成最多一个动作。list、review、open收到真实结果后可在唯一一次续答中正常回复并附一次collect、annotate、share、rename或collection，只操作本次读到的对象，不再发起读取。action: create(name,kind:shared/gift,capacity,shape:classic/shell/lollipop/star/bear/moon/heart,palette:strawberry/soda/honey/grape/matcha/sunset/rainbow/night,purpose); write(bottleId,texts字符串数组,summary更新后的早期内容简短摘要); open(bottleId,count正整数或all，随机抽取尚未拆开的对方星星；明确指定时可用starIds数组); list; review(bottleId,可选starIds，默认整瓶，超长时可传offset从0开始和limit正整数分批，按nextOffset续读); gift/archive(bottleId); share(bottleId,starIds); collect(bottleId,starIds或quote唯一原文片段,可选collectionName); collection(name为自己的收藏册命名或改名); rename(bottleId,name,target:bottle改未封存瓶名/album改该瓶收藏册名); annotate(bottleId,starId,text为已拆星星写批注、回复或感言，当前状态含最近你已知的已拆星星编号，完整原文与已有感言可用review核对)。拆阅时先自然说要拆几颗，把动作放在本轮最后；看到真实纸条后只接着回应读到的内容，不重复拆前台词，不再次拆阅。查看、拆阅、回顾的实际结果返回前不要编造内容。write时summary合并较早内容，最近5颗无需重复进摘要。自己的未赠送私密瓶禁止公开提及。';
export function estimateWishTokens(text:string){const cjk=(text.match(/[\u3400-\u9fff]/g)||[]).length;return Math.ceil(cjk+(text.length-cjk)/4);}
/** No user-private existence, recipient read identities or unopened user text. Global budget never grows with archive count. */
export function dynamicContext(state:WishState,actor:Actor='char'):string {
 if(actor==='char'&&!state.enabled)return '';
 const all=state.bottles.filter(b=>isActive(b,actor));const kept=state.bottles.filter(b=>visible(b,actor)).reduce((n,b)=>n+b.stars.filter(s=>s.charCollectedAt).length,0);const lines:string[]=kept||state.charCollectionName?[JSON.stringify({collectionName:state.charCollectionName||'',collected:kept})]:[];let budget=3000-(lines[0]?estimateWishTokens(lines[0]):0);
 for(const b of all){const s=stats(b,actor);let line=JSON.stringify({id:b.id,name:b.name.slice(0,80),albumName:(b.albumName||b.name).slice(0,80),type:b.kind,status:status(b),capacity:b.capacity,total:s.total,mine:s.mine,canOpen:s.available,canWrite:canWrite(b,actor)?s.remaining:0,createdAt:b.createdAt,openedStars:b.stars.filter(s=>s.openedAt&&(s.author!==actor||s.charCollectedAt)).slice(-3).map(s=>({id:s.id,author:s.author,notes:s.notes?.length||0}))});
 if(b.kind==='gift'&&b.owner===actor&&!b.giftedAt){const own=b.stars.filter(s=>s.author===actor);const preparation:{purpose:string;summary:string;recent:Array<{id?:string;text?:string;at:number;reviewRequired?:boolean}>}={purpose:b.purpose.slice(0,120),summary:b.summary.slice(0,300),recent:own.slice(-5).map(s=>({text:s.text,at:s.writtenAt}))};const prefix=' 私密准备（不可公开；reviewRequired的长原文可用review读取）';const size=()=>estimateWishTokens(line+prefix+JSON.stringify(preparation));if(size()>800)preparation.summary=preparation.summary.slice(0,100);if(size()>800)preparation.summary='';while(size()>800&&preparation.recent.some(s=>s.text)){const largest=preparation.recent.reduce((a,s)=>(s.text?.length||0)>(a.text?.length||0)?s:a);largest.id=own.slice(-5)[preparation.recent.indexOf(largest)].id;delete largest.text;largest.reviewRequired=true;}line+=prefix+JSON.stringify(preparation);}
 const tokens=estimateWishTokens(line);if(tokens>budget)break;lines.push(line);budget-=tokens;}
 const listed=lines.length-(kept||state.charCollectionName?1:0);return lines.join('\n')+(listed<all.length?`\n另有${all.length-listed}瓶，可用list查看（状态正文不在此注入）。`:'');
}
