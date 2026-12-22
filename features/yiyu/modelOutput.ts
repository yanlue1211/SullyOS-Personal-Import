import { splitInlineThinking } from "../../utils/assistantThinking";

function unwrapFence(text: string) {
  return text.match(/^```(?:json|xml|text|html|plaintext)?[ \t]*\r?\n([\s\S]*?)\r?\n[ \t]*```$/i)?.[1].trim() ?? text;
}

export function activityOutput(text: string) {
  return unwrapFence(splitInlineThinking(text).content.trim());
}

// Only a single complete object is eligible. Never search prose for a JSON substring.
export function followUpPayload(raw: string): unknown {
  const tags = raw.match(/<\/?一隅[^>]*>/g) ?? [];
  const wrapped = raw.match(/<一隅\s*>([\s\S]*?)<\/一隅\s*>/);
  if (tags.length && (!wrapped || tags.length !== 2))
    throw Error("空间活动输出格式无效：动作标签不完整或有多个动作");
  if (wrapped && /[{}<>]/.test(raw.replace(wrapped[0], "")))
    throw Error("空间活动输出格式无效：动作外还有结构化内容");
  const json = wrapped ? unwrapFence(wrapped[1].trim()) : raw;
  if (!json.startsWith("{"))
    throw Error("空间活动输出格式无效：缺少动作对象或结束标记");
  try {
    return JSON.parse(json);
  } catch {
    throw Error("空间活动输出格式无效：需要单个完整 JSON 对象");
  }
}

// A second pass is for speech only. It must never dispatch a second action.
export function followUpSpeech(text: string): string {
  const body = activityOutput(text)
    .replace(/<(一隅|心声|生活状态)\s*>[\s\S]*?(?:<\/\1\s*>|$)/g, "")
    .replace(/<一隅结束\s*\/>/g, "")
    .replace(/<(回复|正文|消息|聊天正文|reply|message|text)\s*>([\s\S]*?)<\/\1\s*>/gi, "$2")
    .replace(/<([^\s<>/]+)(?:\s[^>]*)?>[\s\S]*?<\/\1\s*>/g, "")
    .trim();
  if (!body) throw Error("一隅补答没有聊天正文（空白、思考或仅有标签）");
  if (/<(?:[\/!a-zA-Z\u3400-\u9fff]|$)|\[\[|```|^\s*[\[{]|["']action["']\s*:/m.test(body))
    throw Error("一隅补答含未能分离的标签或操作内容");
  return body;
}
