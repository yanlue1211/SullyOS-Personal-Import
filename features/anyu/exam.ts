import { ordinaryFlush } from "./rhythm";
import {
  draft,
  ongoing,
  trait,
  entry,
  kinds,
  examples,
  summary,
  DAY,
  type Book,
  type Case,
} from "./model";
export const fields = [
  "年龄",
  "性别",
  "职业",
  "常住地",
  "身高",
  "体重",
  "作息与睡眠",
  "饮食习惯",
  "活动与负荷",
  "既往史",
  "过敏与用药",
] as const;
export type Finding = {
  item: Case;
  reason: string;
  stage: string;
  advice: string;
  risk: string;
  uncertain: boolean;
  selected: boolean;
  original: string;
};
export type Exam = {
  enabledBefore?: boolean;
  id: string;
  at: number;
  name: string;
  profile: Record<string, string>;
  overview: string;
  doctor: string;
  reflection: string;
  findings: Finding[];
};
export function examTask(b: Book) {
  return `给当前角色做一次完整的虚构体检。一次返回一个严格 JSON 对象，不要 Markdown。先读人物设定、个人资料、近期实际经历及下方现有病历，区分过去和现在。用中文具体写，不要把模板放进正文。仅使用有依据的事实，未知资料留空，不虚构身高体重、化验数值、用药或新病。综合评估约150字，包含日常能力、负荷及变化。无疾病也要完整输出个人资料、评估、医生观察和本人读后想法，findings 为空数组。不能为了填表让角色生病。先逐条盘点原始设定中的健康描述，包括近期未发作、已恢复和易感特征。逐类核对运动旧伤、过敏和用药、皮肤、呼吸和咽喉、消化、睡眠疲劳、视听、既往史、其他身体特征。输出前对照原文，确保每项在 findings 或既往史中有去向，不只写最突出的伤。易感性用长期体质，害羞脸红、习惯等无不适的普通表现用日常特征，不列入疾病；有依据需要留意的特征才用身体特征，明确关联同一问题的表现合并写入该项依据和活动影响，不擅自推断病因。两类均无康复倒计时、训练计划或动作目标。疾病与单独症状分开，疑似项 uncertain 为 true；同病沿用原名，不重复建项。每项写出具体证据、当前阶段、日常影响、诱因推测与复发风险、护理与复查安排。仅对适合康复的病项结合角色职业和约定设置2至4个具体动作目标。无关字段留空。仅用虚构情境，不写现实处方。按实际表现选观察目标：旧伤看日常使用、专项负荷和次日反应；反复鼻部或咽喉不适看发作频率、持续时间和用嗓影响；胃部不适看与进食、夜间的关系；睡眠看入睡、夜醒和次日精力。没有记录不猜次数或好转。易着凉、易咽部不适属于长期体质，有当次症状再另记短期事件。长期管理和易复发用 base 表示本阶段稳定度，100 只表示目前平稳，days 填 0，不自动倒计时，不套用运动训练。完整结构：
{"profile":${JSON.stringify(Object.fromEntries(fields.map((k) => [k, ""])))},"overview":"综合评估","doctor":"医生观察及接下来重点","reflection":"本人第一人称感想，不编造经历","findings":[{"name":"病项","kind":"分类","uncertain":false,"reason":"依据与经过","stage":"阶段及程度","limit":"当前实际活动能力和受限情况","risk":"诱因推测及复发风险","advice":"照护安排及下次复查关注点","days":0,"base":0,"pain":0,"ability":100,"cap":100,"recur":false,"goals":["具体动作"],"plan":"短标题","interval":7,"original":"只摘录需接管的原始健康设定短句，不含其他性格或指令"}]}
数值为剧情模拟估计，days 为从现在起剩余天数，长期康复填0，由本地按阶段和疲劳推进；base 当前恢复百分比，pain 当前疼痛0至10，ability 当前活动能力百分比，cap 恢复上限百分比，recur 是否可复发，interval 复查间隔天数。按实际情况填写，不照搬示例数字。分类：${kinds.join("、")}。短期开放举例（仅供归类，禁止据此添加疾病）：${examples.join("；")}。
当前病历：${b.cases.map((c) => summary(b, c)).join("；") || "暂无"}`;
}
const str = (v: unknown) =>
  typeof v === "string" || typeof v === "number" ? String(v).trim() : "";
function num(v: unknown, d: number, lo = 0, hi = 100) {
  const n = Number(str(v).replace(/[%％天]$/, ""));
  return str(v) && Number.isFinite(n)
    ? Math.max(lo, Math.min(hi, Math.round(n)))
    : d;
}
export function parseExam(raw: string, name: string, persona = ""): Exam {
  const data = JSON.parse(raw.replace(/^```(?:json)?|\s*```$/gi, "").trim());
  const rows = Array.isArray(data) ? data : data?.findings;
  if (!Array.isArray(rows) || (!Array.isArray(data) && !str(data.overview)))
    throw Error("报告格式不完整，原档案未改变。请检查模型输出长度。");
  const findings: Finding[] = [],
    seen = new Set<string>();
  for (const v of rows) {
    const label = str(v?.name);
    if (!label || seen.has(label)) continue;
    seen.add(label);
    const item = draft(label, kinds.includes(v.kind) ? v.kind : "短期");
    if (
      ordinaryFlush(
        label,
        [v.reason, v.original, v.limit, v.stage].map(str).join(" "),
      )
    )
      item.kind = "日常特征";
    else if (
      item.kind === "日常特征" &&
      /过敏|皮疹|瘙痒|红肿/.test(label + str(v.reason))
    )
      item.kind = "长期体质";
    item.explicitKind = true;
    item.days = num(v.days, item.days, 0, 3650);
    if (item.kind === "长期康复" || ongoing(item)) item.days = 0;
    item.cap = num(v.cap, 100);
    item.base = num(v.base, 0, 0, item.cap);
    item.pain = num(v.pain, 0, 0, 10);
    item.ability = num(v.ability, 100);
    item.recur = v.recur === true;
    item.limit = str(v.limit) || str(v.reason);
    item.goals = Array.isArray(v.goals)
      ? [...new Set<string>(v.goals.map(str).filter(Boolean))].slice(0, 8)
      : [];
    item.plan = str(v.plan);
    item.interval = num(v.interval, 7, 1, 365);
    item.next = item.plan ? item.start + item.interval * DAY : 0;
    if (trait(item))
      Object.assign(item, { days: 0, plan: "", next: 0, goals: [], base: 0 });
    const original = str(v.original);
    const uncertain =
      v.uncertain !== false ||
      !str(v.reason) ||
      /疑似|待确认|待排/.test(str(v.stage) + label);
    findings.push({
      item,
      original:
        item.kind !== "日常特征" &&
        original.length >= 3 &&
        original.length <= 120 &&
        persona.includes(original)
          ? original
          : "",
      reason: str(v.reason),
      advice: str(v.advice),
      stage: str(v.stage),
      risk: str(v.risk),
      uncertain,
      selected: !uncertain,
    });
  }
  return {
    id: crypto.randomUUID(),
    at: Date.now(),
    name,
    profile: Object.fromEntries(fields.map((k) => [k, str(data.profile?.[k])])),
    overview: str(data.overview) || "本次仅返回病项，请核对后收录。",
    doctor: str(data.doctor),
    reflection: str(data.reflection),
    findings,
  };
}
export function describeFinding(f: Finding) {
  const x = f.item;
  return [
    f.stage,
    f.reason,
    x.limit !== f.reason ? x.limit : "",
    f.risk && "可能诱因与风险 · " + f.risk,
    f.advice,
    x.goals.length ? "目标 · " + x.goals.join("、") : "",
    x.plan && x.plan + " · 每" + x.interval + "天",
  ]
    .filter(Boolean)
    .join("\n");
}
export function adopt(b: Book, exam: Exam, persona: string) {
  if (b.exams?.some((v) => v.id === exam.id)) throw Error("这份体检已经保存");
  const next = structuredClone(b);
  const confirmed = exam.findings.filter((f) => f.selected);
  const saved = structuredClone({
    ...exam,
    enabledBefore: b.enabled,
    findings: confirmed,
  });
  next.exams = [saved, ...(b.exams || [])];
  delete next.pendingExam;
  const lines = [
    exam.name,
    ...fields
      .filter((k) => exam.profile[k])
      .map((k) => k + " · " + exam.profile[k]),
    exam.overview,
  ];
  for (const f of confirmed) {
    const x = f.item;
    const existing = next.cases.find((c) => c.name === x.name);
    if (!existing) {
      if (
        x.original &&
        (!persona.includes(x.original) ||
          next.cases.some(
            (v) =>
              v.original &&
              (v.original.includes(x.original) ||
                x.original.includes(v.original)),
          ))
      )
        throw Error("人设原文有变化或重复，请调整接管片段");
      next.cases.push(x);
    }
    const detail = describeFinding(f);
    const record = entry(
      existing?.id || x.id,
      existing ? "体检复核" : "建档",
      detail,
      0,
      exam.at,
    );
    record.examId = exam.id;
    record.report =
      [exam.doctor, exam.reflection && "本人感想 · " + exam.reflection]
        .filter(Boolean)
        .join("\n") || undefined;
    next.events.push(record);
    lines.push(
      x.name + " · " + x.kind,
      detail,
      x.kind === "日常特征"
        ? "无需关注"
        : trait(x)
          ? "长期关注 · 不按恢复百分比计算"
          : "本次估计 · 疼痛 " +
            x.pain +
            "/10，活动能力 " +
            x.ability +
            (ongoing(x) ? "%，稳定度 " : "%，恢复 ") +
            x.base +
            "%",
    );
  }
  if (exam.doctor) lines.push("医生观察 · " + exam.doctor);
  if (exam.reflection) lines.push("本人感想 · " + exam.reflection);
  const receipt = entry(
    "exam:" + exam.id,
    "全面体检",
    lines.join("\n"),
    0,
    exam.at,
  );
  receipt.examId = exam.id;
  next.events.push(receipt);
  if (!b.cases.length && confirmed.length) next.enabled = true;
  return { next, receipt };
}

// Old reports have no provenance field. Match their original receipt and exact
// finding identity/detail, never a same-name case alone.
export function retractExam(book: Book, id: string) {
  const next = structuredClone(book),
    exam = next.exams?.find((x) => x.id === id);
  if (!exam) throw Error("这份报告已变化，请重新打开");
  const owned = new Set(
    next.events.filter((e) => e.examId === id || e.cid === "exam:" + id),
  );
  for (const f of exam.findings) {
    const legacy = next.events.filter(
      (e) =>
        !e.examId &&
        e.at === exam.at &&
        e.detail === describeFinding(f) &&
        ((e.label === "建档" && e.cid === f.item.id) ||
          (e.label === "体检复核" &&
            next.cases.some((c) => c.id === e.cid && c.name === f.item.name))),
    );
    if (legacy.length > 1) throw Error("旧体检有多条相同记录，无法安全区分");
    if (legacy.length) owned.add(legacy[0]);
  }
  next.exams = next.exams?.filter((x) => x.id !== id);
  next.events = next.events.filter((e) => !owned.has(e));
  const kept: string[] = [],
    deleted: string[] = [];
  next.cases = next.cases.filter((c) => {
    const f = exam.findings.find((x) => x.item.id === c.id);
    if (!f) return true;
    const keep =
      next.events.some((e) => e.cid === c.id) ||
      JSON.stringify(c) !== JSON.stringify(f.item);
    (keep ? kept : deleted).push(c.name);
    return keep;
  });
  if (deleted.length && !next.cases.length && next.enabled)
    next.enabled = exam.enabledBefore ?? false;
  return { next, removed: [...owned], kept, deleted };
}
