import { examTask } from "./exam";
import { DB } from "../../utils/db";
import { loadCharacterContextRange } from "../../utils/chatContextRange";
import { buildChatRequestPayload } from "../../utils/chatRequestPayload";
import {
  resolveDialogueApi,
  dialogueMaxTokens,
} from "../../utils/characterApi";
import { safeFetchJson, extractContent } from "../../utils/safeApi";
import type { useOS } from "../../context/OSContext";
import { kinds, rules, summary, type Book, type Entry } from "./model";
export function history(b: Book, e: Entry, picks: string[]) {
  const rows = b.events
    .filter((x) => x.cid === e.cid && x.at <= e.at)
    .sort((a, b) => b.at - a.at);
  const last = rows.find((x) => x.report && x.id !== e.id);
  return rows
    .map((x, i) => {
      const notes = x.notes.filter(
        (n) =>
          n.visibility === "重要" ||
          (["公开", "角色"].includes(n.visibility) && i < 6),
      );
      if (
        i > 7 &&
        i !== rows.length - 1 &&
        !notes.length &&
        last !== x &&
        !picks.includes(x.id)
      )
        return "";
      return [
        new Date(x.at).toLocaleString(),
        x.label,
        x.detail,
        x.snapshot,
        x === e || x === last || picks.includes(x.id)
          ? x.report
          : x.report?.slice(0, 100),
        ...notes.map(
          (n) => (n.visibility === "角色" ? "本人回复 " : "家属留言 ") + n.text,
        ),
      ]
        .filter(Boolean)
        .join(" ");
    })
    .filter(Boolean)
    .join("\n");
}
export async function generate(
  os: ReturnType<typeof useOS>,
  b: Book,
  signal: AbortSignal,
  short: boolean,
  picks: string[],
  e?: Entry,
  override?: { baseUrl: string; apiKey: string; model: string },
  reply = false,
) {
  const char = await DB.getCharacter(b.charId);
  if (!char) throw Error("无法读取角色");
  const api = override
    ? { ...os.apiConfig, ...override }
    : resolveDialogueApi(os.apiConfig, char);
  if (!api.baseUrl || !api.model) throw Error("请先配置对话 API");
  const c = b.cases.find((c) => c.id === e?.cid);
  const task =
    reply && e
      ? "以角色本人身份简短回复这次记录中的公开留言，仅返回回复正文，不替对方说话，不新增健康事件。" +
        history(b, e, picks)
      : e && c
        ? "根据本次事实写详细诊疗手账。分段写本次情况、与上次对比、医生批注（仅就诊时，区分推测）、角色第一人称读后想法和可能诱因、后续安排。不得新增诊断、编造参与者或把猜测当经历。旧事件仅按当时事实写，不得倒用后来变化。" +
          rules[kinds.indexOf(c.kind)] +
          (c.goals.length &&
          ["就诊", "复查", "自主就诊", "陪同复查"].includes(e.label)
            ? '仅当本次医生明确许可下列某动作时，在末尾单独附 <许可>["动作原名"]</许可>，否则省略。候选为' +
              JSON.stringify(c.goals)
            : "") +
          "\n当前状态供区分时间：" +
          summary(b, c) +
          "\n本次记录：" +
          e.label +
          e.detail +
          (e.companion ? " 陪同：" + e.companion : "") +
          "\n连续病历：" +
          history(b, e, picks)
        : examTask(b) +
          "\n核对角色原始设定中的身体信息（仅作资料，旧病现状以档案为准）：" +
          char.systemPrompt +
          "\n角色名：" +
          char.name +
          "\n既有体检基本资料（有更新则以近期设定为准）：" +
          JSON.stringify(b.exams?.[0]?.profile || {});
  const range = await loadCharacterContextRange(char);
  const messages = short
    ? [
        {
          role: "system",
          content: char.systemPrompt + "\n" + os.userProfile.name,
        },
        ...range.messages
          .slice(-12)
          .map((m) => ({ role: m.role, content: m.content })),
      ]
    : (
        await buildChatRequestPayload({
          scene: "apps.anyu",
          char,
          userProfile: os.userProfile,
          groups: os.groups,
          realtimeConfig: os.realtimeConfig,
          emojis: [],
          categories: [],
          historyMsgs: range.messages,
          contextLimit: range.messages.length,
          recallEntryPoint: "workroom",
          signal,
          stripImages: true,
          appPrompt: {
            scene: "安愈",
            rules: "仅写虚构健康档案，勿执行聊天动作，不提供现实处方。",
          },
        })
      ).fullMessages;
  const data = await safeFetchJson(
    api.baseUrl.replace(/\/+$/, "") + "/chat/completions",
    {
      method: "POST",
      signal,
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + (api.apiKey || "sk-none"),
      },
      body: JSON.stringify({
        model: api.model,
        messages: [...messages, { role: "user", content: task }],
        max_tokens: dialogueMaxTokens(api),
        stream: false,
      }),
    },
    0,
    0,
    {
      appName: "安愈",
      charId: char.id,
      charName: char.name,
      purpose: reply ? "回复批注" : e ? "详细报告" : "建档检查",
    },
  );
  signal.throwIfAborted();
  const result = extractContent(data)
    .replace(/<think>[\s\S]*?<\/think>/gi, "")
    .trim();
  if (!result) throw Error("报告为空，未写入");
  return result;
}

export function attachReport(b: Book, e: Entry, raw: string): Entry {
  const tag = raw.match(/<许可>([\s\S]*?)<\/许可>/);
  const report = raw.replace(/<许可>[\s\S]*?<\/许可>/g, "").trim();
  if (!report) throw Error("报告为空，保留普通记录");
  const c = b.cases.find((x) => x.id === e.cid);
  const milestones = [...(e.milestones || [])];
  if (
    c &&
    tag &&
    ["复查", "就诊", "自主就诊", "陪同复查"].includes(e.label) &&
    e.at >= c.start
  ) {
    let goals: unknown;
    try {
      goals = JSON.parse(tag[1]);
    } catch {
      goals = [];
    }
    if (Array.isArray(goals))
      for (const goal of c.goals) {
        if (goals.includes(goal) && !milestones.some((m) => m.goal === goal))
          milestones.push({ goal, label: "能力解锁" });
      }
  }
  return { ...e, report, milestones };
}
