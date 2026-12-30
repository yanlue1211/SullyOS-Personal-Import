import {check,day,valid,workNotice,type Entry,type Plan,type Role} from "./model";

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
      const d=days.filter(x=>x>=first && x<=last && !busy.get(x)?.size)
        .sort((a,b)=>Math.abs(Date.parse(a)-target)-Math.abs(Date.parse(b)-target))[0];
      if(!d){warnings.push(c.name+"生日预录本月没有七人共同空档（"+first+" 至 "+last+"）");continue}
      add(check({id,title:c.name+"生日物料预录（全团读信）",members:[...p.members],
        start:d+"T14:00",end:d+"T17:00",place:"北京",kind:"模拟",state:"确定",
        notice:workNotice(d+"T14:00",now),note:"提前庆生、读信和录制，实际生日为"+birth+"，录制当天不公开。"}));
    }
  }
  return warnings;
}
