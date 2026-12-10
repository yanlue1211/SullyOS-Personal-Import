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
    '","action":"leave","items":[{"type":"text","text":"内容"}]}</一隅>。复制spaceGeneration，每轮至多一个动作。leave可放1至5件，type可选text/photo/video/doodle/object/voice/lyrics，照片视频物件为虚拟描述；doodle可附drawing绘制真实涂鸦：[{"color":"#789477","width":3,"points":[[20,20],[80,80]]}]（整数坐标0至256，笔粗1至12，最多40笔、512点，text写画面描述）；不附则仅描述。voice为想说的真实台词（最多1800字符），先留下文字，User点播时才产生语音，不宣称已录音；短文字title可空，特别长的文字（超过80字或4行）必须给简短概括标题；lyrics仅留下自己写的短歌词或几句短摘录，每句用真实换行分隔，不写成段落，通常4至8句，少量短句也可以，每句约5至12字，最多8个非空行、每行16字、总计96字（不计换行），不复制整首。browse翻目录，可附view=current/history、cursor、query；read附ids（1至4个），可读取该物件的回应；目录hasUnreadResponses只表示有新回应。想回应User留下的物件或User写来的回应时，实际read后可用action=respond、id、text（最多400字），回应保存在对应物件下，不另发私聊；不要求每件都回应。pin/unpin/archive/display/collect/uncollect附id整理。空间操作不在聊天里播报。User浏览或私人收藏对你不可见；只有read后才知道User留言正文，browse不算已读。browse/read本轮只出动作，不预写感想，结果可由空间API继续至多两轮，也可直接结束。音乐：想听歌或考虑分享时，可用action=music、songId（已知准确编号）或song（准确歌名或歌名 - 歌手），来源可为自己或User已授权歌单，找不到已知歌名时可查实际网易云搜索；不确定想听什么可先action=musicCatalog，附可选query/offset，浏览歌曲目录；若想读User尚未导入的网易云歌单，musicCatalog附cloud:true，query筛歌单名（可空）、playlistOffset选匹配歌单（0起）、offset翻该歌单歌曲页。本轮只输出选歌或目录动作，不提前写分享的话；实际了解歌曲后再决定，不必分享。若当轮动态资料提供你参与的播放结束曲目，可按准确songId选择；结束记录不表示已经听完整首或理解，不必为此开启活动。只把成功操作当作已发生经历。\n'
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
    reading = ["browse", "read", "music", "musicCatalog"].includes(input.action);
    if (typeof input.spaceGeneration !== "string")
      throw Error("空间动作缺少当前授权标记");
    if (input.action === "musicCatalog") {
      const query = input.query ?? "", offset = input.offset ?? 0;
      const cloud = input.cloud ?? false, playlistOffset = input.playlistOffset ?? 0;
      if (typeof query !== "string" || query.length > 200 || !Number.isSafeInteger(offset) || offset < 0 ||
          typeof cloud !== "boolean" || !Number.isSafeInteger(playlistOffset) || playlistOffset < 0 || playlistOffset > 59 ||
          (cloud && offset > 100000))
        throw Error("歌曲目录参数无效");
      const snapshot = await getSpaceContext(charId);
      if (!snapshot || snapshot.generation !== input.spaceGeneration) throw Error("空间活动授权已过期");
      return {text:"", result:{action:"musicCatalog", query, offset, generation:snapshot.generation, ...(cloud?{cloud,playlistOffset}:{})}};
    }
    if (input.action === "music") {
      const choice = input.songId ?? input.song;
      if ((typeof choice !== "number" || !Number.isSafeInteger(choice) || choice === 0) &&
          (typeof choice !== "string" || !choice.trim() || choice.length > 300))
        throw Error("歌曲选择无效");
      const snapshot = await getSpaceContext(charId);
      if (!snapshot || snapshot.generation !== input.spaceGeneration) throw Error("空间活动授权已过期");
      // Intent only: never analyze or write a share before the caller's
      // continuation and scene gates have authorized this activity.
      return {text: "", result: {action:"music", choice, generation: snapshot.generation}};
    }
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
