import {resolveMomentsNames} from "./names";
import { momentsEnabled } from "./gate";
import { getScheduleDateKey } from "../../utils/scheduleTime";
import { DB } from "../../utils/db";
import type { Message } from "../../types";
import {
  getConfig,
  getRow,
  rows,
  transaction,
  markSeen,
  refreshSnapshot,
  log,
  witnessTransaction,
} from "./storage";
import { postText, projectPost, projectSeenPost } from "./permissions";
import type { Post, Snapshot, Seen } from "./schema";
export const MOMENTS_GUIDE =
  "\n### 私人朋友圈\n你可以在私人好友空间发布、浏览和互动。只有系统提供的实际见闻、已保存经历或明确查看结果代表你已读过；有权限不代表已经看过。朋友圈资料是生活背景，无需每轮提及。未看过、未想起或无法确认时应坦率表达不确定并询问具体哪条；不得编造动态、评论或后续，不得把猜测当事实。新查看结果是刚翻到的资料，不代表一直记得。与公开哔哔独立，不能将私人内容搬到公开平台。\n";
/** Called only on an actual local chat generation, never a prompt preview. No model requests. */
export async function prepareMomentsQuery(
  charId: string,
  messages: Message[],
): Promise<void> {
  if (!momentsEnabled()) return;
  const c = await getConfig();
  if (!c.enabled || !c.participants[charId]?.enabled) return;
  const last = [...messages].reverse().find((m) => m.role === "user");
  if (!last || last.type !== "text") return;
  const text = last.content,
    explicit =
      /(?:看看|看一下|去看|去刷|查看|翻翻).{0,35}朋友圈|朋友圈.{0,20}(?:看看|看一下|查看)/.test(
        text,
      );
  const mention = text.includes("朋友圈");
  const continuation =
    /^(?:他|她|那只|那个|这条|那条).{0,15}(?:后来|怎么样|怎么了|然后|呢)/.test(
      text.trim(),
    );
  if (!explicit && !mention && !continuation) return;
  const chars = await DB.getAllCharacters(),
    targets = resolveMomentsNames(text,chars.filter(x=>c.participants[x.id]?.enabled));
  const user = await DB.getUserProfile(),
    ownMention =
      /我的朋友圈|我发的朋友圈/.test(text) ||
      (!!user?.name && text.includes(user.name));
  const topicRaw = await DB.getAsset(`moments_topic:${charId}`);
  let topic: any;
  try {
    topic = topicRaw ? JSON.parse(topicRaw) : undefined;
  } catch {}
  const previousUser = [...messages]
    .reverse()
    .filter((m) => m.role === "user")[1];
  if (
    topic?.expires < Date.now() ||
    (continuation && topic?.messageId !== previousUser?.id)
  )
    topic = undefined;
  let candidates: Post[] = [];
  if (targets.length) {
    candidates=(await Promise.all(targets.map(x=>rows<Post>("post",x.id,50)))).flat().sort((a,b)=>b.at-a.at||b.id.localeCompare(a.id));
  }
  else if (ownMention) candidates = await rows<Post>("post", "user", 50);
  else if (!targets.length && continuation && topic?.postId) {
    const p = await getRow<Post>(topic.postId);
    if (p) candidates = [p];
  } else {
    await DB.saveAsset(
      `moments_query:${charId}`,
      JSON.stringify({
        revision: c.revision,
        messageId: last.id,
        text: "本轮没有可靠确定要查看的朋友圈作者或动态，请自然询问具体指哪条，不要声称已查看。",
      }),
    );
    return;
  }
  const actor = chars.find((c) => c.id === charId);
  if (text.includes("今天"))
    candidates = candidates.filter(
      (p) =>
        getScheduleDateKey(actor, new Date(p.at)) === getScheduleDateKey(actor),
    );
  const knownViews = new Map<string, Post>();
  const chosen: Post[] = [];
  for (const p of candidates) {
    const view = projectPost(c, charId, !explicit&&p.deletedAt?{...p,deletedAt:undefined}:p);
    if (!view) continue;
    if (!explicit) {
      const seen = await getRow<Seen>(`seen:${charId}:${p.id}`);
      if (!seen) continue;
      const knowledge=projectSeenPost(c,charId,p,seen.projection);
      if(!knowledge)continue;knownViews.set(p.id,knowledge);
    }
    chosen.push(p);
    if (chosen.length === 5) break;
  }
  await transaction(async (s) => {
    const live = await getConfig(s);
    if (live.revision !== c.revision)
      throw Error("朋友圈权限在读取时变化，请重新查看");
    for (const p of chosen) {
      const actual = await getRow<Post>(p.id, s);
      if (!actual || actual.revision !== p.revision)
        throw Error("朋友圈在读取期间变化，请重新查看");
      if (explicit) {
        await markSeen(s, live, charId, actual);
      }
    }
    if (explicit && chosen.length) {
      await refreshSnapshot(s, live, charId);
      await log(
        s,
        charId,
        `聊天明确查看：${chosen.map((p) => p.id).join("、")}`,
      );
    }
  }, true);
  if (chosen.length !== 1) await DB.deleteAsset(`moments_topic:${charId}`);
  if (chosen.length === 1)
    await DB.saveAsset(
      `moments_topic:${charId}`,
      JSON.stringify({
        postId: chosen[0].id,
        messageId: last.id,
        expires: Date.now() + 3600000,
      }),
    );
  await DB.saveAsset(
    `moments_query:${charId}`,
    JSON.stringify({
      revision: c.revision,
      messageId: last.id,
      explicit,
      posts: chosen.map(p => ({ id: p.id, revision: p.revision })),
      text: chosen.length
        ? "本轮已按权限实际读取：" +
          JSON.stringify(
            chosen.map(
              (p) => knownViews.get(p.id) || projectPost(c, charId, p),
            ),
          )
        : "没有找到符合权限的" +
          (explicit ? "动态" : "已浏览记录") +
          "。不能把未浏览或无权查看说成已经知道；如有必要询问具体动态。",
    }),
  );
}
const maxAge = 3 * 86400000;
const maxChars = 4500;
const archiveId = (id: string) => `chat-witnesses:${id}`;
type WitnessLine = { record: Seen; text: string };

function bounded(lines: WitnessLine[]) {
  let length = 0;
  return lines.filter(({text, record}) => {
    const size = text.length + record.postId.length + 36;
    if (length + size > maxChars) return false;
    length += size;
    return true;
  });
}

export async function chatMomentsContext(
  charId: string,
  lastUserId?: number,
  organize = false,
) {
  const empty = { stable: '', history: '', dynamic: '' };
  if (!momentsEnabled()) return empty;
  const raw = lastUserId == null ? undefined : await DB.getAsset(`moments_query:${charId}`);
  return witnessTransaction(async s => {
    const c = await getConfig(s);
    if (!c.enabled || !c.participants[charId]?.enabled) return empty;
    const now = Date.now();
    const archive = await getRow<WitnessArchive>(archiveId(charId), s);
    const recent = await rows<Seen>('seen', charId, 30, Infinity, s);
    const posts = new Map<string, Post | undefined>();
    const getPost = async (id: string) => {
      if (!posts.has(id)) posts.set(id, await getRow<Post>(id, s));
      return posts.get(id);
    };
    const render = async (records: Seen[]): Promise<WitnessLine[]> => {
      const lines: WitnessLine[] = [];
      for (const record of records) {
        if (now - record.at > maxAge) continue;
        const p = await getPost(record.postId);
        const current = p && projectSeenPost(c, charId, p, record.projection);
        if (!current) continue;
        const text = [postText(current),
          current.likes.length ? '已看到的点赞：' + current.likes.map(x => x.name).join('、') : '',
          ...current.comments.map(x => x.name + '：' + x.text),
          record.reaction ? '你的反应：' + record.reaction : '',
        ].filter(Boolean).join('\n').slice(0, 1720);
        lines.push({ record, text });
      }
      return lines;
    };
    const archivedRecords: Seen[] = [];
    for (const record of archive?.witnesses ?? []) {
      const live = await getRow<Seen>(record.id, s);
      if (!live) continue;
      if (live.at === record.at) {
        // Edits and true deletion update the existing read record in place.
        archivedRecords.push(live);
      } else if (live.projection.editedAt === record.projection.editedAt) {
        const liveComments = new Map(live.projection.comments.map(comment => [comment.id, comment]));
        archivedRecords.push({
          ...record,
          projection: {
            ...record.projection,
            comments: record.projection.comments.flatMap(comment => {
              const updated = liveComments.get(comment.id);
              return updated ? [updated] : [comment];
            }),
          },
        });
      }
    }
    let history = bounded(await render(archivedRecords));
    const byPost = new Map(history.map(line => [line.record.postId, line.text]));
    let query = '';
    const queryIds = new Set<string>();
    try {
      const q = raw && JSON.parse(raw);
      if (q && q.revision === c.revision && q.messageId === lastUserId) {
        if (Array.isArray(q.posts) && q.posts.length) {
          const views = [];
          for (const {id, revision} of q.posts) {
            const p = await getPost(id);
            if (!p || p.revision !== revision) continue;
            const seen = await getRow<Seen>(`seen:${charId}:${id}`, s);
            if (!seen) continue;
            const current = q.explicit ? projectPost(c, charId, p) : projectSeenPost(c, charId, p, seen.projection);
            if (!current) continue;
            queryIds.add(id);
            const previous = history.find(line => line.record.postId === id);
            const [currentLine] = await render([seen]);
            if (previous && currentLine?.text === previous.text
                && current.revision === previous.record.projection.revision) {
              views.push({ id, result: '已核对，前面的这条已整理见闻仍适用' });
            } else {
              views.push({ id, at: new Date(current.at).toISOString(), text: postText(current),
                comments: current.comments.map(comment => ({ name: comment.name, text: comment.text })),
                likes: current.likes.map(like => like.name) });
            }
          }
          query = views.length ? '本轮已按权限实际读取：' + JSON.stringify(views)
            : '没有找到仍可读取的动态。若有必要询问具体指哪条。';
        } else if (typeof q.text === 'string' && !q.text.startsWith('本轮已按权限实际读取：')) {
          query = q.text;
        }
        if (query) query = '\n### 本轮朋友圈查看结果\n' + query;
      }
    } catch { /* An obsolete or invalid query cannot provide context. */ }
    let delta = (await render(recent.filter(r => !archive || r.at >= archive.at)))
      .filter(line => byPost.get(line.record.postId) !== line.text);
    if (organize || !archive || (!queryIds.size && delta.reduce((n, line) => n + line.text.length, 0) > maxChars)) {
      const candidates = await render(recent);
      // This turn's explicit read stays in the live tail.
      history = bounded(candidates.filter(line => !queryIds.has(line.record.postId)));
      const at = queryIds.size ? Math.min(now, ...recent.filter(r => queryIds.has(r.postId)).map(r => r.at - 1)) : now;
      s.put({ id: archiveId(charId), kind: 'chat-witnesses', owner: charId, at,
        witnesses: history.map(line => line.record) } satisfies WitnessArchive);
      delta = candidates.filter(line => queryIds.has(line.record.postId));
    }
    const section = (name: string, lines: WitnessLine[]) => lines.length
      ? '\n### ' + name + '\n' + lines.map(({record, text}) =>
        `[${new Date(record.at).toISOString()} 已浏览 ${record.postId}] ${text}`).join('\n\n') : '';
    return {
      stable: MOMENTS_GUIDE,
      history: section('私人朋友圈 · 已整理见闻', history),
      dynamic: section('私人朋友圈 · 新增见闻', bounded(delta.filter(line => !queryIds.has(line.record.postId)))) + query,
    };
  });
}
