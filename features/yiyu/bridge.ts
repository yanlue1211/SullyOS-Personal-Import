import { getSpaceContext } from "./storage";
import { perform } from "./activities";
export async function context(charId: string) {
  let snapshot;
  try {
    snapshot = await getSpaceContext(charId);
  } catch (e) {
    if (
      e instanceof Error &&
      (e.message === "角色已不存在" || e.name === "NotFoundError")
    )
      return "";
    throw e;
  }
  if (!snapshot) return "";
  return (
    "\n【你的个人空间·一隅】" +
    snapshot.name +
    "：" +
    snapshot.description +
    '\n想去才去，不打卡。动作格式：<一隅>{"spaceGeneration":"' +
    snapshot.generation +
    '","action":"leave","items":[{"type":"text","text":"内容"}]}</一隅>。复制spaceGeneration，每轮至多一个动作。leave可放1至5件，type可选text/photo/video/doodle/object/voice，照片视频涂鸦物件为虚拟描述；voice为想说的真实台词（最多1800字符），先留下文字，User点播时才产生语音，不宣称已录音；title可不填。browse翻目录，可附view=current/history、cursor、query；read附ids（1至4个）；pin/unpin/archive/display/collect/uncollect附id整理。空间操作不在聊天里播报。User浏览或私人收藏对你不可见；只有read后才知道User留言正文，browse不算已读。browse/read本轮只出动作，不预写感想，结果可由空间API继续至多两轮，也可直接结束。只把成功操作当作已发生经历。\n'
  );
}
/** Strip control text before visible dialogue. Local actions never require an extra model call. */
export async function consume(
  raw: string,
  charId: string,
  requestId: string,
  onFailure?: (message: string) => void,
) {
  const matches = [...raw.matchAll(/<一隅\s*>([\s\S]*?)<\/一隅\s*>/g)];
  const text = raw.replace(/<一隅\s*>[\s\S]*?(?:<\/一隅\s*>|$)/g, "").trim();
  if (!raw.includes("<一隅")) return { text: raw };
  let reading = false;
  try {
    if (matches.length !== 1 || /<一隅/.test(text))
      throw Error("一轮只允许一个完整的一隅动作");
    const input = JSON.parse(matches[0][1]);
    reading = ["browse", "read"].includes(input.action);
    if (typeof input.spaceGeneration !== "string")
      throw Error("空间动作缺少当前授权标记");
    const result = await perform(
      charId,
      input,
      requestId,
      input.spaceGeneration,
    );
    return {
      text: ["browse", "read"].includes(input.action) ? "" : text,
      result,
    };
  } catch (e) {
    onFailure?.(e instanceof Error ? e.message : "一隅操作失败");
    return { text: reading ? "" : text };
  }
}
