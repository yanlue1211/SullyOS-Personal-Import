import {activityErrorReason,rememberActivityFailure,clearActivityFailure,recentActivityFailure} from "./activityErrors";
import { getSpaceContext } from "./storage";
import { perform } from "./activities";
export async function context(charId: string) {
  let snapshot;
  try {
    snapshot = await getSpaceContext(charId, true);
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
    (snapshot.recent.length ? "\n【你已留下的最近作品节选（仅供避免重复，不是本轮任务）】" + JSON.stringify(snapshot.recent) : "") +
    (recentActivityFailure(charId,snapshot.generation)?"\n【最近实际执行结果】"+recentActivityFailure(charId,snapshot.generation):"")+
    (snapshot.canBook?"\n想晚些回来创作时可用action=book，minutes填5至1440的整数，idea写想法。只预约一次，不必预约。":"") +
    '\n想去才去，不打卡。一隅是你自己的生活空间，不是聊天摘要、剧情日记或记忆备份；没什么想留就不写。同一件事已经留下过，就不要只换个日期、标题或措辞再写；确有新的想法或后续变化才另留，想补原件可先查目录再续作。动作格式：<一隅>{"spaceGeneration":"' +
    snapshot.generation +
    '","action":"leave","items":[{"type":"text","text":"内容"}]}</一隅>。复制spaceGeneration，每轮最多一个动作，静默执行，成功才算发生。leave可随聊天留1至5件，text文字（超过80字或4行附简短title）、photo/video/object虚拟描述、voice台词≤1800字（点播才出声）、lyrics原创短歌词或短摘录（换行分句，≤8行，每行≤16字，共≤96字，不复制整首）。清唱是随口哼的片段，一两句、一段副歌或更长一点都可以，唱完整句再停，可以跨主副歌，不唱整首。翻唱已有歌曲先用music选歌，读音迹后选连续片段或带伴奏的完整翻唱。仅自编小调可留type=singing，text写原创片段，score写对应简谱（1到7为音高，0休止，-延音，每格八分音符，100 BPM），先留旋律草稿，不声称已录音。画画用action=draw加idea，续作自己原件用revise加id和idea。browse翻目录可附view=current/history、cursor、query；read加ids数组读1至4件及回应。hasUnreadResponses仅提示新回应，实际read后才知道User内容，才可respond加id和text≤400字。User浏览、私人收藏不可见。pin/unpin/archive/display/collect/uncollect加id整理。music用song填准确歌名、artist填歌手（唱自己的歌也填自己的歌手名，不猜歌曲ID）；已有真实目录ID时可用songId，musicCatalog加可选query选歌，cloud:true查授权云歌单。播放结束不等于听完整首。翻读仅出动作。私聊中选歌或留作品时先自然回应User，再把动作附在末尾。在提交动作前只说真实打算，不说已经放好、发送或录制完成；动作失败以实际回执为准，不反复声称已经成功。选歌请尽量使用准确歌名与歌手（或已知真实ID），找不到指定版本或版本不唯一就直接问User，不擅自替换。\n'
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
  let generation = "";
  let lead = "";
  try {
    if (matches.length !== 1 || /<一隅/.test(text))
      throw Error("一轮只允许一个完整的一隅动作");
    const input = JSON.parse(matches[0][1]);
    reading = ["browse", "read", "music", "musicCatalog"].includes(input.action);
    if (input.action==="music" || input.action==="musicCatalog") lead=raw.slice(0,matches[0].index).trim();
    if (typeof input.spaceGeneration !== "string")
      throw Error("空间动作缺少当前授权标记");
    generation=input.spaceGeneration;
    if(input.action==="book"){
      const snapshot=await getSpaceContext(charId);
      if(!snapshot?.canBook||snapshot.generation!==input.spaceGeneration||!Number.isInteger(input.minutes)||input.minutes<5||input.minutes>1440||typeof input.idea!=="string"||!input.idea.trim()||input.idea.length>500)throw Error("预约未开启、已有预约或参数无效");
      return {text,result:{action:"book",minutes:input.minutes,idea:input.idea,generation:snapshot.generation}};
    }
    if(input.action==="draw"||input.action==="revise"){
      const snapshot=await getSpaceContext(charId);
      if(!snapshot||snapshot.generation!==input.spaceGeneration||typeof input.idea!=="string"||
        !input.idea.trim()||input.idea.length>500||
        (input.action==="revise"&&(typeof input.id!=="string"||!input.id||input.id.length>1000)))throw Error("创作意图无效");
      return {text,result:{action:input.action,idea:input.idea,id:input.action==="revise"?input.id:undefined,generation:snapshot.generation}};
    }
    if (input.action === "musicCatalog") {
      const query = input.query ?? "", offset = input.offset ?? 0;
      const cloud = input.cloud ?? false, playlistOffset = input.playlistOffset ?? 0;
      if (typeof query !== "string" || query.length > 200 || !Number.isSafeInteger(offset) || offset < 0 ||
          typeof cloud !== "boolean" || !Number.isSafeInteger(playlistOffset) || playlistOffset < 0 || playlistOffset > 59 ||
          (cloud && offset > 100000))
        throw Error("歌曲目录参数无效");
      const snapshot = await getSpaceContext(charId);
      if (!snapshot || snapshot.generation !== input.spaceGeneration) throw Error("空间活动授权已过期");
      return {text:lead, result:{action:"musicCatalog", query, offset, generation:snapshot.generation, ...(cloud?{cloud,playlistOffset}:{})}};
    }
    if (input.action === "music") {
      if(input.artist!==undefined&&(typeof input.artist!=="string"||!input.artist.trim()||input.artist.length>200))
        throw Error("歌曲歌手字段无效");
      // A name is searchable evidence; an invented numeric ID is not.
      const choice = typeof input.song==="string"&&input.song.trim()
        ? (input.artist ? input.song.trim()+" | "+input.artist.trim():input.song.trim())
        : input.songId;
      if ((typeof choice !== "number" || !Number.isSafeInteger(choice) || choice === 0) &&
          (typeof choice !== "string" || !choice.trim() || choice.length > 300))
        throw Error("歌曲选择无效");
      const snapshot = await getSpaceContext(charId);
      if (!snapshot || snapshot.generation !== input.spaceGeneration) throw Error("空间活动授权已过期");
      // Intent only: never analyze or write a share before the caller's
      // continuation and scene gates have authorized this activity.
      return {text: lead, result: {action:"music", choice, generation: snapshot.generation}};
    }
    const result = await perform(
      charId,
      input,
      requestId,
      input.spaceGeneration,
    );
    clearActivityFailure(charId,generation);
    return {
      text: ["browse", "read"].includes(input.action) ? "" : text,
      result,
    };
  } catch (e) {
    const reason=activityErrorReason(e);
    // Use the live generation for a malformed/stale action, not the model's stale marker.
    const live=await getSpaceContext(charId).catch(()=>undefined);
    if(live)rememberActivityFailure(charId,live.generation,reason);
    onFailure?.(reason);
    return { text: reading ? lead : text };
  }
}
