import { LUNAR_FESTIVAL_DATES } from "../../utils/lunarFestivals";
import { check, clock, day, workNotice, type Entry, type Plan } from "./model";
import { scheduleMonth } from "./plan";

const fixed: Record<string, string> = {
  "01-01": "元旦", "02-14": "情人节", "03-08": "妇女节", "03-14": "白色情人节",
  "05-01": "劳动节", "05-04": "青年节", "05-20": "520", "06-01": "儿童节",
  "07-01": "建党节", "08-01": "建军节",
  "09-10": "教师节", "10-01": "国庆节", "10-31": "万圣夜", "11-11": "双十一",
  "12-24": "平安夜", "12-25": "圣诞节", "12-31": "跨年",
};
// Beijing dates, same coverage as the app's lunar table.
// chinesecalendaratlas.com/zh/探索/清明/ and timekits.org/zh/solar-terms/dongzhi/
const qingming = [5,5,4,4,5,5,4,4,5,5];
const solstice = [22,22,21,21,22,22,21,21,22,22];

export function festivalNames(date: string) {
  const index = Number(date.slice(0,4)) - 2026;
  const md = date.slice(5);
  const names = [fixed[md], LUNAR_FESTIVAL_DATES[date]].filter(Boolean);
  if (md === "04-0" + qingming[index]) names.push("清明节");
  if (md === "12-" + solstice[index]) names.push("冬至");
  if (new Date(date + "T00:00Z").getUTCDay() === 0) {
    if (md >= "05-08" && md <= "05-14") names.push("母亲节");
    if (md >= "06-15" && md <= "06-21") names.push("父亲节");
  }
  return names;
}

// One flexible release per date for all remaining members. A shoot is
// preparation, never evidence of publication. Cancelled rows stay cancelled.
export function festivalPosts(month: string, plan: Plan, now = clock()): Entry[] {
  const rows: Entry[] = [];
  for (let i = 0; i < 31; i++) {
    const date = day(month + "-01", i);
    if (!date.startsWith(month)) break;
    if (date < day(now)) continue;
    const names = festivalNames(date);
    if (!names.length) continue;
    const covered = new Set(plan.entries.filter(e =>
      e.kind === "播出" && (e.festivalDate === date ||
        (day(e.start) === date && names.some(n => e.title.includes(n)) && /营业|发帖|发博|发图/.test(e.title)))
    ).flatMap(e => e.members));
    const members = plan.members.filter(id => !covered.has(id));
    if (!members.length) continue;
    const idea = names.some(n => ["建党节","建军节","国庆节"].includes(n))
      ? "用得体的节日祝福或主题照片致意，不做商业推广。"
      : names.includes("清明节") ? "清明以素雅的春景照或简短寄语为主，不做娱乐营销。"
      : "各自选一张近照、随手拍或一段小视频，配一句节日问候。可提前备好，已有素材直接用。";
    const start = date + "T00:00";
    rows.push(check({
      id: crypto.randomUUID(), kind: "播出", state: "确定", members,
      title: names.join(" / ") + " · 节日营业", festivalDate: date,
      start, end: date + "T23:59", timeUnknown: true, notice: workNotice(start, now),
      place: "线上", note: idea + "当天各自择时发布，无需集合或另排拍摄。仅作行程提醒，不触发应用内发帖或同步。",
    }));
  }
  return rows;
}

// Compose the calendar preview after the ordinary work and recording quotas.
export function calendarMonth(...args: Parameters<typeof scheduleMonth>) {
  const [month, plan, , now] = args;
  const out = scheduleMonth(...args);
  const posts = festivalPosts(month, {...plan, entries: [...plan.entries, ...out.entries]}, now);
  return {...out, entries: [...out.entries, ...posts].sort((a,b) => a.start.localeCompare(b.start))};
}
