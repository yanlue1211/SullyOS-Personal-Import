import {active,check,clock,city,day,familyDay,span,occurs,unknownTime,workNotice,type Entry,type Plan,type Performance,type Preparation} from "./model";
import {LUNAR_FESTIVAL_DATES} from "../../utils/lunarFestivals";

export const DEFAULT_PERSONAL_SHOOT:[number,number]=[2,4];
export const shootBounds=(p:Plan):[number,number]=>!p.personalShoot||(!p.personalShootUnified&&p.personalShoot[0]===1&&p.personalShoot[1]===2)?DEFAULT_PERSONAL_SHOOT:p.personalShoot;
const prepWords=/彩排|联排|合练|学歌|学舞|学习|排练|训练|准备|庆功|宣传物料|宣传拍摄/;
const attendance=/仅出席|无舞台|不表演|不演出|仅颁奖|只走红毯|仅走红毯|仅采访|观礼|探班|观看/;
export function performanceOf(e:Entry):Performance {
  if(e.kind!=="工作"||e.preparation)return "无";
  if(e.performance!==undefined)return e.performance;
  // Legacy plans are classified only by affirmative work evidence, never broad gala names.
  if(prepWords.test(e.title)||attendance.test(e.title+" "+(e.note||"")))return "无";
  if(/演唱会|巡演/.test(e.title))return "演唱会";
  if(/春晚(?:录制|舞台|表演|演出)|小年夜(?:录制|舞台|表演|演出)/.test(e.title))return "观众舞台";
  const text=e.title+" "+(e.note||"");
  if(/观众|现场|音乐节|晚会|盛典|春晚|小年夜/.test(text)&&/演唱|唱跳|表演|舞台|演出/.test(text))return "观众舞台";
  return "无";
}
const fingerprint=(e:Entry)=>JSON.stringify([e.title,e.start,e.end,e.place,e.members.slice().sort(),performanceOf(e)]);
const equivalent=(a:Entry,b:Entry)=>a.title.trim()===b.title.trim()&&a.start===b.start&&a.end===b.end&&JSON.stringify(a.members.slice().sort())===JSON.stringify(b.members.slice().sort());
const sourceActive=(e:Entry,all:Entry[])=>e.state==="确定"&&["演唱会","观众舞台"].includes(performanceOf(e))&&!all.some(x=>x.id!==e.id&&x.state==="取消"&&equivalent(e,x));
/** Only untouched generated future preparations may be cancelled. Past preparation history stays. */
export function reconcilePreparations(p:Plan,now=clock()):Plan {
 const entries=p.entries.map(e=>{
  if(!e.preparation||e.preparation.manual||e.state==="取消"||e.start<=now)return e;
  const source=p.entries.find(x=>x.id===e.preparation!.sourceId);
  return !source||!sourceActive(source,p.entries)||fingerprint(source)!==e.preparation.fingerprint
    ? {...e,state:"取消" as const} : e;
 });
 return {...p,entries};
}
/** Explicit changes take ownership of the preparation, keeping its association only for deduplication. */
export function preserveEditedPreparation(old:Entry|undefined,e:Entry):Entry {
 if(!old?.preparation)return e;
 if(old.preparation.manual)return ["工作","模拟"].includes(e.kind)?e:{...e,preparation:undefined};
 const fields:(keyof Entry)[]=["title","start","end","place","members","note","performance","state","kind","notice","arrival","back","timeUnknown"];
 if(!fields.some(k=>JSON.stringify(old[k])!==JSON.stringify(e[k])))return e;
 if(!["工作","模拟"].includes(e.kind))return {...e,preparation:undefined};
 return {...e,kind:"工作",preparation:{...old.preparation,manual:true}};
}
export function cancelledPreparations(p:Plan,now=clock()){
 const before=new Set(p.entries.filter(e=>e.state!=="取消").map(e=>e.id));
 return reconcilePreparations(p,now).entries.filter(e=>e.state==="取消"&&before.has(e.id));
}
const sameCity=(a:string,b:string)=>!!a&&!!b&&city(a)===city(b);
const knownPlace=(p:string)=>!!p&&!/未知|待定|不详|线上|或/.test(p);
const minutes=(n:number)=>String(Math.floor(n/60)).padStart(2,"0")+":"+String(n%60).padStart(2,"0");
const toMin=(t:string)=>+t.slice(11,13)*60+ +t.slice(14,16);
/** A bounded slot cannot overlap, consume an unknown-time day, family rest, explicit travel or another city. */
function fit(all:Entry[], ids:string[], d:string, place:string, duration:number, preferred:number[]=[], preferredOnly=false,allowFamily=false) {
 if(familyDay(d)&&!allowFamily)return;
 const local=all.filter(e=>active(e)&&e.members.some(id=>ids.includes(id))&&span(e)[0]<=d&&span(e)[1]>=d);
 if(local.some(e=>e.kind==="休假"||!occurs(e,d)||unknownTime(e)||!sameCity(e.place,place)))return;
 const candidates=[...new Set(preferredOnly?preferred:[...preferred,10*60,11*60,13*60,14*60,16*60,18*60,19*60])];
 for(const n of candidates){
   if(n<9*60||n+duration>21*60||!Number.isInteger(n))continue;
   const start=d+"T"+minutes(n),end=d+"T"+minutes(n+duration);
   if(local.every(e=>Date.parse(end+"Z")+15*60000<=Date.parse(e.start+"Z") || Date.parse(start+"Z")>=Date.parse(e.end+"Z")+15*60000))return {start,end};
 }
}
const range=(event:Entry,a:number,b:number)=>Array.from({length:b-a+1},(_,i)=>day(event.start,-(a+i)));
const shuffled=<T>(rows:T[],rand:()=>number)=>{
 const out=rows.slice();for(let i=out.length-1;i>0;i--){const j=Math.floor(rand()*(i+1));[out[i],out[j]]=[out[j],out[i]]}return out;
};
const manualPhase=(e:Entry,phase:Preparation)=>phase==="学习"?/学歌|学舞|舞蹈学习|曲目学习|分组学习/.test(e.title+" "+(e.note||"")):phase==="联排"?/联排|合练/.test(e.title):/彩排/.test(e.title)&&!/联排/.test(e.title);
function relatedManual(e:Entry,source:Entry,phase:Preparation,days:string[],sources:Entry[]){
 if(e.id===source.id||e.preparation||e.state==="取消"||!(e.kind==="工作"||(e.kind==="模拟"&&e.title.includes(source.title)))||!manualPhase(e,phase)||!days.includes(day(e.start)))return false;
 if(!e.members.some(id=>source.members.includes(id)))return false;
 const mentions=(e.title+" "+(e.note||"")).includes(source.title);
 // If multiple explicit productions share this preparation window, don't assume a generic rehearsal belongs to either.
 if(!mentions&&sources.some(x=>x.id!==source.id&&x.members.some(id=>e.members.includes(id))&&Math.abs(Date.parse(x.start)-Date.parse(source.start))<=60*86400000))return false;
 return true;
}
export function planPreparations(p:Plan,month:string,now=clock(),rand=Math.random,sourceIds?:string[]){
 const fixed=reconcilePreparations(p,now),all=fixed.entries.slice(),result:Entry[]=[],warnings:string[]=[];
 const sources=all.filter(e=>sourceActive(e,all)&&e.start>now);
 for(const source of sources){
  if(sourceIds&&!sourceIds.includes(source.id))continue;
  const anchor=day(source.start),sourceMonth=source.start.slice(0,7),whole=sourceMonth===month||!!sourceIds;
  const concert=performanceOf(source)==="演唱会";
  const phases:{phase:Preparation;days:string[];target:number;duration:number;place:string}[]=[];
  if(concert)phases.push(
    {phase:"学习",days:range(source,16,60),target:6,duration:90,place:"北京"},
    {phase:"联排",days:range(source,5,15),target:3,duration:150,place:"北京"},
  );
  phases.push({phase:"舞台彩排",days:range(source,1,concert?2:1),target:1,duration:180,place:source.place});
  for(const {phase,days,target,duration,place} of phases){
   const candidates=days.filter(d=>d>day(now)&&d>=day(source.notice)&&(whole||d.startsWith(month)));
   const ids=source.members.slice();
   const ambiguous=all.some(e=>e.kind==="工作"&&!e.preparation&&e.state!=="取消"&&manualPhase(e,phase)&&days.includes(day(e.start))&&e.members.some(id=>ids.includes(id))&&
     !sources.some(x=>(e.title+" "+(e.note||"")).includes(x.title))&&sources.some(x=>x.id!==source.id&&x.members.some(id=>e.members.includes(id))&&Math.abs(Date.parse(x.start)-Date.parse(source.start))<=60*86400000));
   if(ambiguous){warnings.push(source.title+" · "+phase+"：已有未注明所属演出的明确准备，请核对，不自动重复排。");continue;}
   const previous=all.filter(e=>e.state!=="取消"&&((e.preparation?.sourceId===source.id&&e.preparation.phase===phase&&(e.preparation.manual?days.includes(day(e.start)):e.preparation.fingerprint===fingerprint(source)))||relatedManual(e,source,phase,days,sources)));
   // Count explicit individual prep for that member; existing group prep covers all its incident members.
   const remaining=new Map(ids.map(id=>[id,Math.max(0,target-new Set(previous.filter(e=>e.members.includes(id)).map(e=>day(e.start))).size)]));
   if(!candidates.length){
     if(whole&&[...remaining.values()].some(n=>n>0))warnings.push(source.title+" · "+phase+"：准备窗口已过或尚未知情，不回填过去日期。");
     continue;
   }
   // Learning is spaced across its window. Other stages prefer nearer dates or alternate days.
   const learningTargets=[56,49,42,35,28,21];
   const preferredLearn=[0,-1,1,-2,2,-3,3].flatMap(n=>learningTargets.map(a=>day(anchor,-a+n)));
   const order=phase==="学习"?[...new Set([...preferredLearn,...shuffled(candidates,rand)])].filter(d=>candidates.includes(d)):phase==="联排"?[...candidates].sort((a,b)=>a.localeCompare(b)):candidates;
   const spaced=phase==="学习"?4:phase==="联排"?2:1;
   for(const date of order){
     const missing=ids.filter(id=>(remaining.get(id)||0)>0);
     if(!missing.length)break;
     // Group prep should be joint, except an individual explicitly prepared separately.
     const groups=phase==="学习"?missing.map(id=>[id]):[missing];
     for(const group of groups){
       if(previous.concat(result.filter(x=>x.preparation?.sourceId===source.id&&x.preparation.phase===phase))
           .some(e=>e.members.some(id=>group.includes(id))&&Math.abs(Date.parse(day(e.start))-Date.parse(date))<spaced*86400000))continue;
       if(!knownPlace(place))continue;
       const slot=fit(all,group,date,place,duration,[],false,phase==="舞台彩排");
       if(!slot||slot.start<source.notice)continue;
       const e=check({id:crypto.randomUUID(),title:source.title+" · "+(phase==="学习"?"学歌学舞":phase),members:group,...slot,place,kind:"模拟",state:"确定",note:"为 "+day(source.start)+" 演出准备；以最新确定行程为准。",notice:source.notice>workNotice(slot.start,now)?source.notice:workNotice(slot.start,now),preparation:{sourceId:source.id,fingerprint:fingerprint(source),phase}});
       result.push(e);all.push(e);group.forEach(id=>remaining.set(id,(remaining.get(id)||0)-1));
     }
   }
   if(whole&&[...remaining.values()].some(n=>n>0))
     warnings.push(source.title+" · "+phase+"：仍有 "+[...remaining.values()].filter(n=>n>0).length+" 位成员缺少可用准备档期（不覆盖确定工作）");
  }
 }
 return {entries:result,warnings};
}
const formalShoot=(e:Entry)=>{
 if(!["工作","模拟"].includes(e.kind)||e.members.length!==1||e.state==="取消")return false;
 const text=e.title+" "+(e.note||"");
 if(/商务|广告|代言|品牌|专业宣传|宣传物料|个人物料|公司物料|剧宣|歌宣/.test(text))return false;
 return e.socialShoot==="个人营业"||e.socialShoot==="节日营业"&&/短录|录制/.test(e.title)||/个人营业(?:录制|拍摄)|(?:微博营业|微博妆造|高会营业).*(?:妆造|拍摄|录制)|抖音营业|短视频营业|(?:自主|个人)企划.*(?:录制|拍摄)|粉丝营业.*(?:录制|拍摄)/.test(text);
};
const festivalLabel=(d:string)=>{
 const solar:Record<string,string>={"01-01":"元旦","02-14":"情人节"};
 const lunar=LUNAR_FESTIVAL_DATES[d];
 return solar[d.slice(5)]||(["端午节","端午","七夕节","七夕","中秋节","中秋"].includes(lunar)?lunar:undefined);
};
function busyDay(all:Entry[],id:string,d:string){return all.some(e=>active(e)&&e.members.includes(id)&&span(e)[0]<=d&&span(e)[1]>=d)}
/** Personal shoot minimum comes first, uses an existing compatible makeup day preferentially. */
export function planPersonalSocial(month:string,p:Plan,now=clock(),rand=Math.random,minimumOnly=false,reserved?:Set<string>){
 const all=p.entries.slice(),result:Entry[]=[],warnings:string[]=[];
 const dates=Array.from({length:31},(_,i)=>day(month+"-01",i)).filter(d=>d.startsWith(month)&&d>day(now)&&!familyDay(d));
 const groupRest=reserved||new Set(dates.filter(d=>!all.some(e=>active(e)&&span(e)[0]<=d&&span(e)[1]>=d)).slice(0,Math.min(4,Math.floor(dates.length/7))));
 const bounds=shootBounds(p);
 const open=(id:string,d:string)=>!groupRest.has(d)&&![-1,1].some(dir=>[1,2,3,4,5].every(n=>busyDay(all,id,day(d,n*dir))));
 const make=(id:string,d:string,title:string,duration:number,kind:Entry["socialShoot"],festival?:string,allowFree=true)=>{
  if(all.some(e=>e.members.includes(id)&&day(e.start)===d&&formalShoot(e)))return false;
  const makeup=all.filter(e=>active(e)&&e.members.includes(id)&&occurs(e,d)&&!unknownTime(e)&&knownPlace(e.place)&&/物料|营业|商务|拍摄|录制|妆造/.test(e.title)&&!e.preparation&&performanceOf(e)==="无");
  for(const source of makeup){
   const slot=fit(all,[id],d,source.place,duration,[toMin(source.end)+15,toMin(source.start)-duration-15],true);
   if(slot){const e=check({id:crypto.randomUUID(),title,members:[id],...slot,place:source.place,kind:"模拟",state:"确定",notice:workNotice(slot.start,now),socialShoot:kind,note:festival?"轻量节日短录，角色按当日想法自选抖音、微博或高会，也可灵活安排；天气、作息、家庭休息优先。":"角色当天自行决定抖音、微博或高会的平台和拍摄内容，不要求额外发多份。",...(festival?{festivalDate:festival}:{})});result.push(e);all.push(e);return true;}
  }
  if(!allowFree||busyDay(all,id,d)||!open(id,d))return false;
  const slot=fit(all,[id],d,"北京",duration);
  if(!slot)return false;
  const e=check({id:crypto.randomUUID(),title,members:[id],...slot,place:"北京",kind:"模拟",state:"确定",notice:workNotice(slot.start,now),socialShoot:kind,note:festival?"轻量节日短录，角色按当日想法自选抖音、微博或高会，也可灵活安排；天气、作息、家庭休息优先。":"角色当天自行决定抖音、微博或高会的平台和拍摄内容，不要求额外发多份。",...(festival?{festivalDate:festival}:{})});result.push(e);all.push(e);return true;
 };
 for(const id of p.members){
  const count=()=>new Set(all.filter(e=>e.start.startsWith(month)&&e.members.includes(id)&&formalShoot(e)).map(e=>day(e.start))).size;
  const floor=Math.min(1,bounds[0]);
  const crowded=()=>dates.filter(d=>busyDay(all,id,d)).length>=Math.floor(dates.length*2/3);
  const target=minimumOnly||crowded()?floor:bounds[0]+Math.floor(rand()*(bounds[1]-bounds[0]+1));
  if(!bounds[1]||!target)continue;
  // Festival recording uses the same quota, not an extra platform allotment.
  // Prefer the holiday where it fits, so a light short recording may satisfy the floor.
  for(let n=0;n<35&&count()<target;n++){
    const holiday=day(month+"-01",n),label=festivalLabel(holiday);
    if(!label||!dates.some(d=>d>=day(holiday,-3)&&d<=holiday)||familyDay(holiday))continue;
    if(all.some(e=>e.members.includes(id)&&e.state!=="取消"&&(e.festivalDate===holiday||((e.title+" "+(e.note||"")).includes(label)&&e.start.slice(0,10)>=day(holiday,-3)&&e.start.slice(0,10)<=holiday))))continue;
    const available=dates.filter(d=>d>=day(holiday,-3)&&d<=holiday);
    const wanted=[...available.filter(d=>busyDay(all,id,d)),...available.filter(d=>!busyDay(all,id,d)).reverse()];
    wanted.some(d=>make(id,d,label+" · 节日营业录制（短录）",30,"节日营业",holiday,!crowded()));
  }
  const ordered=[...dates.filter(d=>busyDay(all,id,d)),...shuffled(dates.filter(d=>!busyDay(all,id,d)),rand)];
  while(count()<target){
    // Above the floor, stop if the remaining work calendar has reached its ordinary cap.
    if(count()>=floor&&crowded())break;
    if(!ordered.some(d=>make(id,d,"个人营业录制（妆造）",60,"个人营业",undefined,!crowded())))break;
  }
  if(count()<floor&&dates.length)warnings.push((p.names?.[id]||"成员")+"：本月个人营业录制保底未排足，固定工作和休息未被挤占。");
 }
 return {entries:result,warnings};
}
