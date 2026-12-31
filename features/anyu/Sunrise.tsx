import { StoryArt } from '../personal/StoryArt';
import type { PersonalTheme } from '../personal/appearance';
import {PlanView} from "./Plans";
import {atTime,program} from "./management";
import { routine, display, efficiency, fatigueAt } from "./rhythm";
import React from "react";
import { fields, type Exam, type Finding } from "./exam";
import { ongoing, trait, status, type Book, type Case } from "./model";
const icons = [
  "M3 16a9 9 0 0118 0M2 19h20M12 2v2M4 5l1.5 1.5M20 5l-1.5 1.5M8 16a4 4 0 018 0",
  "M4 7h16a1 1 0 011 1v12H3V8a1 1 0 011-1ZM9 7V4h6v3M9 13h6M12 10v6",
  "M3 4v16h18M6 15l4-5 4 2 6-7M16 5h4v4",
  "M3 5h7l2 2h9v13H3ZM8 11h8M8 15h6",
  "M5 4h14v17H5ZM9 2v4M15 2v4M8 13h2l2-3 2 6 1-3h2",
  "M5 12h14M13 6l6 6-6 6",
  "M12 4v16M4 12h16",
  "M15 5l-7 7 7 7",
];
export function Glyph({ n }: { n: number }) {
  return (
    <svg
      aria-hidden="true"
      width="22"
      height="22"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinejoin="round"
      strokeLinecap="round"
    >
      <path d={icons[n]} />
    </svg>
  );
}
export function Dawn({ name, caption, color="green" }: { color?:PersonalTheme; name: string; caption: string }) {
  return (
    <article className="ay-dawn">
      <div className="ay-patch" aria-hidden="true">
        <StoryArt theme={color}/>
      </div>
      <svg viewBox="0 0 360 160" preserveAspectRatio="none" aria-hidden="true" strokeLinecap="round" strokeLinejoin="round">
        {color==='blue' ? <>
          <path fill="#fffdf6" d="M150 48q-7-15 11-16c3-22 34-16 33 1q18-2 17 15Z"/>
          <path fill="#86cde7" d="M0 100q36-15 70 0t70 0 70 0 70 0 80 0v60H0Z"/>
          <path fill="#539dc8" d="M0 114q50 15 100-3t92 0 88 2 80 0v47H0Z"/>
          <path fill="#fffcef" d="M113 78v24H91Z"/><path fill="#ff9571" d="M116 84v18h14Z"/>
          <path fill="#355e80" d="M87 105h48l-9 8H98Z"/>
          <path fill="none" stroke="#efffff" strokeWidth="2.5" d="M16 110h20m21 12h12m75-6h15m28 6q6 4 14 0m44-6h16m61 4h16"/>
        </> : color==='yellow' ? <>
          <path fill="#f7ce81" d="M0 115Q53 80 114 108T232 110T360 96V160H0Z"/>
          <path fill="#e9ab61" d="M0 119Q73 135 142 111T268 113T360 114V160H0Z"/>
          <g stroke="#b36838" strokeWidth="1.6" fill="#fff5da">
            <path d="M173 95l-4 16q6 3 12 0l-3-16Z"/>
            <path fill="#f48354" d="M160 97q14-35 31 0q-14 5-31 0Z"/>
            <path d="M195 104v8h6v-8Z"/><path fill="#fba24a" d="M188 104q10-22 20 0q-9 4-20 0Z"/>
          </g>
          <g fill="#fff9de"><circle cx="172" cy="89" r="3"/><circle cx="181" cy="94" r="2"/>
            <path d="M57 105l3 6 6 2-6 2-3 6-3-6-6-2 6-2Zm168-84 4 8 8 3-8 3-4 8-4-8-8-3 8-3Z"/>
          </g>
        </> : <>
          <g fill="#fff6ad">
            <path d="M200 21q1 9 8 11-7 1-8 11-1-10-8-11 7-2 8-11M150 78l3 6 6 2-6 2-3 6-3-6-6-2 6-2ZM340 48l2 6 6 2-6 2-2 6-2-6-6-2 6-2Z"/>
            <circle cx="173" cy="55" r="2.4"/><circle cx="217" cy="77" r="3"/><circle cx="134" cy="18" r="2"/>
          </g>
          <path fill="#a1d1bd" d="M0 105q17-18 39 0c15-19 44-15 56 6q15-12 30 0c9-37 58-25 58-8q12-12 22-5q10-25 36-14L360 88v72H0Z"/>
          <path fill="#f6fff5" d="M0 111q25-10 44 4q22-21 54-3q22-7 31 7q18-18 38-7q24-20 43-4q13-25 38-11q28-17 50 6q20-20 35-8q8-17 27-14v79H0Z"/>
        </>}
      </svg>
      <div>
        <small>{caption}</small>
        <h2>{name}</h2>
      </div>
    </article>
  );
}
export function Overview({
  b, color,
  name,
  report,
  manual,
  incident,
  open,
  manage,
  enable,
}: {
  color?: PersonalTheme;
  b: Book;
  name: string;
  report: () => void;
  manual: () => void;
  incident?: () => void;
  open: (id: string) => void;
  manage: (x: Case) => void;
  enable: () => void;
}) {
  const active = b.cases.filter((x) => !routine(x)),
    live = active.filter((x) => !status(b, x).done),
    soon = live
      .filter((x) => x.next && !x.paused)
      .sort((a, z) => a.next - z.next)[0];
  return (
    <>
      <Dawn color={color}
        name={name}
        caption={new Date().toLocaleDateString("zh-CN", {
          month: "long",
          day: "numeric",
          weekday: "long",
        })}
      />
      <div className="ay-stats">
        {[
          ["调养中", live.filter((x) => !trait(x) && !ongoing(x)).length],
          ["长期关注", active.filter(x => trait(x) || ongoing(x)).length],
          ["已恢复", active.filter(x => !ongoing(x) && status(b,x).done).length],
          ["体检存档", b.exams?.length || 0],
        ].map(([k, v]) => (
          <span key={k}>
            <b>{v}</b>
            {k}
          </span>
        ))}
      </div>
      {b.cases.length > 0 && (
        <section>
          <h3>
            {!b.enabled
              ? "安愈已暂停"
              : b.auto
                ? "日常照护已开启"
                : "由你记录日常照护"}
          </h3>
          <p>
            {!b.enabled
              ? "可在档案里重新开启。"
              : b.auto
                ? "聊天和见面时，角色可记录实际发生的护理和复查。没记上时可手动补记。"
                : "可在档案里允许角色自主护理和就诊。"}
          </p>
          <small>日常记录不额外调用 API · 完整报告按次生成</small>
        </section>
      )}
      {soon && b.enabled && (
        <div className="ay-next">
          <b>
            {soon.accompany
              ? "等你陪同"
              : soon.mode === "自动"
                ? "按时自动记录"
                : soon.mode === "自主"
                  ? "由角色安排"
                  : "等你记录"}
          </b>{" "}
          {soon.plan} · {new Date(soon.next).toLocaleDateString("zh-CN")}
        </div>
      )}
      <button
        className={b.exams?.length && !b.pendingExam ? "ay-link" : "ay-launch"}
        onClick={report}
      >
        <i>
          <Glyph n={4} />
        </i>
        <span>
          {b.pendingExam ? (b.pendingExam.targeted?"继续审核伤病":"继续审核体检") : "全面体检"}
          <small>
            {b.pendingExam
              ? "已保存草稿 · 无需再次调用"
              : "核对伤病、体质与既往史 · 1 次 API"}
          </small>
        </span>
        <Glyph n={5} />
      </button>
      <div className="ay-row">
        <button onClick={manual}>
          <Glyph n={6} />
          手动建档
        </button>
        {incident && <button onClick={incident}>突发伤病</button>}
        {!b.enabled && <button onClick={enable}>开启安愈</button>}
      </div>
      {b.exams?.[0] && (
        <button className="ay-link" onClick={() => open(b.exams![0].id)}>
          {b.exams[0].targeted?"最近一次评估":"最近一次体检"} · {new Date(b.exams[0].at).toLocaleDateString("zh-CN")}
          <Glyph n={5} />
        </button>
      )}
      {b.cases.length > 0 && <h3 className="ay-title">身体近况</h3>}
      {active.length > 0 && b.enabled && (
        <section>
          <div className="ay-line">
            <h3>身体疲劳 {Math.round(fatigueAt(b))}%</h3>
            <em>当前恢复效率 {Math.round(100 * efficiency(fatigueAt(b)))}%</em>
          </div>
          <progress max="100" value={fatigueAt(b)} />
          <small>疲劳会随休息减轻，影响长期康复的自然恢复速度。</small>
        </section>
      )}
      {active.map((x) => {
        const s = status(b, x);
        return (
          <section key={x.id}>
            <div className="ay-line">
              <h3>{x.name}</h3>
              <em>{s.phase}</em>
            </div>
            <p>{s.done && !ongoing(x) ? (x.circumstances?"本次恢复期结束，专项活动看复查结果":"已恢复日常活动") : x.limit || x.kind}</p>
            {trait(x) ? (
              <small>长期保留 · 只在相关情境提及</small>
            ) : (
              <>
                <progress max="100" value={s.progress} />
                <small>
                  {ongoing(x) ? "稳定度" : "恢复"} {display(s.progress)}% · 疼痛 {s.pain}/10 · {s.elapsed}{" "}
                  天 · 活动能力 {s.ability}%
                  {s.rest
                    ? " · 预计还需 " + Math.ceil(s.rest / 24) + " 天"
                    : ""}
                </small>
              </>
            )}
            <div className="ay-row">
              <button className="primary" onClick={() => open("case:" + x.id)}>
                记录诊疗
              </button>
              <button onClick={() => manage(x)}>调整设定</button>
            </div>
          </section>
        );
      })}
      {b.cases.some(routine) && (
        <details>
          <summary>日常特征 · 无需关注</summary>
          {b.cases.filter(routine).map((x) => (
            <button key={x.id} className="ay-link" onClick={() => manage(x)}>
              {x.name} · 查看或调整
            </button>
          ))}
        </details>
      )}
    </>
  );
}
export function ExamView({
  exam,
  b, color,
  back,
  change,
  edit,
  apply,
  discard,
  recommend,
}: {
  exam: Exam;
  color?: PersonalTheme;
  b: Book;
  back: () => void;
  change?: (f: Finding) => void;
  edit: (x: Case) => void;
  apply: () => void;
  discard: () => void;
  recommend: () => void;
}) {
  const keys = fields.filter((k) => exam.profile[k]);
  return (
    <>
      <button onClick={back} className="ay-link">
        <Glyph n={7} />
        {change ? "稍后审核" : "返回"}
        <small>{new Date(exam.at).toLocaleDateString("zh-CN")}</small>
      </button>
      <Dawn color={color}
        name={exam.name}
        caption={change ? "体检草稿 · 待确认" : "体检报告 · 已归档"}
      />
      <section className="ay-profile">
        <h3>个人概况</h3>
        <dl>
          {keys.map((k) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd>{exam.profile[k]}</dd>
            </div>
          ))}
        </dl>
        {keys.length < fields.length && (
          <small>
            未记录 · {fields.filter((k) => !exam.profile[k]).join("、")}
          </small>
        )}
      </section>
      <section>
        <h3>整体评估</h3>
        <p>{exam.overview}</p>
      </section>
      <h3 className="ay-title">逐项观察　{exam.findings.length}</h3>
      {change && (
        <small>
          已选 {exam.findings.filter((f) => f.selected).length} 项 · 待核实{" "}
          {exam.findings.filter((f) => f.uncertain).length}{" "}
          项。保存只收录已勾选项。
          <button className="ay-link" onClick={recommend}>
            使用推荐安排 · 有计划的新项目让角色自己安排
          </button>
          不改变人设接管选择，不自动生成报告。
        </small>
      )}
      {!exam.findings.length && <section>本次没有单独收录的病项。</section>}
      {exam.findings.map((f) => {
        const x = f.item,
          prior = b.cases.find((c) => c.name === x.name),
          exists=!!prior, proposal=atTime(x,Date.now());
        return (
          <section key={x.id} className="ay-finding">
            <div className="ay-line">
              <h3>{x.name}</h3>
              <em>{f.uncertain ? "待核实" : x.kind}</em>
            </div>
            {change && (
              <label>
                <input
                  type="checkbox"
                  checked={f.selected}
                  onChange={() => change({ ...f, selected: !f.selected })}
                />
                {exists ? "更新复核记录，保留原病程" : "收录此项"}
              </label>
            )}
            {[
              f.stage,
              f.reason,
              x.limit === f.reason ? "" : x.limit,
              f.risk,
              f.advice,
            ].map(
              (v, i) =>
                v && (
                  <div key={i}>
                    <b>
                      {
                        [
                          "当前阶段",
                          "经历与依据",
                          "活动影响",
                          "可能诱因与风险",
                          "照护与复查",
                        ][i]
                      }
                    </b>
                    <p>{v}</p>
                  </div>
                ),
            )}
            {f.comparison && <p><b>与上次相比</b><br/>{f.comparison}</p>}
            {x.onset && <small>发生于 {x.onset} · 从本次评估起算</small>}
            {proposal ? <details open={exam.targeted}>
              <summary>{change && prior?"查看本次建议":"查看管理方案"}</summary>
              <PlanView p={proposal}/>
            </details> : !routine(x) && <small>没有完整方案，可在身体页单独补充。</small>}
            {change && prior && (prior.kind==="长期康复" ? <small>现有分阶段康复方案锁定，只更新观察记录。</small> :
              program(prior,proposal) && <label><input type="checkbox" checked={!!f.fill} onChange={e=>change({...f,fill:e.target.checked})}/>
              补齐缺失的管理方案或护理说明，保留已有设置</label>)}
            {!trait(x) && (
              <>
                <div className="ay-meters">
                  <span>{ongoing(x)?"稳定":"恢复"} {x.base}%</span>
                  <span>疼痛 {x.pain}/10</span>
                  <span>活动 {x.ability}%</span>
                </div>
                <p>
                  {x.days ? "预计 " + x.days + " 天" : "随实际经历推进"} · 上限{" "}
                  {x.cap}% · {x.recur ? "可复发" : "未开启复发"}
                </p>
              </>
            )}
            {x.goals.map((g) => (
              <em key={g}>{g}</em>
            ))}
            {x.plan && (
              <p>
                {x.plan} · 每 {x.interval} 天 ·{" "}
                {x.accompany
                  ? "等你陪同"
                  : x.mode === "自主"
                    ? "角色安排"
                    : x.mode === "自动"
                      ? "自动记录"
                      : "手动记录"}
              </p>
            )}
            {change && !exists && (
              <>
                {f.original && (
                  <label>
                    <input
                      type="checkbox"
                      checked={!!x.original}
                      onChange={(e) =>
                        change({
                          ...f,
                          item: {
                            ...x,
                            original: e.target.checked ? f.original : "",
                          },
                        })
                      }
                    />
                    动态接管这段人设「{f.original}」
                  </label>
                )}
                <button onClick={() => edit(x)}>调整预填内容</button>
              </>
            )}
          </section>
        );
      })}
      {exam.doctor && (
        <section>
          <h3>医生观察</h3>
          <p>{exam.doctor}</p>
        </section>
      )}
      {exam.reflection && (
        <blockquote>
          <b>{exam.name}的读后感</b>
          <p>{exam.reflection}</p>
        </blockquote>
      )}
      {!change && (
        <button className="ay-link" onClick={discard}>
          删除体检并查看撤销范围
        </button>
      )}
      {change && (
        <div className="ay-actions">
          <button onClick={discard}>放弃草稿</button>
          <button className="primary" onClick={apply}>
            确认并保存 · {exam.findings.filter((f) => f.selected).length} 项
          </button>
        </div>
      )}
    </>
  );
}

export function Trend({ book, item }: { book: Book; item: Case }) {
  const now = Date.now();
  const samples = [
    ...new Set(
      book.events
        .filter((e) => e.cid === item.id && e.at >= item.start && e.at <= now)
        .map((e) => e.at),
    ),
  ]
    .sort((a, b) => a - b)
    .slice(-29);
  const values = [...samples, now].map((t) =>
    display(status(book, item, t).progress),
  );
  const coords = values.map((v, i) => [
    8 + (i * 284) / Math.max(1, values.length - 1),
    110 - v,
  ]);
  const path = coords.map(([x, y]) => x + "," + y).join(" ");
  return (
    <div className="ay-plot">
      <div className="ay-line">
        <small>{ongoing(item) ? "本阶段稳定度 · 平稳不代表根治" : "当前恢复程度"}</small>
        <b>{values.at(-1)}%</b>
      </div>
      {values.length > 1 && (
        <>
          <svg
            aria-label={ongoing(item) ? "估算稳定度变化" : "按记录顺序展示的估算恢复进度"}
            role="img"
            viewBox="0 0 300 120"
          >
            {[10, 60, 110].map((y) => (
              <path
                key={y}
                d={"M8 " + y + "H292"}
                stroke="#d9def5"
                strokeDasharray="4 5"
              />
            ))}
            <polygon points={"8,110 " + path + " 292,110"} fill="#c5cff680" />
            <polyline
              fill="none"
              stroke="#4960af"
              strokeWidth="3"
              strokeLinejoin="round"
              points={path}
            />
            {coords.map(([x, y], i) => (
              <circle
                key={i}
                cx={x}
                cy={y}
                r={i === coords.length - 1 ? 5 : 3}
                fill={i === coords.length - 1 ? "#f28b60" : "white"}
                stroke="#4359ab"
                strokeWidth="1.6"
              />
            ))}
          </svg>
          <small>按记录顺序 · 最近 {samples.length} 个时间点至今</small>
        </>
      )}
    </div>
  );
}
