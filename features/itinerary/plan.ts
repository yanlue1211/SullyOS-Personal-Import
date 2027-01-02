import {reserveBirthdays,type BirthdayRole} from "./birthdays";
import {
  active,
  familyDay,
  check,
  clock,
  day,
  span,
  valid,
  unique, ordinaryRates, workNotice,
  type Entry,
  type Plan,
  type Role,
} from "./model";
import {planPreparations,planPersonalSocial,reconcilePreparations} from "./performances";
export type Release = { date: string; title: string; members: string[] };
export function parseMonth(
  data: any,
  month: string,
  members: Role[],
  now = clock(),
) {
  if (
    !Array.isArray(data?.entries) ||
    !Array.isArray(data?.releases) ||
    !Array.isArray(data?.warnings) ||
    data.entries.length > 200 ||
    data.releases.length > 50
  )
    throw Error("解析不完整，未改动日历");
  const ids = (row: any) => {
    if (!Array.isArray(row.members) || !row.members.length)
      throw Error("缺少成员，请核对原文");
    return row.members.map((i: unknown) => {
      if (typeof i !== "number" || !Number.isInteger(i) || !members[i])
        throw Error("无法匹配成员，请核对原文");
      return members[i].id;
    }) as string[];
  };
  const title = (row: any) => {
    if (
      typeof row.title !== "string" ||
      !row.title.trim() ||
      row.title.length > 100
    )
      throw Error("行程名称异常");
    return row.title.trim();
  };
  const entries: Entry[] = data.entries.map((row: any) => {
    if (
      typeof row.start !== "string" ||
      row.start.slice(0, 7) !== month ||
      typeof row.end !== "string" ||
      typeof row.place !== "string" ||
      !["工作", "播出", "私人", "休假"].includes(row.kind)
    )
      throw Error("行程日期或类型错误，请核对月份");
    return check({
      id: crypto.randomUUID(),
      title: title(row),
      members: ids(row),
      start: row.start,
      end: row.end,
      kind: row.kind,
      state: row.state,
      notice: now,
      place: row.place.trim(),
      note: String(row.note || "").slice(0, 200),
      ...(typeof row.timeUnknown==="boolean" ? {timeUnknown:row.timeUnknown} : {}),
      ...(["演唱会","观众舞台","仅出席","无"].includes(row.performance)?{performance:row.performance}:{}),
    });
  });
  const releases: Release[] = data.releases.map((row: any) => {
    if (typeof row.date !== "string" || !valid(row.date + "T00:00"))
      throw Error("歌曲发行日期无效");
    return { date: row.date, title: title(row), members: ids(row) };
  });
  return {
    entries: unique(entries),
    releases,
    warnings: data.warnings.map(String) as string[],
  };
}
// Count only company-owned routine features; outside jobs, campaigns and
// personal social shoots neither earn nor offset this shared exposure.
function ownMaterial(e:Entry,month:string){
  if(!active(e)||!["工作","模拟"].includes(e.kind)||!e.start.startsWith(month)||e.preparation||e.socialShoot)return false;
  if(/商务|广告|代言|品牌|外务|演唱会|巡演|营业|宣传|新歌|新剧|首播|首发|发行/.test(e.title))return false;
  if(/(?:新歌|新剧|作品|剧集|专辑|单曲|首播|发行).*(?:宣传|推广)|(?:商业|品牌|商务|外务)拍摄/.test(e.note||""))return false;
  return /全团物料|团体物料|小分队物料|小组物料|个人物料|公司自家物料|自家物料/.test(e.title);
}
export function scheduleMonth(
  month: string,
  p: Plan,
  releases: Release[],
  now = clock(),
  rand = Math.random,
  essentialsOnly=false,
  roster:BirthdayRole[]=[],
  songsOnly=false,
) {
  if(!songsOnly)p=reconcilePreparations(p,now);
  const prep=songsOnly?{entries:[],warnings:[]}:planPreparations(p,month,now,rand);
  const result: Entry[] = prep.entries.slice(),
    days: string[] = [];
  for (let i = 0; i < 31; i++) {
    const d = day(month + "-01", i);
    if (d.startsWith(month) && !familyDay(d) && d > now.slice(0, 10)) days.push(d);
  }
  const shuffled = <T>(list: T[]) => {
    const out = list.slice();
    for (let i = out.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
  };
  const busy = new Map<string, Set<string>>();
  const occupy = (e: Entry) => {
    if (!active(e)) return;
    const [a, b] = span(e);
    for (const d of days)
      if (a <= d && b >= d) {
        const ids = busy.get(d) || new Set<string>();
        e.members.forEach((x) => ids.add(x));
        busy.set(d, ids);
      }
  };
  [...p.entries,...result].forEach(occupy);
  const birthdayWarnings=songsOnly?[]:reserveBirthdays(month,p,roster,days,busy,now,e=>{result.push(e);occupy(e)});
  // Keep genuine free days, not just free hours: fixed imports are never dropped.
  // For remaining non-holiday dates, reserve about one third for each member;
  // also reserve up to four existing completely free days for the whole roster.
  const occupiedDays = (id:string)=>days.filter(d=>busy.get(d)?.has(id)).length;
  const maxOrdinary = Math.floor(days.length*2/3);
  const groupRest = new Set(shuffled(days.filter(d=>!busy.get(d)?.size)).slice(0,Math.min(4,Math.floor(days.length/7))));

  const exposure=new Map(p.members.map(id=>[id,0]));
  const combinations=new Map<string,number>();
  const combination=(members:string[])=>JSON.stringify(members.slice().sort());
  const countMaterial=(e:Entry)=>{
    if(!ownMaterial(e,month))return;
    const ids=e.members.filter(id=>exposure.has(id));
    ids.forEach(id=>exposure.set(id,(exposure.get(id)||0)+1));
    if(ids.length>1&&ids.length<p.members.length){
      const key=combination(ids);
      combinations.set(key,(combinations.get(key)||0)+1);
    }
  };
  p.entries.forEach(countMaterial);
  const seenCombination=(ids:string[])=>combinations.get(combination(ids))||0;
  const selectBalanced=(free:string[],count:number)=>{
    // Shuffle before stable sorting so tied exposure values never favor roster order.
    const ordered=shuffled(free).sort((a,b)=>(exposure.get(a)||0)-(exposure.get(b)||0));
    let chosen=ordered.slice(0,count), repeats=seenCombination(chosen);
    // If a tied member can change a repeated pairing with no exposure cost, do so.
    // Bounded swaps avoid enumerating exponentially many candidate subsets.
    const unused=ordered.slice(count);
    for(let i=0;i<chosen.length&&repeats>0;i++){
      for(const id of unused){
        if(chosen.includes(id)||(exposure.get(id)||0)!==(exposure.get(chosen[i])||0))continue;
        const next=chosen.slice();next[i]=id;
        const seen=seenCombination(next);
        if(seen<repeats){chosen=next;repeats=seen;break;}
      }
    }
    return {members:chosen,score:chosen.reduce((n,id)=>n+(exposure.get(id)||0),0),repeats};
  };
  const place = (
    title: string,
    pool: string[],
    count: number,
    min: number,
    max: number,
    dates = days,
    short = false,
    campaign = false,
  ) => {
    const balance=title==="小分队物料";
    let best:{d:string;members:string[];score:number;repeats:number}|undefined;
    for (const d of dates === days ? shuffled(days) : dates) {
      if (groupRest.has(d) && !campaign) continue;
      const free = pool.filter(
        (id) =>
          !busy.get(d)?.has(id) &&
          (campaign || occupiedDays(id)<maxOrdinary) &&
          ![-1, 1].some((dir) =>
            [1, 2, 3, 4, 5].every((n) => busy.get(day(d, n * dir))?.has(id)),
          ),
      );
      if (!count || free.length < count) continue;
      if(balance){
        const candidate={d,...selectBalanced(free,count)};
        if(!best||candidate.score<best.score||candidate.score===best.score&&candidate.repeats<best.repeats)best=candidate;
      }else{
        best={d,members:free,score:0,repeats:0};
        break;
      }
    }
    if(best){
      const {d,members}=best;
      const starts = title.includes("微博营业（随拍）") ? "18:00" : undefined;
      const start = starts || (short ? "16:00" : rand() < 0.5 ? "10:00" : "14:00");
      const notice = workNotice(d+"T"+start,now,day(d,-(min+Math.floor(rand()*(max-min+1))))+"T08:00");
      const e = check({
        id: crypto.randomUUID(),
        title,
        members:balance?members:shuffled(members).slice(0,count),
        start: d + "T" + start,
        end:
          d + "T" + (starts ? "18:15" : short ? "17:00" : start === "10:00" ? "12:00" : "17:00"),
        kind: "模拟",
        state: "确定",
        place: "北京",
        notice,
      });
      occupy(e);
      result.push(e);
      countMaterial(e);
    }
  };
  const between = ([a, b]: number[]) => a + Math.floor(rand() * (b - a + 1));
  const monthDays = new Date(
    Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)), 0),
  ).getUTCDate();
  const amount = (range: number[]) =>
    Math.round((between(range) * days.length) / monthDays);
  const songWarnings:string[]=[];
  const normalize=(s:string)=>s.normalize("NFKC").replace(/[《》\s]/g,"").toLowerCase();
  for (const release of essentialsOnly?[]:releases) {
    const r={...release,title:release.title.trim().replace(/^《(.*)》$/,"$1").trim(),members:[...new Set(release.members)]};
    if(!normalize(r.title)||!valid(r.date+"T00:00")||!r.members.length||r.members.some(id=>!p.members.includes(id))){
      songWarnings.push("歌曲信息不完整，已跳过 "+release.title);
      continue;
    }
    if(!songsOnly && rand() > 0.85) continue;
    const tag="《"+r.title+"》";
    const from=day(r.date,-7),to=day(r.date,7);
    const matches=[...p.entries,...result].filter(e=>
      e.start.slice(0,10)>=from && e.start.slice(0,10)<=to &&
      e.members.some(id=>r.members.includes(id)) &&
      (e.kind==="工作"||e.kind==="模拟") &&
      (e.title.includes("《")?normalize(e.title.split("《")[1].split("》")[0])===normalize(r.title):normalize(e.title).includes(normalize(r.title))) &&
      /宣传|推广|打歌|宣发|挑战|抖音|短视频/.test(e.title));
    // Keep manual edits and cancellations. Never re-roll an existing campaign.
    if(matches.length){
      songWarnings.push(tag+"已有相关宣传安排或取消记录，未重复添加");
      continue;
    }
    const before=result.length;
    const when = days.filter(
      (d) => d >= day(r.date, -7) && d <= day(r.date, 7),
    );
    place(
      "《" + r.title + "》短视频宣传拍摄",
      [...new Set(r.members)],
      new Set(r.members).size,
      0,
      1,
      [
        ...shuffled(when.filter((d) => d >= r.date)),
        ...shuffled(when.filter((d) => d < r.date)),
      ],
      true, true,
    );
    // Professional campaign shoots only with an explicit release / premiere.
    if (p.limits.个人物料[1] && r.members.length === 1) {
      for (let i=0;i<1+Math.floor(rand()*2);i++)
        place("《"+r.title+"》个人宣传物料（专业策划拍摄）", r.members, 1, 1, 3, [...shuffled(when.filter(d=>d>=r.date)),...shuffled(when.filter(d=>d<r.date))], false, true);
    }
    if(songsOnly && result.length===before)songWarnings.push(tag+"发行前后七天内，本月没有合适的共同空档");
  }
  if(songsOnly)return {entries:result.sort((a,b)=>a.start.localeCompare(b.start)),warnings:songWarnings};
  const social=planPersonalSocial(month,{...p,entries:[...p.entries,...result]},now,rand,essentialsOnly,groupRest);
  result.push(...social.entries);social.entries.forEach(occupy);
  const warnings=[...songWarnings,...prep.warnings,...birthdayWarnings,...social.warnings];
  if(essentialsOnly)return {entries:result.sort((a,b)=>a.start.localeCompare(b.start)),warnings};
  const limits={...p.limits,...(p.ordinaryLimits||ordinaryRates)};
  const keys=(Object.keys(limits) as (keyof typeof limits)[]).filter(k=>k!=="短视频营业"&&k!=="微博营业");
  // Schedule the existing optional individual features before balancing subgroup seats.
  // Neither their quantity nor the subgroup quantity is increased to reach a quota.
  const individual=keys.indexOf("个人物料"),subgroup=keys.indexOf("小分队物料");
  if(individual>subgroup&&subgroup>=0){keys.splice(individual,1);keys.splice(subgroup,0,"个人物料");}
  for (const k of keys) {
    const per = [
      "个人物料",
      "私人策划",
      "商务拍摄",
      "录音棚工作",
      "试装",
    ].includes(k);
    const full = k === "全团物料" || k === "舞台合练" || k === "公司会议";
    for (const pool of per ? p.members.map((id) => [id]) : [p.members]) {
      const count = amount(limits[k]);
      for (let i = 0; i < count; i++) {
        const size = per
          ? 1
          : full
            ? pool.length
            : between([2, Math.min(pool.length, 5)]);
        if (!per && pool.length < 2) continue;
        const [a, b] =
          k === "商务拍摄"
            ? [5, 10]
            : full
              ? [3, 7]
              : [1, 3];
        const title=k==="私人策划"?"自主企划 · 选题与录制":k==="个人物料"?"个人物料（专业策划拍摄）":k;
        place(title,pool,size,a,b);

      }
    }
  }
  return {entries:result.sort((a,b)=>a.start.localeCompare(b.start)),warnings};
}
export function simulate(month:string,p:Plan,releases:Release[],now=clock(),rand=Math.random){return scheduleMonth(month,p,releases,now,rand).entries;}

/** Only explicit release campaigns. The caller previews and merges without locking the month. */
export function supplementSongs(month:string,p:Plan,releases:Release[],now=clock(),rand=Math.random){
  return scheduleMonth(month,p,releases,now,rand,false,[],true);
}
