import {active,travels,check,day,valid,workNotice,type Entry,type Plan,type Role} from "./model";

export type BirthdayRole = Role & {systemPrompt?:string};
export function birthdayOf(c:BirthdayRole,p:Plan) {
  const override=p.birthdays?.[c.id];
  if(override!==undefined) return valid("2000-"+override+"T00:00")?override:"";
  const dates=new Set<string>();
  const raw=(c.systemPrompt||"").normalize("NFKC");
  // A date without a label might be a debut, release or an anniversary.
  const date=String.raw`(?:(?:19|20)\d{2}\s*[年./-]\s*)?(\d{1,2})\s*[月./-]\s*(\d{1,2})(?!\d)\s*[日号]?`;
  for(const line of raw.split(/\n/)){
    const patterns=[new RegExp(String.raw`(?:^|[\s,;、【「(\-"*])(?:生日|出生日期|出生于|生于|birthday)[】」"*:为是\s]*`+date,"gi"),
      new RegExp("(?<![0-9])"+date+"\\s*出生","g")];
    for(const pattern of patterns)for(const m of line.matchAll(pattern)){
      const md=m[1].padStart(2,"0")+"-"+m[2].padStart(2,"0");
      if(valid("2000-"+md+"T00:00")) dates.add(md);
    }
  }
  return dates.size===1?[...dates][0]:"";
}

export function reserveBirthdays(month:string,p:Plan,roster:BirthdayRole[],days:string[],
    busy:Map<string,Set<string>>,now:string,add:(e:Entry)=>void){
  const warnings:string[]=[];
  if(!roster.length)return warnings;
  if(p.members.length!==7 || !p.members.every(id=>roster.some(c=>c.id===id)))
    return ["生日预录需七位正式成员，未自动安排"];
  // Only a preference: keep red-eye transfers and explicit arrival/back dates possible.
  const travelEdges=new Set<string>();
  for(const e of p.entries){
    if(!active(e)||!travels(e)||!e.members.some(id=>p.members.includes(id)))continue;
    if(!e.arrival)travelEdges.add(day(e.start,-1));
    if(!e.back)travelEdges.add(day(e.end,1));
  }
  const missing=roster.filter(c=>!birthdayOf(c,p)).map(c=>c.name);
  if(missing.length)warnings.push("生日未确认，未排预录："+missing.join("、")+"。可在成员设置核对");
  for(const c of roster){
    const md=birthdayOf(c,p);
    if(!md)continue;
    for (const year of [+month.slice(0,4),+month.slice(0,4)+1]){
      const birth=year+"-"+md;
      if(!valid(birth+"T00:00"))continue;
      const first=day(birth,-30),last=day(birth,-15);
      if(first.slice(0,7)>month||last.slice(0,7)<month||last<now.slice(0,10))continue;
      const id="birthday-"+year+"-"+c.id;
      if(p.entries.some(e=>e.id===id||(
        e.start.slice(0,10)>=first && e.start.slice(0,10)<=last &&
        e.title.includes(c.name) && /生日/.test(e.title) && /预录|录制|物料|读信|提前庆生/.test(e.title)
      )))continue;
      const target=Date.parse(day(birth,-21));
      const d=days.filter(x=>x>=first && x<=last && !p.members.some(id=>busy.get(x)?.has(id)))
        .sort((a,b)=>Number(travelEdges.has(a))-Number(travelEdges.has(b))
          || Math.abs(Date.parse(a)-target)-Math.abs(Date.parse(b)-target))[0];
      if(!d){warnings.push(c.name+"生日预录本月没有七人共同空档（"+first+" 至 "+last+"）");continue}
      if(travelEdges.has(d))warnings.push(c.name+"生日预录紧邻异地行程，请核对转场时间");
      add(check({id,title:c.name+"生日物料预录（全团读信）",members:[...p.members],
        start:d+"T14:00",end:d+"T17:00",place:"北京",kind:"模拟",state:"确定",
        notice:workNotice(d+"T14:00",now),note:"提前庆生、读信和录制，实际生日为"+birth+"，录制当天不公开。"}));
    }
  }
  return warnings;
}
