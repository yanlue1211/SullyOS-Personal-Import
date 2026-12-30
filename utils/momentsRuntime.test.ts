import { beforeEach, it, expect, vi } from "vitest";
import { DB, openDB } from "./db";
import { writeSharedMomentsKanataApi } from "./momentsKanataApi";
import { getLocalDateKey } from "./localDate";
import { momentsEngagement } from "../features/moments/engagement";
import { safeFetchJson } from "./safeApi";
import {
  runActivity,
  assessHabits,
  activityMaterial,
  reserveActivity,
  activityPrompt,
} from "../features/moments/runtime";
import {
  saveConfig,
  publish,
  rows,
  getRow,
  transaction,
  getConfig,
  markSeen,
  refreshSnapshot,
  interact,
} from "../features/moments/storage";
import {
  participantDefaults,
  habitDefaults,
  type Post,
  type Call,
  type Activity,
  type Seen,
  type Log,
} from "../features/moments/schema";
import {
  chatMomentsContext,
  prepareMomentsQuery,
} from "../features/moments/bridge";
import {
  exportMoments,
  validateMomentsBackup,
} from "../features/moments/backup";
vi.mock("./safeApi", async (original) => ({
  ...(await original<any>()),
  safeFetchJson: vi.fn(),
}));
const actor = {
  id: "a",
  name: "阿青",
  memories: [],
  mountedWorldbooks: [],
  systemPrompt: "甲的独立人设",
  dialogueApi: {
    baseUrl: "https://actor.invalid/v1",
    apiKey: "actor-key",
    model: "actor-model",
  },
  timeAwarenessEnabled: false,
} as any;
const global = {
  baseUrl: "https://global.invalid/v1",
  apiKey: "global-key",
  model: "global-model",
} as any;
let post: Post;
beforeEach(async () => {
  vi.restoreAllMocks();
  vi.mocked(safeFetchJson).mockReset();
  await DB.deleteDB();
  localStorage.clear();
  await DB.saveCharacter(actor);
  await DB.saveCharacter({
    id: "b",
    name: "乙",
    memories: [],
    mountedWorldbooks: [],
    systemPrompt: "B的秘密人设",
  } as any);
  await DB.saveUserProfile({ name: "小雨" } as any);
  await DB.saveMessage({
    charId: "b",
    role: "user",
    type: "text",
    content: "B的私人秘密资料",
  } as any);
  await saveConfig((c) => {
    c.enabled = true;
    c.participants.a = {
      ...participantDefaults(),
      enabled: true,
      habits: { ...habitDefaults(), quietStart: 0, quietEnd: 0 },
    };
    c.participants.b = { ...participantDefaults(), enabled: true };
  });
  post = await publish("user", "小雨", {
    text: "今天去海边，风很轻",
    theme: "",
    media: [],
    visibility: { mode: "all", ids: [] },
  });
});
const promptRequest = (options: any) => {
  const body = JSON.parse(String(options.body)),
    text = body.messages
      .map((m: any) =>
        typeof m.content === "string" ? m.content : JSON.stringify(m.content),
      )
      .join("\n");
  return { body, text, id: text.match(/"requestId":"([^"]+)"/)?.[1] };
};
it("sends one real payload using the actor credentials and no other character private history", async () => {
  vi.mocked(safeFetchJson).mockImplementation(async (_url, options) => {
    const { id } = promptRequest(options);
    return {
      choices: [
        {
          message: {
            content: JSON.stringify({
              requestId: id,
              browsed: [post.id],
              actions: [{ kind: "like", postId: post.id }],
              post: null,
              important: [],
            }),
          },
          finish_reason: "stop",
        },
      ],
    };
  });
  await runActivity("a", { api: global, user: { name: "小雨" } as any });
  expect(safeFetchJson).toHaveBeenCalledTimes(1);
  const call = vi.mocked(safeFetchJson).mock.calls[0],
    p = promptRequest(call[1]);
  expect(call[0]).toBe("https://actor.invalid/v1/chat/completions");
  expect(p.body.model).toBe("actor-model");
  expect(JSON.stringify(call[1]?.headers)).toContain("actor-key");
  expect(p.text).toContain("甲的独立人设");
  expect(p.text).toContain("若多条动态都同样有话可说，优先选择还没有评论或评论较少的动态");
  expect(p.text).toContain("不为平衡数量多发评论");
  expect(p.text).not.toContain("B的私人秘密资料");
  expect(p.text).not.toContain("B的秘密人设");
  expect((await getRow<Post>(post.id))?.likes[0].authorId).toBe("a");
  expect((await rows<Call>("call"))[0].phase).toBe("success");
});
it.each([true, false])('linked Moments uses the shared override (%s) or the character default', async useOverride => {
  const shared = { baseUrl: "https://shared.invalid/v1", model: "shared-model", apiKey: "test-only" };
  await writeSharedMomentsKanataApi({ config: useOverride ? shared : null });
  vi.mocked(safeFetchJson).mockRejectedValue(Error("test stops after routing"));
  await expect(runActivity("a", {
    api: { ...global, momentsApi: { ...shared, model: "old-private-model" } },
    user: { name: "小雨" } as any,
  })).rejects.toThrow("test stops after routing");
  const [endpoint, options] = vi.mocked(safeFetchJson).mock.calls[0];
  expect(endpoint).toBe(useOverride
    ? "https://shared.invalid/v1/chat/completions"
    : "https://actor.invalid/v1/chat/completions");
  expect(promptRequest(options).body.model).toBe(useOverride ? "shared-model" : "actor-model");
});
it("counts one failed provider attempt without consuming browsing events or immediately retrying", async () => {
  vi.mocked(safeFetchJson).mockRejectedValue(Error("模拟失败"));
  await expect(
    runActivity("a", { api: global, user: { name: "小雨" } as any }),
  ).rejects.toThrow("模拟失败");
  expect(safeFetchJson).toHaveBeenCalledTimes(1);
  expect((await rows<Call>("call"))[0].phase).toBe("failed");
  expect(await getRow(`seen:a:${post.id}`)).toBeUndefined();
  expect((await getConfig()).lease).toBeUndefined();
});
it("a generated post never creates matching comments from other actors in the same call", async () => {
  vi.mocked(safeFetchJson).mockImplementation(async (_url, options) => {
    const { id } = promptRequest(options);
    return {
      choices: [
        {
          message: {
            content: JSON.stringify({
              requestId: id,
              browsed: [],
              actions: [],
              post: {
                text: "晚饭后的散步",
                theme: "散步",
                media: [],
                visibility: { mode: "all", ids: [] },
              },
              important: [
                { postId: "new", summary: "我分享了一次重要的散步经历" },
              ],
            }),
          },
          finish_reason: "stop",
        },
      ],
    };
  });
  await runActivity("a", { api: global, user: { name: "小雨" } as any });
  const p = (await rows<Post>("post", "a"))[0];
  expect(p.comments).toEqual([]);
  expect(await DB.getRecentMessagesByCharId("a", 10)).toHaveLength(1);
  expect(await DB.getRecentMessagesByCharId("b", 10)).toHaveLength(1);
  validateMomentsBackup(await exportMoments(await openDB()));
});
it("assesses sleep and exceptions once, returning a reviewable suggestion without applying it", async () => {
  const h = {
    ...habitDefaults("quiet", "active"),
    quietStart: 2,
    quietEnd: 10,
    lateNightChance: 0.06,
    lateChatChance: 0.4,
    reason: "习惯晚睡但发布很少",
  };
  vi.mocked(safeFetchJson).mockResolvedValue({
    choices: [
      { message: { content: JSON.stringify(h) }, finish_reason: "stop" },
    ],
  });
  expect(
    await assessHabits("a", { api: global, user: { name: "小雨" } as any }),
  ).toEqual(h);
  expect((await getConfig()).participants.a.habits.quietEnd).toBe(0);
  expect(safeFetchJson).toHaveBeenCalledTimes(1);
  expect(
    promptRequest(vi.mocked(safeFetchJson).mock.calls[0][1]).text,
  ).toContain("lateChatChance");
});
it("does not expose later comments when retrieving an already browsed historical post", async () => {
  await transaction(async (s) => {
    const c = await getConfig(s);
    await markSeen(s, c, "a", post);
    await refreshSnapshot(s, c, "a");
  }, true);
  await interact("user", "小雨", post.id, {
    kind: "comment",
    text: "后来评论才写下的文字",
  });
  const m = {
    id: 8,
    charId: "a",
    role: "user",
    type: "text",
    content: "我的朋友圈呢",
    timestamp: Date.now(),
  } as any;
  await prepareMomentsQuery("a", [{ ...m, content: "小雨的朋友圈呢" }]);
  expect((await chatMomentsContext("a", 8)).dynamic).not.toContain(
    "后来评论才写下",
  );
});
it("bounds long activity material while retaining reply ancestors and original source records", async () => {
  let p = {
    ...post,
    text: "长".repeat(4000),
    comments: Array.from({ length: 100 }, (_, i) => ({
      id: "r" + i,
      authorId: "user",
      name: "小雨",
      text: "评论".repeat(500),
      at: Date.now(),
      ...(i % 7 ? { replyTo: "r" + (i - 1) } : {}),
    })),
  };
  const material = activityMaterial(p);
  expect(JSON.stringify(material).length).toBeLessThan(16000);
  expect(p.text.length).toBe(4000);
  for (const c of material.comments)
    if (c.replyTo)
      expect(material.comments.some((x) => x.id === c.replyTo)).toBe(true);
});
it("round-trips through the real full export/import entry point and resets old packages safely", async () => {
  await transaction(async (s) => {
    const c = await getConfig(s);
    await markSeen(s, c, "a", post);
    await refreshSnapshot(s, c, "a");
  }, true);
  const data = await DB.exportFullData();
  expect(data.momentsRecords).toBeDefined();
  const old = structuredClone(data);
  delete old.momentsRecords;
  await saveConfig((c) => {
    c.enabled = false;
  });
  await DB.importFullData(data as any);
  expect((await getConfig()).enabled).toBe(true);
  expect(await getRow(`seen:a:${post.id}`)).toBeDefined();
  await DB.importFullData(old as any);
  expect((await getConfig()).enabled).toBe(false);
  expect(await rows("post")).toEqual([]);
});

it.each([{ownMax:16384,globalMax:9000,expected:16384},{ownMax:undefined,globalMax:24576,expected:24576}])('preserves heavy character context and respects configured output tokens ($expected)',async({ownMax,globalMax,expected})=>{
  const heavy='完整人设与上下文。'.repeat(12000);
  await DB.saveCharacter({...actor,systemPrompt:heavy,dialogueApi:{...actor.dialogueApi,maxTokens:ownMax}});
  vi.mocked(safeFetchJson).mockImplementation(async(_url,options)=>({choices:[{finish_reason:'stop',message:{content:JSON.stringify({requestId:promptRequest(options).id,browsed:[],actions:[],post:null,important:[]})}}]}));
  await runActivity('a',{api:{...global,maxTokens:globalMax},user:{name:'小雨'} as any});
  expect(safeFetchJson).toHaveBeenCalledTimes(1);
  const request=promptRequest(vi.mocked(safeFetchJson).mock.calls[0][1]);
  expect(request.text.includes(heavy)).toBe(true);
  expect(request.body.max_tokens).toBe(expected);
  expect((await rows<Call>('call'))[0].phase).toBe('success');
});

it("posting has an independent opportunity when browsing is not due or has zero frequency", async () => {
  await saveConfig((c) => {
    c.participants.a.habits.browsesPerDay = 0;
  });
  const next = Date.now() + 86400000;
  await transaction(async (s) => {
    s.put({
      id: "activity:a",
      kind: "activity",
      owner: "a",
      at: Date.now(),
      nextAt: next,
      postDue: 0,
      lastPost: 0,
    } satisfies Activity);
  }, true);
  const { reserveActivity, markCallSent, applyActivity } = await import(
    "../features/moments/runtime"
  );
  const task = (await reserveActivity("a", true))!;
  expect(task.canPost).toBe(true);
  expect(task.browseOpportunity).toBe(false);
  expect(task.posts).toEqual([]);
  await markCallSent(task.call.id);
  await applyActivity(
    task,
    {
      requestId: task.call.id,
      browsed: [],
      actions: [],
      post: null,
      important: [],
    },
    actor,
  );
  expect((await getRow<Activity>("activity:a"))?.nextAt).toBe(next);
});

it("important event cards include only the submitted comment material, not unread old replies", async () => {
  await transaction(async (s) => {
    const p = (await getRow<Post>(post.id, s))!;
    p.comments = Array.from({ length: 20 }, (_, i) => ({
      id: "old-" + i,
      authorId: "user",
      name: "小雨",
      text: i === 0 ? "最早未提交的评论秘密" : "最近可读评论" + i,
      at: Date.now(),
    }));
    p.revision++;
    s.put(p);
  }, true);
  vi.mocked(safeFetchJson).mockImplementation(async (_url, options) => {
    const { id, text } = promptRequest(options);
    expect(text).not.toContain("最早未提交的评论秘密");
    return {
      choices: [
        {
          message: {
            content: JSON.stringify({
              requestId: id,
              browsed: [post.id],
              actions: [{kind:"comment",postId:post.id,text:"这阵海风好舒服"}],
              post: null,
              important: [{ postId: post.id, summary: "读到了一段重要的交流" }],
            }),
          },
          finish_reason: "stop",
        },
      ],
    };
  });
  await runActivity("a", { api: global, user: { name: "小雨" } as any });
  expect(
    (await DB.getRecentMessagesByCharId("a", 10))[0].content,
  ).not.toContain("最早未提交的评论秘密");
});
it('allows a character to delete only its own submitted historical post during one normal call',async()=>{
 const own=await publish('a','阿青',{text:'昨晚赌气写下的话，今天不想留着。',media:[],visibility:{mode:'all',ids:[]},theme:'昨夜'});
 const {reserveActivity,markCallSent,applyActivity}=await import('../features/moments/runtime');
 const task=(await reserveActivity('a',false))!;expect(task.history.some(p=>p.id===own.id)).toBe(true);await markCallSent(task.call.id);
 await applyActivity(task,{requestId:task.call.id,browsed:[],actions:[{kind:'delete',postId:own.id}],post:null,important:[]},actor);
 expect((await getRow<Post>(own.id))?.deletedAt).toBeTypeOf('number');
 expect((await rows<Call>('call'))[0].phase).toBe('success');
});

it('records ordinary posts and comments in one activity card without another API call',async()=>{
 await saveConfig(c=>{c.participants.a.habits.commentChance=1;});
 vi.mocked(safeFetchJson).mockImplementation(async(_url,options)=>({choices:[{finish_reason:'stop',message:{content:JSON.stringify({requestId:promptRequest(options).id,browsed:[post.id],actions:[{kind:'comment',postId:post.id,text:'这阵海风真舒服。'}],post:{text:'买到了新鲜的番茄',theme:'买菜',media:[],visibility:{mode:'all',ids:[]}},important:[{postId:post.id,summary:'记下了海边的交流'}]})}}]}));
 await runActivity('a',{api:global,user:{name:'小雨'} as any});
 const cards=(await DB.getMessagesByCharId('a')).filter(m=>m.type==='moments_card');
 expect(cards).toHaveLength(1);expect(cards[0].content).toContain('这阵海风真舒服');expect(cards[0].content).toContain('买到了新鲜的番茄');expect(cards[0].metadata?.momentsPostIds).toHaveLength(2);expect(safeFetchJson).toHaveBeenCalledTimes(1);
 const {revisePost}=await import('../features/moments/revisions');
 await revisePost('user',post.id,null,true);
 const remaining=(await DB.getMessagesByCharId('a')).filter(m=>m.type==='moments_card');expect(remaining).toHaveLength(1);expect(remaining[0].content).not.toContain('这阵海风真舒服');expect(remaining[0].content).toContain('买到了新鲜的番茄');
});
it('a plain like or browse creates no activity card',async()=>{
 vi.mocked(safeFetchJson).mockImplementation(async(_url,options)=>({choices:[{finish_reason:'stop',message:{content:JSON.stringify({requestId:promptRequest(options).id,browsed:[post.id],actions:[{kind:'like',postId:post.id}],post:null,important:[]})}}]}));
 await runActivity('a',{api:global,user:{name:'小雨'} as any});expect((await DB.getMessagesByCharId('a')).filter(m=>m.type==='moments_card')).toHaveLength(0);
});
it('explicit reading of an incoming reply only updates recent sightings',async()=>{
 const own=await publish('a','阿青',{text:'周末散步',theme:'散步',media:[],visibility:{mode:'all',ids:[]}});
 await transaction(async s=>markSeen(s,await getConfig(s),'a',own),true);
 await interact('user','小雨',own.id,{kind:'comment',text:'一起去呀'});
 const m={id:100,charId:'a',role:'user',type:'text',content:'看看阿青的朋友圈',timestamp:Date.now()} as any;
 await prepareMomentsQuery('a',[m]);await prepareMomentsQuery('a',[m]);
 const cards=(await DB.getMessagesByCharId('a')).filter(m=>m.type==='moments_card');expect(cards).toHaveLength(0);expect((await getRow<any>('snapshot:a')).text).toContain('一起去呀');
});
it('queries five newest visible posts across same-person accounts, and binds results only to the latest user ID',async()=>{
 await DB.saveCharacter({id:'z',name:'张真源',memories:[]} as any);await DB.saveCharacter({id:'z2',name:'源',memories:[]} as any);
 await saveConfig(c=>{for(const id of ['z','z2'])c.participants[id]={...participantDefaults(),enabled:true};c.friends.push(['a','z']);});
 for(const text of ['早餐吃了刚烤好的面包','练琴时发现新的和弦走向','傍晚的云像一座岛','楼下小猫终于肯靠近了','刚读完一本推理小说','球赛加时看得我好紧张','咖啡还是不加糖好喝'])await publish('z','张真源',{text,theme:text,media:[],visibility:{mode:'all',ids:[]}});
 await publish('z2','源',{text:'不可见分身记录',theme:'生活',media:[],visibility:{mode:'all',ids:[]}});
 const m={id:200,charId:'a',role:'user',type:'text',content:'看看源源的朋友圈',timestamp:Date.now()} as any;
 await prepareMomentsQuery('a',[m,{...m,id:201,role:'assistant',content:'小雨的朋友圈'}]);
 const q=JSON.parse((await DB.getAsset('moments_query:a'))!);expect(JSON.parse(q.text.split('本轮已按权限实际读取：')[1])).toHaveLength(5);expect(q.text).not.toContain('不可见分身记录');
 expect((await chatMomentsContext('a',200)).dynamic).toContain('本轮朋友圈查看结果');expect((await chatMomentsContext('a',202)).dynamic).not.toContain('本轮朋友圈查看结果');
 await prepareMomentsQuery('a',[m,{...m,id:202,content:'今天吃什么'},{...m,id:203,role:'assistant',content:'源源的朋友圈'}]);expect(JSON.parse((await DB.getAsset('moments_query:a'))!).messageId).toBe(200);
});

it('observed incoming comments and likes remain in recent sightings without a private-chat card',async()=>{
 const own=await publish('a','阿青',{text:'刚练完琴',theme:'音乐',media:[],visibility:{mode:'all',ids:[]}});
 await transaction(async s=>markSeen(s,await getConfig(s),'a',own),true);
 await interact('user','小雨',own.id,{kind:'like'});await interact('user','小雨',own.id,{kind:'comment',text:'好听！'});
 vi.mocked(safeFetchJson).mockImplementation(async(_url,options)=>({choices:[{finish_reason:'stop',message:{content:JSON.stringify({requestId:promptRequest(options).id,browsed:[own.id],actions:[],post:null,important:[]})}}]}));
 await runActivity('a',{api:global,user:{name:'小雨'} as any});
 const snap=(await getRow<any>('snapshot:a')).text;expect(snap).toContain('已看到的点赞：小雨');expect(snap).toContain('本轮未新增评论或回复');expect(snap).toContain('好听！');
 const cards=(await DB.getMessagesByCharId('a')).filter(m=>m.type==='moments_card');expect(cards).toHaveLength(0);
});
it('a char may ordinary-delete its own submitted comment, but not edit or delete someone else',async()=>{
 await interact('a','阿青',post.id,{kind:'comment',text:'自己的旧评论'});const source=(await getRow<Post>(post.id))!;
 vi.mocked(safeFetchJson).mockImplementation(async(_url,options)=>({choices:[{finish_reason:'stop',message:{content:JSON.stringify({requestId:promptRequest(options).id,browsed:[post.id],actions:[{kind:'delete_comment',postId:post.id,commentId:source.comments[0].id}],post:null,important:[]})}}]}));
 await runActivity('a',{api:global,user:{name:'小雨'} as any});expect((await getRow<Post>(post.id))!.comments[0].deletedAt).toBeTruthy();
});

it('rejects a conflicting reply recipient atomically without saving a misaddressed comment',async()=>{
 await saveConfig(c=>{c.friends=[['a','b']];});await interact('b','乙',post.id,{kind:'comment',text:'先试试看'});const parent=(await getRow<Post>(post.id))!.comments[0];
 vi.mocked(safeFetchJson).mockImplementation(async(_url,options)=>({choices:[{finish_reason:'stop',message:{content:JSON.stringify({requestId:promptRequest(options).id,browsed:[post.id],actions:[{kind:'comment',postId:post.id,replyTo:parent.id,recipientId:'user',text:'小雨我还没试过呢'}],post:null,important:[]})}}]}));
 await expect(runActivity('a',{api:global,user:{name:'小雨'} as any})).rejects.toThrow('回复人物');
 expect((await getRow<Post>(post.id))!.comments).toHaveLength(1);expect((await DB.getMessagesByCharId('a')).filter(m=>m.type==='moments_card')).toHaveLength(0);expect(safeFetchJson).toHaveBeenCalledTimes(1);
});

const noSocialAction = () => vi.mocked(safeFetchJson).mockImplementation(async (_url, options) => ({choices:[{finish_reason:'stop',message:{content:JSON.stringify({requestId:promptRequest(options).id,browsed:[post.id],actions:[],post:null,important:[]})}}]}));
it('consumes a first read without interaction and does not retry it or a later like', async () => {
 noSocialAction();
 await runActivity('a',{api:global,user:{name:'小雨'} as any});
 expect(await getRow(`seen:a:${post.id}`)).toBeDefined();
 await saveConfig(c=>{c.participants.a.post=false;});
 expect(await reserveActivity('a',false)).toBeUndefined();
 await interact('user','小雨',post.id,{kind:'like'});
 // Drain old-version like-only pending events too.
 await transaction(async s=>{s.put({id:'legacy-like',kind:'event',owner:'a',at:Date.now(),postId:post.id,status:'pending',eventType:'like'});},true);
 expect(await reserveActivity('a',false)).toBeUndefined();
 expect((await getRow<any>('legacy-like')).status).toBe('done');
 expect(safeFetchJson).toHaveBeenCalledTimes(1);
});
it('lets the character consider both new comments, while committing at most one per non-owner round',async()=>{
 await interact('a','阿青',post.id,{kind:'comment',text:'我也喜欢海风'});
 let current=(await getRow<Post>(post.id))!;
 const own=current.comments[0];
 await transaction(async s=>markSeen(s,await getConfig(s),'a',current),true);
 await interact('user','小雨',post.id,{kind:'comment',replyTo:own.id,text:'下次一起？'});
 await interact('user','小雨',post.id,{kind:'comment',text:'这边还有贝壳'});
 current=(await getRow<Post>(post.id))!;
 const fresh=current.comments.filter(x=>x.id!==own.id);
 const allowed=momentsEngagement(current,'a',habitDefaults(),false,fresh.map(x=>x.id)).replyableCommentIds;
 expect(allowed).toEqual(fresh.map(x=>x.id));
 vi.mocked(safeFetchJson).mockImplementation(async(_url,options)=>{
  const request=promptRequest(options);
  expect(request.text).toContain('"firstView":false');
  expect(request.text).toContain('"directCommentIds":["'+fresh[0].id+'"]');
  return {choices:[{finish_reason:'stop',message:{content:JSON.stringify({requestId:request.id,browsed:[post.id],actions:fresh.map((x,i)=>({kind:'comment',postId:post.id,replyTo:x.id,recipientId:'user',text:i?'贝壳也好看':'好呀，一起'})),post:null,important:[]})}}]};
 });
 await runActivity('a',{api:global,user:{name:'小雨'} as any});
 current=(await getRow<Post>(post.id))!;
 const ownComments=current.comments.filter(x=>x.authorId==='a');
 expect(ownComments).toHaveLength(2);
 expect(ownComments[1].replyTo).toBe(fresh[0].id);
 const seen=(await getRow<Seen>(`seen:a:${post.id}`))!;
 expect(seen.projection.comments.filter(x=>x.authorId==='a')).toHaveLength(ownComments.length);
 const cards=(await DB.getMessagesByCharId('a')).filter(x=>x.type==='moments_card');
 expect(cards.at(-1)?.content).toContain('好呀，一起');
 expect(cards.at(-1)?.content).not.toContain('贝壳也好看');
});
it('rejects reconsidering an old root comment when only a new comment arrived',async()=>{
 await transaction(async s=>markSeen(s,await getConfig(s),'a',post),true);
 await interact('user','小雨',post.id,{kind:'comment',text:'新内容'});
 vi.mocked(safeFetchJson).mockImplementation(async(_url,options)=>({choices:[{finish_reason:'stop',message:{content:JSON.stringify({requestId:promptRequest(options).id,browsed:[post.id],actions:[{kind:'comment',postId:post.id,recipientId:'user',text:'重复考虑旧帖'}],post:null,important:[]})}}]}));
 await expect(runActivity('a',{api:global,user:{name:'小雨'} as any})).rejects.toThrow('已读动态只能回应本次新增评论');
 expect((await getRow<Post>(post.id))!.comments).toHaveLength(1);
});
it('preserves the shared thread cap when multiple new replies are submitted',async()=>{
 await interact('user','小雨',post.id,{kind:'comment',text:'根话题'});
 let p=(await getRow<Post>(post.id))!;const root=p.comments[0].id;
 for(let i=0;i<5;i++) await interact('user','小雨',post.id,{kind:'comment',text:'话题进展'+i,replyTo:root});
 p=(await getRow<Post>(post.id))!;
 const targets=p.comments.slice(-2);
 vi.mocked(safeFetchJson).mockImplementation(async(_url,options)=>({choices:[{finish_reason:'stop',message:{content:JSON.stringify({requestId:promptRequest(options).id,browsed:[post.id],actions:targets.map(x=>({kind:'comment',postId:post.id,replyTo:x.id,recipientId:'user',text:'继续'})),post:null,important:[]})}}]}));
 await runActivity('a',{api:global,user:{name:'小雨'} as any});
 const current=(await getRow<Post>(post.id))!;
 expect(current.comments.length).toBeGreaterThanOrEqual(6);
 expect(current.comments.length).toBeLessThanOrEqual(7); // six user replies may exhaust the topic
 expect((await getRow<Seen>(`seen:a:${post.id}`))!.projection.comments).toHaveLength(current.comments.length);
});
it('consumes closed-thread events without forcing the model to answer an unrelated root',async()=>{
 await interact('user','小雨',post.id,{kind:'comment',text:'旧话题'});
 let p=(await getRow<Post>(post.id))!; const root=p.comments[0].id;
 for(let i=0;i<6;i++) await interact('user','小雨',post.id,{kind:'comment',text:'旧回复'+i,replyTo:root});
 await interact('user','小雨',post.id,{kind:'comment',text:'新话题'});
 p=(await getRow<Post>(post.id))!; const fresh=p.comments.at(-1)!.id;
 const newTopicAllowed=momentsEngagement(p,'a',habitDefaults(),true,p.comments.map(x=>x.id)).replyableCommentIds.includes(fresh);
 vi.mocked(safeFetchJson).mockImplementation(async(_url,options)=>({choices:[{finish_reason:'stop',message:{content:JSON.stringify({requestId:promptRequest(options).id,browsed:[post.id],actions:[{kind:'comment',postId:post.id,replyTo:root,recipientId:'user',text:'不应保存'},{kind:'comment',postId:post.id,replyTo:fresh,recipientId:'user',text:'新话题回应'}],post:null,important:[]})}}]}));
 await runActivity('a',{api:global,user:{name:'小雨'} as any});
 p=(await getRow<Post>(post.id))!;
 expect(p.comments.some(x=>x.text==='不应保存')).toBe(false);
 // A new unrelated root is not guaranteed an answer, even when the model asks to respond.
 expect(p.comments.some(x=>x.text==='新话题回应')).toBe(newTopicAllowed);
 expect((await getRow<Seen>(`seen:a:${post.id}`))!.projection.comments).toHaveLength(p.comments.length);
 expect((await rows('event','a')).filter(x=>(x as any).status==='pending')).toHaveLength(0);
 expect((await rows('log','a')).map(x=>(x as any).text).join('\n')).toContain('跳过已收束话题'+(newTopicAllowed?'1':'2')+'条');
 expect((await rows<Log>('log','a')).find(l=>l.posts?.length)?.posts?.[0]).toMatchObject({proposedComments:2,savedComments:newTopicAllowed?1:0,skippedComments:newTopicAllowed?1:2});
});

it("a post owner may select only two replies from a busy new-comment batch", async () => {
  await saveConfig(c => { c.friends.push(["a", "b"]); });
  const ownPost = await publish("a", "阿青", {
    text: "刚下班，今天有点忙", theme: "晚间",
    media: [], visibility: { mode: "all", ids: [] },
  });
  for (let i=0;i<3;i++)
    await interact("b", "乙", ownPost.id, {kind:"comment",text:"我有件不同的事想聊"+i});
  const roots = (await getRow<Post>(ownPost.id))!.comments;
  vi.mocked(safeFetchJson).mockImplementation(async (_url, options) => ({
    choices: [{finish_reason:"stop",message:{content:JSON.stringify({
      requestId:promptRequest(options).id,
      browsed:[ownPost.id],
      actions:roots.map((row,i)=>({kind:"comment",postId:ownPost.id,
        replyTo:row.id,recipientId:"b",text:"第"+i+"件我听见了"})),
      post:null,important:[],
    })}}],
  }));
  await runActivity("a",{api:global,user:{name:"小雨"} as any});
  const actual=(await getRow<Post>(ownPost.id))!.comments;
  expect(actual.filter(c=>c.authorId==="a")).toHaveLength(2);
  expect(actual.filter(c=>c.authorId==="a").map(c=>c.replyTo)).toEqual([roots[0].id,roots[1].id]);
  expect(safeFetchJson).toHaveBeenCalledTimes(1);
});

it('new activity cards retain only the replied ancestor chain while snapshots retain the full witnessed discussion',async()=>{
 await saveConfig(c=>{c.friends=[['a','b']];});
 await transaction(async s=>{
  const p=(await getRow<Post>(post.id,s))!;
  const root=(id:string,text:string)=>({id,authorId:'b',name:'E或其他好友',text,at:Date.now()});
  const answer=(id:string,replyTo:string)=>({id,authorId:'user',name:'帖主A',text:'A-reply-'+replyTo,replyTo,at:Date.now()});
  p.comments=[root('chain-b','unrelated-B'),root('chain-c','unrelated-C'),root('chain-d','unrelated-D'),root('chain-e','E-comment'),answer('chain-ab','chain-b'),answer('chain-ac','chain-c'),answer('chain-ad','chain-d'),answer('chain-ae','chain-e')];
  p.revision++;s.put(p);
 },true);
 vi.mocked(safeFetchJson).mockImplementation(async(_url,options)=>{
  const request=promptRequest(options);
  return {choices:[{finish_reason:'stop',message:{content:JSON.stringify({requestId:request.id,browsed:[post.id],actions:[{kind:'comment',postId:post.id,replyTo:'chain-ae',recipientId:'user',text:'F-reply-A'}],post:null,important:[]})}}]};
 });
 await runActivity('a',{api:global,user:{name:'小雨'} as any});
 const cards=(await DB.getMessagesByCharId('a')).filter(x=>x.type==='moments_card');
 expect(cards).toHaveLength(1);
 const part=(cards[0].metadata as any).momentsActivityParts[0];
 expect(part.post.comments.map((x:any)=>x.text)).toEqual(['E-comment','A-reply-chain-e','F-reply-A']);
 for(const x of ['unrelated-B','unrelated-C','unrelated-D','A-reply-chain-b'])expect(cards[0].content).not.toContain(x);
 const snapshot=await getRow<any>('snapshot:a');expect(snapshot.text).toContain('unrelated-B');
});

it('a model important flag cannot turn a plain browse or like into a new private-chat activity card',async()=>{
 for(const liked of [false,true]){
  vi.mocked(safeFetchJson).mockImplementation(async(_url,options)=>({choices:[{finish_reason:'stop',message:{content:JSON.stringify({requestId:promptRequest(options).id,browsed:[post.id],actions:liked?[{kind:'like',postId:post.id}]:[],post:null,important:[{postId:post.id,summary:'模型把普通见闻再次标为重要'}]})}}]}));
  if(liked)await interact('user','小雨',post.id,{kind:'comment',text:'只有别人之间的讨论'});
  await runActivity('a',{api:global,user:{name:'小雨'} as any});
  expect((await DB.getMessagesByCharId('a')).filter(m=>m.type==='moments_card')).toHaveLength(0);
 }
 expect(await getRow(`seen:a:${post.id}`)).toBeTruthy();expect((await getRow<any>('snapshot:a')).text).toContain('今天去海边');
});
it('importance does not resurrect an already-read reply on a later posting opportunity',async()=>{
 const own=await publish('a','阿青',{text:'新买了一盆小绿植',media:[],visibility:{mode:'all',ids:[]},theme:'绿植'});
 await interact('user','小雨',own.id,{kind:'comment',text:'记得浇水呀'});
 const {markCallSent,applyActivity}=await import('../features/moments/runtime');
 const first=(await reserveActivity('a',false))!;await markCallSent(first.call.id);await applyActivity(first,{requestId:first.call.id,browsed:[own.id],actions:[],post:null,important:[{postId:own.id,summary:'第一次实际读到提醒'}]},actor);
 const before=(await DB.getMessagesByCharId('a')).filter(m=>m.type==='moments_card');expect(before).toHaveLength(0);
 const second=(await reserveActivity('a',false))!;await markCallSent(second.call.id);
 // Re-read the same witnessed material in a valid reserved round: no new comment was created.
 second.posts=first.posts;
 await applyActivity(second,{requestId:second.call.id,browsed:[own.id],actions:[],post:null,important:[{postId:own.id,summary:'又觉得这件事重要'}]},actor);
 expect((await DB.getMessagesByCharId('a')).filter(m=>m.type==='moments_card')).toHaveLength(0);
});

it('does not notify previously read replies again after a shorter browse excerpt replaces the projection',async()=>{
 const own=await publish('a','阿青',{text:'阳台的绿植长出新叶子了',media:[],visibility:{mode:'all',ids:[]},theme:'新叶'});
 for(let i=0;i<16;i++)await interact('user','小雨',own.id,{kind:'comment',text:'提醒-'+i});
 const query=(id:number)=>({id,charId:'a',role:'user',type:'text',content:'看看阿青的朋友圈',timestamp:Date.now()} as any);
 await prepareMomentsQuery('a',[query(200)]);
 expect((await DB.getMessagesByCharId('a')).filter(m=>m.type==='moments_card')).toHaveLength(0);
 const actual=(await getRow<Post>(own.id))!;
 await transaction(async s=>markSeen(s,await getConfig(s),'a',activityMaterial(actual)),true);
 await prepareMomentsQuery('a',[query(201)]);
 expect((await DB.getMessagesByCharId('a')).filter(m=>m.type==='moments_card')).toHaveLength(0);
 await interact('user','小雨',own.id,{kind:'comment',text:'后来真正新增的评论'});await prepareMomentsQuery('a',[query(202)]);
 const cards=(await DB.getMessagesByCharId('a')).filter(m=>m.type==='moments_card');expect(cards).toHaveLength(0);expect((await getRow<any>('snapshot:a')).text).toContain('后来真正新增的评论');
 const backup=await exportMoments(await openDB());validateMomentsBackup(backup);
 const seen=backup.find((r:any)=>r.kind==='seen'&&r.postId===own.id) as any;expect(seen.readCommentIds).toHaveLength(17);
 const legacy=structuredClone(backup);for(const r of legacy)if(r.kind==='seen')delete (r as any).readCommentIds;expect(()=>validateMomentsBackup(legacy)).not.toThrow();
 const invalid=structuredClone(backup);(invalid.find((r:any)=>r.kind==='seen') as any).readCommentIds=[42];expect(()=>validateMomentsBackup(invalid)).toThrow('浏览档案无效');
});

it('a mixed round delivers only the new comment, without an unrelated read receipt',async()=>{
 const own=await publish('a','阿青',{text:'只浏览的旧动态',theme:'日常',media:[],visibility:{mode:'all',ids:[]}});
 await interact('user','小雨',own.id,{kind:'comment',text:'仅阅读的来信'});
 vi.mocked(safeFetchJson).mockImplementation(async(_url,options)=>({choices:[{finish_reason:'stop',message:{content:JSON.stringify({requestId:promptRequest(options).id,browsed:[own.id,post.id],actions:[{kind:'comment',postId:post.id,text:'本轮真实发出的评论'}],post:null,important:[]})}}]}));
 await runActivity('a',{api:global,user:{name:'小雨'} as any});
 const cards=(await DB.getMessagesByCharId('a')).filter(m=>m.type==='moments_card');
 expect(cards).toHaveLength(1);expect(cards[0].content).toContain('本轮真实发出的评论');
 expect(cards[0].content).not.toContain('只浏览的旧动态');expect(cards[0].content).not.toContain('仅阅读的来信');
 expect((await getRow<any>('snapshot:a')).text).toContain('仅阅读的来信');
});

const prepareAutomaticBudget = async (target=1, limit=3) => {
  await saveConfig(c => {
    c.target=target;
    c.limit=limit;
    c.friends=[["a","b"]];
    c.participants.a.habits.hours=Array.from({length:24},(_,i)=>i);
  });
  await transaction(async s => {
    s.put({
      id:"activity:a",kind:"activity",owner:"a",at:Date.now(),
      nextAt:0,postDue:Date.now()+86400000,lastPost:0,
    });
  },true);
};
const seedAutomaticCall = async (id:string, phase:Call["phase"]) =>
  transaction(async s => {
    s.put({id,kind:"call",owner:"b",at:Date.now()-1000,
      day:getLocalDateKey(new Date()),automatic:true,
      phase,revision:1,until:0} satisfies Call);
  },true);

it("failed API attempts still use hard safety budget, but do not exhaust the soft success target", async () => {
  await prepareAutomaticBudget();
  await seedAutomaticCall("failed-auto","failed");
  await transaction(async s=>markSeen(s,await getConfig(s),"a",post),true);
  const ordinary=await publish("b","乙",{text:"又是一个普通日常",theme:"普通日常",
    media:[],visibility:{mode:"all",ids:[]}});
  const task=await reserveActivity("a",true);
  expect(task).toBeDefined();
  expect(task?.posts.map(x=>x.id)).toContain(ordinary.id);
  expect((await rows<Call>("call")).filter(x=>x.automatic && x.phase !== "reserved")).toHaveLength(1);
});

it("after 21-like soft target, a new user post takes precedence over a backlog of ordinary friend posts", async () => {
  await prepareAutomaticBudget();
  await seedAutomaticCall("success-auto","success");
  await transaction(async s=>markSeen(s,await getConfig(s),"a",post),true);
  for(let i=0;i<6;i++)
    await publish("b","乙",{text:"普通帖子"+i,theme:"普通帖子"+i,
      media:[],visibility:{mode:"all",ids:[]}});
  const userNew=await publish("user","小雨",{text:"我刚发的最新动态",theme:"今天",
    media:[],visibility:{mode:"all",ids:[]}});
  const task=await reserveActivity("a",true);
  expect(task).toBeDefined();
  expect(task?.posts.some(p=>p.id===userNew.id)).toBe(true);
  expect(task?.posts[0]?.id).toBe(userNew.id);
  expect(task?.posts.length).toBeLessThanOrEqual(5);
});

it("a direct new user comment also remains eligible above soft target, with no immediate forced response",async()=>{
  await prepareAutomaticBudget();
  await seedAutomaticCall("success-auto","success");
  await transaction(async s=>markSeen(s,await getConfig(s),"a",post),true);
  const own=await publish("a","阿青",{text:"我发的一条动态",theme:"私人的工作",
    media:[],visibility:{mode:"all",ids:[]}});
  await interact("user","小雨",own.id,{kind:"comment",text:"我想问问你今天怎么样"});
  const task=await reserveActivity("a",true);
  expect(task?.posts.some(p=>p.id===own.id)).toBe(true);
  expect(task?.review?.[own.id].directCommentIds).toHaveLength(1);
  // Reservation alone must never trigger an extra provider request.
  expect(safeFetchJson).not.toHaveBeenCalled();
});

it("reaching the hard limit stops even priority user events and failed attempts count for safety",async()=>{
  await prepareAutomaticBudget(1,3);
  for(let i=0;i<3;i++)await seedAutomaticCall("failed-"+i,"failed");
  expect(await reserveActivity("a",true)).toBeUndefined();
  expect((await rows<Call>("call")).filter(x=>x.automatic && x.phase === "failed")).toHaveLength(3);
});

it('one model request can comment on two different authors posts in the same activity',async()=>{
 await saveConfig(c=>{c.friends=[['a','b']];});
 const second=await publish('b','乙',{text:'另一位朋友刚发的动态',theme:'第二条',media:[],visibility:{mode:'all',ids:[]}});
 vi.mocked(safeFetchJson).mockImplementation(async(_url,options)=>{
  const {id}=promptRequest(options);
  return {choices:[{finish_reason:'stop',message:{content:JSON.stringify({requestId:id,browsed:[post.id,second.id],actions:[
   {kind:'comment',postId:post.id,text:'海边的风舒服',recipientId:'user'},
   {kind:'comment',postId:second.id,text:'这条也有想说的',recipientId:'b'},
  ],post:null,important:[]})}}]};
 });
 expect(await runActivity('a',{api:global,user:{name:'小雨'} as any})).toBe(true);
 expect(safeFetchJson).toHaveBeenCalledTimes(1);
 for(const id of [post.id,second.id])expect((await getRow<Post>(id))?.comments.filter(c=>c.authorId==='a')).toHaveLength(1);
});
it('liking both posts while commenting on one marks both seen; later events do not reopen root comments',async()=>{
 await saveConfig(c=>{c.friends=[['a','b']];});
 const second=await publish('b','乙',{text:'第二条仅点赞',theme:'第二条',media:[],visibility:{mode:'all',ids:[]}});
 vi.mocked(safeFetchJson).mockImplementation(async(_url,options)=>{
  const {id}=promptRequest(options);
  return {choices:[{finish_reason:'stop',message:{content:JSON.stringify({requestId:id,browsed:[post.id,second.id],actions:[
   {kind:'like',postId:post.id},{kind:'like',postId:second.id},
   {kind:'comment',postId:post.id,text:'只对第一条有话说',recipientId:'user'},
  ],post:null,important:[]})}}]};
 });
 expect(await runActivity('a',{api:global,user:{name:'小雨'} as any})).toBe(true);
 expect(safeFetchJson).toHaveBeenCalledTimes(1);
 expect((await getRow<Post>(second.id))?.likes.some(x=>x.authorId==='a')).toBe(true);
 expect((await getRow<Post>(second.id))?.comments).toHaveLength(0);
 for(const id of [post.id,second.id])expect(await getRow<Seen>(`seen:a:${id}`)).toBeDefined();
 await interact('user','小雨',second.id,{kind:'comment',text:'新留言'});
 const task=await reserveActivity('a',false);expect(task?.posts.some(p=>p.id===second.id)).toBe(true);
 expect(task?.review?.[second.id]).toMatchObject({firstView:false,allowRoot:false});
 expect(task?.review?.[second.id].newCommentIds.length).toBeGreaterThan(0);
 const trace=(await rows<Log>('log','a')).find(l=>l.posts?.length===2)?.posts;
 expect(trace?.find(p=>p.postId===second.id)).toMatchObject({firstView:true,rootAllowed:true,proposedComments:0,savedComments:0,skippedComments:0,savedLikes:1});
 expect(trace?.find(p=>p.postId===post.id)).toMatchObject({proposedComments:1,savedComments:1,skippedComments:0});
 const backup=await DB.exportFullData(); await DB.importFullData(backup as any);
 expect((await rows<Log>('log','a')).find(l=>l.posts?.length===2)?.posts).toEqual(trace);
 const invalid=structuredClone(backup.momentsRecords!);const entry:any=invalid.find((r:any)=>r.kind==='log'&&r.posts?.length);entry.posts[0].savedComments=-1;
 expect(()=>validateMomentsBackup(invalid)).toThrow('逐条活动日志无效');

});

it('three same-batch posts all keep first-comment eligibility for each fresh viewer',async()=>{
 let clock=Date.now()+1000;vi.spyOn(Date,'now').mockImplementation(()=>clock++);
 const third=await publish('user','小雨',{text:'第三条普通生活动态',theme:'第三条',media:[],visibility:{mode:'all',ids:[]}});
 const second=await publish('user','小雨',{text:'第二条普通生活动态',theme:'第二条',media:[],visibility:{mode:'all',ids:[]}});
 const expected=[post.id,third.id,second.id];
 const observed:string[][]=[];
 for(const id of ['a','b']){
  const task=(await reserveActivity(id,false))!;
  expect(task.posts.map(p=>p.id)).toEqual(expected);
  for(const postId of expected)expect(task.review?.[postId]).toMatchObject({firstView:true,allowRoot:true});
  observed.push(task.posts.map(p=>p.id));
  await transaction(async s=>{const c=await getConfig(s);s.put({...c,lease:undefined});s.put({...task.call,phase:'success',until:0});},true);
 }
 expect(observed[0]).toEqual(observed[1]);
});

it("熬夜不关闭已有朋友圈机会，保留用户浏览发帖资格", async () => {
  const at = Date.parse("2026-12-29T08:00:00+08:00");
  await DB.saveCharacter({...actor,name:"丁程鑫",timeAwarenessEnabled:true,customTimezoneEnabled:true,customTimezone:"Asia/Shanghai"});
  await saveConfig(c => { c.participants.a.habits.hours = [8]; });
  await transaction(async s => {
    s.put({id:"activity:a",kind:"activity",owner:"a",at,nextAt:0,postDue:0,lastPost:0} satisfies Activity);
  },true);
  for(const [role,content,timestamp] of [["assistant","收工啦",at-4*3600000],["user","起床了",at-1000]] as const)
    await DB.saveMessage({charId:"a",role,content,timestamp,type:"text"} as any);
  expect((await reserveActivity("a",true,at))?.canPost).toBe(true);
  expect(await rows<Call>("call")).toHaveLength(1);
  expect((await getConfig()).lease).toBeTruthy();
});

const contactInput = { api: global, user: { name: '小雨' } as any };
const contactRows = async () => (await DB.getMessagesByCharId('a', true)).filter(m => m.metadata?.source === 'moments_contact');
function contactResult(options: any, extra: object = {}) {
  return { choices: [{ finish_reason: 'stop', message: { content: JSON.stringify({
    requestId: promptRequest(options).id, browsed: [post.id], actions: [], important: [], post: null,
    privateContact: { postId: post.id, bubbles: ['看到你去海边了','海风舒服吗'] }, ...extra,
  }) } }] };
}
it('opens a new private chat from a genuinely browsed post without pending messages, using the same single request', async () => {
  vi.mocked(safeFetchJson).mockImplementation(async (_,options) => {
    expect(promptRequest(options).text).toContain('朋友圈有感想找 user');
    return contactResult(options);
  });
  expect(await runActivity('a',contactInput)).toBe(true);
  expect(safeFetchJson).toHaveBeenCalledTimes(1);
  expect((await contactRows()).map(m=>m.content)).toEqual(['看到你去海边了','海风舒服吗']);
  expect((await contactRows()).every(m=>m.role==='assistant' && m.metadata.privateReply===false)).toBe(true);
  const {isVisibleChatMessage,isChatPreviewMessage}=await import('./chatMessageVisibility');
  const {getLastRealCharMessageAt}=await import('./amsg2ExpireGuard');
  expect((await contactRows()).every(m=>isVisibleChatMessage(m)&&isChatPreviewMessage(m))).toBe(true);
  expect(getLastRealCharMessageAt(await contactRows())).toBeTruthy();
  expect((await DB.getMessagesByCharId('b',true)).some(m=>m.metadata?.source==='moments_contact')).toBe(false);
});
it('does not initiate if the model chooses not to, or selects a post it did not browse', async () => {
  vi.mocked(safeFetchJson).mockImplementationOnce(async (_,o)=>contactResult(o,{browsed:[],privateContact:undefined}))
    .mockImplementationOnce(async (_,o)=>contactResult(o,{browsed:[]}));
  await runActivity('a',contactInput);
  await runActivity('a',contactInput);
  expect(await contactRows()).toHaveLength(0);
});
it('retains the old pending reply path and rejects an accompanying new opener',async()=>{
  const id=await DB.saveMessage({charId:'a',role:'user',type:'text',content:'晚餐如何',timestamp:Date.now()-1000});
  vi.mocked(safeFetchJson).mockImplementation(async (_,o)=>{
    expect(promptRequest(o).text).toContain('顺便回复私聊');
    expect(promptRequest(o).text).not.toContain('朋友圈有感想找 user');
    return contactResult(o,{privateReply:{bubbles:['吃过了']}});
  });
  await runActivity('a',contactInput);
  expect(await contactRows()).toHaveLength(0);
  const history=await DB.getMessagesByCharId('a',true);
  expect(history.some(m=>m.content==='吃过了'&&m.metadata?.privateReply)).toBe(true);
  expect(history.find(m=>m.id===id)?.metadata?.privateRepliedAt).toBeTruthy();
});
it('skips an opener if a user message arrives during generation',async()=>{
  vi.mocked(safeFetchJson).mockImplementation(async (_,o)=>{
    await DB.saveMessage({charId:'a',role:'user',type:'text',content:'刚发的消息'});
    return contactResult(o);
  });
  expect(await runActivity('a',contactInput)).toBe(true);
  expect(await contactRows()).toHaveLength(0);
});
it('does not start new chats during the participant quiet hours even on manually triggered browsing',async()=>{
  const { nowInTimeZone, resolveCharTimeZone } = await import('./timezone');
  const hour=nowInTimeZone(resolveCharTimeZone(actor)).getHours();
  await saveConfig(c=>{c.participants.a.habits.quietStart=hour;c.participants.a.habits.quietEnd=(hour+1)%24});
  vi.mocked(safeFetchJson).mockImplementation(async (_,o)=>{
    expect(promptRequest(o).text).not.toContain('朋友圈有感想找 user');
    return contactResult(o);
  });
  await runActivity('a',contactInput);
  expect(await contactRows()).toHaveLength(0);
});
it('does not repeat an unanswered opener for the same post even after the cooldown',async()=>{
  await DB.saveMessage({charId:'a',role:'assistant',type:'text',content:'旧开场',timestamp:Date.now()-2*3600000,metadata:{source:'moments_contact',privateReply:false,momentsContact:{postId:post.id}}});
  vi.mocked(safeFetchJson).mockImplementation(async (_,o)=>{
    expect(promptRequest(o).text).not.toContain('朋友圈有感想找 user');
    return contactResult(o);
  });
  await runActivity('a',contactInput);
  expect(await contactRows()).toHaveLength(1);
});
it('tracks unanswered A even after B and cooldown',async()=>{
  await DB.saveMessage({charId:'a',role:'assistant',type:'text',content:'旧开场',timestamp:Date.now()-2*3600000,metadata:{source:'moments_contact',privateReply:false,momentsContact:{postId:post.id}}});
  await DB.saveMessage({charId:'a',role:'assistant',type:'text',content:'B',timestamp:Date.now()-90*60000,metadata:{source:'moments_contact',privateReply:false,momentsContact:{postId:'B'}}});
  vi.mocked(safeFetchJson).mockImplementation(async (_,o)=>{
    expect(promptRequest(o).text).not.toContain('朋友圈有感想找 user');
    return contactResult(o);
  });
  await runActivity('a',contactInput);
  expect(await contactRows()).toHaveLength(2);
});
it('respects the contact cooldown after the user and character have resumed ordinary conversation',async()=>{
  await DB.saveMessage({charId:'a',role:'assistant',type:'text',content:'旧开场',timestamp:Date.now()-120_000,metadata:{source:'moments_contact',privateReply:false}});
  await DB.saveMessage({charId:'a',role:'user',type:'text',content:'用户接话',timestamp:Date.now()-60_000});
  await DB.saveMessage({charId:'a',role:'assistant',type:'text',content:'正常回复',timestamp:Date.now()-30_000});
  vi.mocked(safeFetchJson).mockImplementation(async (_,o)=>{
    expect(promptRequest(o).text).not.toContain('朋友圈有感想找 user');
    return contactResult(o);
  });
  await runActivity('a',contactInput);
  expect(await contactRows()).toHaveLength(1);
});
it('uses the existing automatic activity path once, without revisiting an already-read post',async()=>{
  const {tick}=await import('../features/moments/runtime');
  await saveConfig(c=>{c.participants.b.enabled=false;c.participants.a.habits.browsesPerDay=8;c.participants.a.habits.hours=Array.from({length:24},(_,i)=>i);});
  await transaction(async s=>{
    const old=await getRow<Activity>('activity:a',s);
    s.put({...old,id:'activity:a',kind:'activity',owner:'a',at:Date.now()-3600000,nextAt:0,postDue:Date.now()+3600000,lastPost:0});
  },true);
  vi.mocked(safeFetchJson).mockImplementation(async (_,o)=>contactResult(o));
  await tick(contactInput);
  expect(safeFetchJson).toHaveBeenCalledTimes(1);
  expect(await contactRows()).toHaveLength(2);
  await tick(contactInput);
  expect(safeFetchJson).toHaveBeenCalledTimes(1);
});
it('rejects expired contact together with its expired activity',async()=>{
  vi.mocked(safeFetchJson).mockImplementation(async (_,o)=>{
    const { id }=promptRequest(o);
    await transaction(async s=>{const call=await getRow<Call>(id!,s);s.put({...call,until:Date.now()-1})},true);
    return contactResult(o);
  });
  await expect(runActivity('a',contactInput)).rejects.toThrow('活动已过期');
  expect(await contactRows()).toHaveLength(0);
});
it('allows a fresh contact after the prior contact has been answered and cooled down',async()=>{
  await DB.saveMessage({charId:'a',role:'assistant',type:'text',content:'旧开场',timestamp:Date.now()-2*3600000,metadata:{source:'moments_contact',privateReply:false,momentsContact:{postId:post.id}}});
  await DB.saveMessage({charId:'a',role:'user',type:'text',content:'用户接话',timestamp:Date.now()-110*60_000});
  await DB.saveMessage({charId:'a',role:'assistant',type:'text',content:'正常回复',timestamp:Date.now()-105*60_000});
  vi.mocked(safeFetchJson).mockImplementation(async (_,o)=>contactResult(o));
  await runActivity('a',contactInput);
  expect(await contactRows()).toHaveLength(3);
});

it('allows a different fresh post after cooldown even without an answer to the previous opener',async()=>{
  await DB.saveMessage({charId:'a',role:'assistant',type:'text',content:'另一条旧开场',timestamp:Date.now()-2*3600000,metadata:{source:'moments_contact',privateReply:false,momentsContact:{postId:'other-post'}}});
  vi.mocked(safeFetchJson).mockImplementation(async (_,o)=>contactResult(o));
  await runActivity('a',contactInput);
  expect(await contactRows()).toHaveLength(3);
});

it('rejects a stale source changed during the model request, rather than opening on old text',async()=>{
  const {revisePost}=await import('../features/moments/revisions');
  vi.mocked(safeFetchJson).mockImplementation(async (_,o)=>{
    await revisePost('user',post.id,{...post,text:'修改后的动态'},false,post.revision);
    return contactResult(o);
  });
  await expect(runActivity('a',contactInput)).rejects.toThrow(/动态或评论已变化|活动已过期或设置变化/);
  expect(await contactRows()).toHaveLength(0);
});
it('rejects a contact if the activity is disabled during the request',async()=>{
  vi.mocked(safeFetchJson).mockImplementation(async (_,o)=>{
    await saveConfig(c=>{c.enabled=false;});
    return contactResult(o);
  });
  await expect(runActivity('a',contactInput)).rejects.toThrow('活动已过期或设置变化');
  expect(await contactRows()).toHaveLength(0);
});

it('announces one proactive delivery with the real bubble count only after the activity saves',async()=>{
  const received: any[]=[];
  const target=new EventTarget();
  target.addEventListener('proactive-message-sent',e=>received.push((e as CustomEvent).detail));
  vi.mocked(safeFetchJson).mockImplementation(async (_,o)=>{
    // Browser-event surface is exercised without a browser or network transport.
    vi.stubGlobal('window',target);
    return contactResult(o);
  });
  try {
    await runActivity('a',contactInput);
    expect(await contactRows()).toHaveLength(2);
    expect(received).toEqual([{charId:'a',charName:'阿青',body:'看到你去海边了 海风舒服吗',count:2,momentsContact:true}]);
  } finally { vi.unstubAllGlobals(); }
});

it.each([false,true])('见面期间仍可浏览但不能私聊，待回=%s',async pending=>{
  const {setAmsgActiveDate}=await import('./amsgInteractionGuard');
  if(pending) await DB.saveMessage({charId:'a',role:'user',type:'text',content:'在吗',timestamp:Date.now()-1000});
  setAmsgActiveDate('a',true,'date-a');
  vi.mocked(safeFetchJson).mockImplementationOnce(async (_,o)=>{
    expect(promptRequest(o).text).not.toMatch(/顺便回复私聊|朋友圈有感想找 user/);
    return contactResult(o,{privateReply:{bubbles:['误发']}});
  });
  expect(await runActivity('a',contactInput)).toBe(true);
  expect(await contactRows()).toHaveLength(0);
  expect((await DB.getMessagesByCharId('a',true)).some(m=>m.content==='误发'||m.metadata?.privateRepliedAt)).toBe(false);
});
it.each([false,true])('请求在途开始见面也拦截，待回=%s',async pending=>{
  const {setAmsgActiveDate}=await import('./amsgInteractionGuard');
  if(pending) await DB.saveMessage({charId:'a',role:'user',type:'text',content:'在吗',timestamp:Date.now()-1000});
  setAmsgActiveDate('b',true,'date-b');
  vi.mocked(safeFetchJson).mockImplementationOnce(async (_,o)=>{
    expect(promptRequest(o).text).toContain(pending?'顺便回复私聊':'朋友圈有感想找 user');
    setAmsgActiveDate('a',true,'date-a');
    return contactResult(o,{privateReply:{bubbles:['误发']}});
  });
  expect(await runActivity('a',contactInput)).toBe(true);
  expect(await contactRows()).toHaveLength(0);
  expect((await DB.getMessagesByCharId('a',true)).some(m=>m.content==='误发'||m.metadata?.privateRepliedAt)).toBe(false);
});

it('凌晨说睡后允许已有活动机会，由模型决定是否浏览',async()=>{
 const {personalRest}=await import('./restAssessment');
 const now=Date.parse('2026-12-30T03:30:00+08:00');
 await DB.saveCharacter({...actor,timeAwarenessEnabled:true,customTimezoneEnabled:true,customTimezone:'Asia/Shanghai',restProfile:personalRest('宋亚轩')});
 await prepareAutomaticBudget();
 await saveConfig(c=>Object.assign(c.participants.a.habits,{quietStart:0,quietEnd:7,lateNightChance:1,lateChatChance:1}));
 for(const [content,dt] of [['我睡了',0],['晚安',1]] as const)await DB.saveMessage({charId:'a',role:'assistant',content,type:'text',timestamp:now-210*60000+dt*60000} as any);
 expect(await reserveActivity('a',true,now)).toBeDefined();
 expect((await getConfig()).lease).toBeDefined();
 expect(await rows('call')).toHaveLength(1);
 expect(await getRow('seen:a:'+post.id)).toBeUndefined();
});
it('自动请求进行中说去睡，返回时放弃点赞并释放锁，保留已请求记录',async()=>{
  await prepareAutomaticBudget();
  const now=Date.now();
  await DB.saveCharacter({...actor,timeAwarenessEnabled:true});
  vi.mocked(safeFetchJson).mockImplementation(async (_url,options)=>{
    await DB.saveMessage({charId:'a',role:'assistant',type:'text',content:'我先去睡了',timestamp:Date.now()} as any);
    const {id}=promptRequest(options);
    return {choices:[{message:{content:JSON.stringify({requestId:id,browsed:[post.id],actions:[{kind:'like',postId:post.id}],post:null,important:[]})},finish_reason:'stop'}]};
  });
  expect(await runActivity('a',contactInput,true)).toBe(false);
  expect(safeFetchJson).toHaveBeenCalledTimes(1);
  expect((await getConfig()).lease).toBeUndefined();
  expect((await getRow<Post>(post.id))?.likes).toHaveLength(0);
  expect((await rows<Call>('call'))[0].error).toContain('休息');
});

it('两人到期时首人请求中休息也不会在同轮再调一次',async()=>{
 const {tick}=await import('../features/moments/runtime');
 await prepareAutomaticBudget(3,4);
 await DB.saveCharacter({...actor,timeAwarenessEnabled:true});
 await saveConfig(c=>{c.participants.b.habits={...c.participants.a.habits}});
 await transaction(async s=>{s.put({id:'activity:b',kind:'activity',owner:'b',at:Date.now(),nextAt:1,postDue:Date.now()+86400000,lastPost:0})},true);
 vi.mocked(safeFetchJson).mockImplementation(async(_,options)=>{
  await DB.saveMessage({charId:'a',role:'assistant',type:'text',content:'我先去睡了',timestamp:Date.now()} as any);
  const {id}=promptRequest(options);
  return {choices:[{message:{content:JSON.stringify({requestId:id,browsed:[post.id],actions:[],post:null,important:[]})},finish_reason:'stop'}]};
 });
 await tick(contactInput);
 expect(safeFetchJson).toHaveBeenCalledTimes(1);
 expect((await rows<Call>('call')).map(x=>x.owner)).toEqual(['a']);
});

it("用户发队友截图，账号在末尾，活动和卡片保留身份，禁止其他人代答",async()=>{
 const description="状态栏".repeat(150)+"\n账号文字为 @时代少年团-丁程鑫\n文案为 听！";
 await transaction(async s=>{
   const raw=(await getRow<Post>(post.id,s))!;
   raw.media=[{kind:"image",virtual:true,description} as any];
   s.put(raw);
 },true);
 const {applyActivity,markCallSent}=await import("../features/moments/runtime");
 const task=(await reserveActivity("a",false))!;
 const prompt=activityPrompt(task);
 expect(prompt).toContain("执行角色ID=a");
 expect(prompt).toContain("@时代少年团-丁程鑫");
 expect(prompt).not.toContain(description);
 await markCallSent(task.call.id);
 const response={requestId:task.call.id,browsed:[post.id],actions:[{kind:"comment",postId:post.id,recipientId:"user",text:"这是他的新视频呀"}],post:null,important:[]};
 await expect(applyActivity(task,response,{...actor,id:"b"})).rejects.toThrow();
 await applyActivity(task,response,actor);
 const card=(await DB.getMessagesByCharId("a")).find(m=>m.type==="moments_card")!;
 expect(card.content).toContain("@时代少年团-丁程鑫");
 expect(card.content).not.toContain(description);
 const part=(card.metadata as any).momentsActivityParts[0];
 expect(part.displayText).toContain(description);
 expect(part.post.owner).toBe("user");
 expect(part.post.comments[0].authorId).toBe("a");
});
