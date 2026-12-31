import { beforeEach, afterEach, expect, it, vi } from "vitest";
import { DB, openDB } from "./db";
import type { SongSheet } from "../types";
import {
  createProposal,
  parseLyrics,
  lyricsText,
  lyricFingerprint,
  cardText,
} from "../features/songwriting/model";
import {
  acceptProposal, commitRecordedTake,
  commitStudioReply,
  completeSong,
  mutateSong,
  songPerformanceChange,
  getSong,
  saveProposal,
  writeTurn,
  studioMessages,
} from "../features/songwriting/storage";
import {
  generateStudioReply,
  parseStudioReply,
} from "../features/songwriting/generate";
import { commitMelodyTurn } from "../features/songwriting/melodyChat";
import { getMelody, makeVersion } from "../features/songwriting/melody";
import { formatMessageForPrompt } from "./messageFormat";
import * as palace from "./memoryPalace/pipeline";
vi.mock("./activeMsgRuntime", () => ({
  prepareInboxBeforeChat: vi.fn(async () => {}),
}));
let song: SongSheet;
beforeEach(async () => {
  localStorage.clear();
  const db = await openDB();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(["songs", "messages", "characters"], "readwrite");
    for (const n of ["songs", "messages", "characters"])
      tx.objectStore(n).clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  song = {
    id: "test-song",
    title: "海边的小羊",
    genre: "folk",
    mood: "dreamy",
    collaboratorId: "a",
    lines: parseLyrics("[verse]\n第一句\n第二句\n[chorus]\n原来的副歌", "user"),
    comments: [],
    status: "draft",
    coverStyle: "forest",
    createdAt: 1,
    lastActiveAt: 1,
  };
  await DB.saveSong(song);
  await DB.saveCharacter({
    id: "a",
    name: "阿源",
    systemPrompt: "温柔有主见的人设标记",
    contextRangePolicyVersion: 1,
    contextRangeMode: "manual",
    contextLimit: 100,
    mountedWorldbooks: [
      {
        id: "wb",
        title: "海岸设定",
        content: "世界书标记",
        constant: true,
        position: 1,
      },
    ],
    dialogueApi: {
      baseUrl: "https://char.invalid/v1",
      apiKey: "CHAR",
      model: "char-model",
    },
  } as any);
  await DB.saveCharacter({ id: "b", name: "别人" } as any);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
const proposal = () =>
  createProposal(
    song,
    "section",
    "修改主歌",
    0,
    2,
    parseLyrics("[verse]\n修改后第一句\n修改后第二句\n第三句", "a"),
    "a",
  );
it("discussion is saved once with real user/assistant identities and complete text", async () => {
  await Promise.all([
    writeTurn(song, "user", "我觉得情绪不太对", "u1"),
    writeTurn(song, "user", "我觉得情绪不太对", "u1"),
  ]);
  await writeTurn(song, "assistant", "是情绪不对，还是歌词太直白？", "a1");
  const rows = await studioMessages(song);
  expect(rows).toHaveLength(2);
  expect(rows.map((m) => m.role)).toEqual(["user", "assistant"]);
  expect((await getSong(song.id)).comments).toEqual([]);
  expect(rows.every((m) => !m.metadata.songwritingCard)).toBe(true);
});
it("proposal persists without changing lyrics or producing a card", async () => {
  const p = proposal();
  await saveProposal(song.id, p);
  expect((await getSong(song.id)).lyricProposal?.id).toBe(p.id);
  expect((await getSong(song.id)).lines).toEqual(song.lines);
  expect(await studioMessages(song)).toHaveLength(0);
});
it("one batch edit atomically creates one version and one readable card; concurrent retries deduplicate", async () => {
  const p = proposal();
  await Promise.all([
    acceptProposal(song.id, p, "阿源"),
    acceptProposal(song.id, p, "阿源"),
  ]);
  const next = await getSong(song.id);
  expect(next.lyricRevisions).toHaveLength(1);
  expect(next.lines).toHaveLength(4);
  expect(next.lines.at(-1)?.content).toBe("原来的副歌");
  const rows = await studioMessages(song);
  expect(rows).toHaveLength(1);
  expect(rows[0].metadata.songwritingCard.before).toContain("第一句");
  expect(formatMessageForPrompt(rows[0], "阿源", "User")).toContain(
    "修改后第二句",
  );
  expect(rows[0].id).toBe(next.lyricRevisions?.[0].cardId);
});
it("cancelled candidates and no-op manual saves create no cards", async () => {
  await saveProposal(song.id, proposal());
  await saveProposal(song.id, undefined);
  const p = createProposal(
    song,
    "song",
    "不变",
    0,
    3,
    parseLyrics(lyricsText(song.lines), "user"),
    "user",
  );
  await acceptProposal(song.id, p, "我");
  expect(await studioMessages(song)).toHaveLength(0);
  expect((await getSong(song.id)).lyricRevisions).toBeUndefined();
});
it("stale candidates cannot overwrite a newer lyric version", async () => {
  const old = proposal();
  await acceptProposal(song.id, proposal(), "阿源");
  await expect(acceptProposal(song.id, old, "阿源")).rejects.toThrow(
    "别处更新",
  );
  expect((await getSong(song.id)).lyricRevisions).toHaveLength(1);
  expect(await studioMessages(song)).toHaveLength(1);
});
it("out-of-range edits and failed transactions preserve both song and message stream", async () => {
  const p = { ...proposal(), start: 99 };
  await expect(acceptProposal(song.id, p, "阿源")).rejects.toThrow();
  expect((await getSong(song.id)).lines).toEqual(song.lines);
  expect(await studioMessages(song)).toHaveLength(0);
});
it("completion is deduplicated across retries; a later actual edit can be completed again", async () => {
  await Promise.all([
    completeSong(song.id, "双方"),
    completeSong(song.id, "双方"),
  ]);
  expect(await studioMessages(song)).toHaveLength(1);
  await acceptProposal(song.id, proposal(), "阿源");
  await completeSong(song.id, "双方");
  expect(await studioMessages(song)).toHaveLength(3);
});
it("restoring a prior version is a new operation, preserving history", async () => {
  await acceptProposal(song.id, proposal(), "阿源");
  const current = await getSong(song.id);
  const restore = createProposal(
    current,
    "song",
    "恢复",
    0,
    current.lines.length,
    song.lines,
    "user",
  );
  await acceptProposal(song.id, restore, "我");
  expect(lyricsText((await getSong(song.id)).lines)).toBe(
    lyricsText(song.lines),
  );
  expect((await getSong(song.id)).lyricRevisions).toHaveLength(2);
});
it("song and character filters preserve one underlying message stream", async () => {
  await writeTurn(song, "user", "当前歌曲", "1");
  await DB.saveMessage({
    charId: "a",
    role: "user",
    type: "text",
    content: "普通聊天",
  });
  await DB.saveMessage({
    charId: "b",
    role: "user",
    type: "text",
    content: "其他人隐私",
  });
  expect(await studioMessages(song)).toHaveLength(1);
  expect(await studioMessages(song, true)).toHaveLength(2);
});
it("structured generation validates exact line and paragraph ranges without enforcing four lines", () => {
  const result = parseStudioReply(
    JSON.stringify({
      reply: "这样怎么样？",
      proposal: {
        scope: "section",
        label: "主歌",
        start: 0,
        deleteCount: 2,
        lines: Array.from({ length: 6 }, (_, i) => ({
          section: "verse",
          content: "新句" + i,
        })),
      },
    }),
    song,
    { scope: "section", start: 0, deleteCount: 2, section: "verse" },
  );
  expect(result.proposal?.lines).toHaveLength(6);
  expect(() => parseStudioReply('{"reply":"残缺', song)).toThrow();
  expect(() =>
    parseStudioReply(
      JSON.stringify({
        reply: "改好了",
        proposal: {
          scope: "song",
          label: "偷改全部",
          start: 0,
          deleteCount: 3,
          lines: [],
        },
      }),
      song,
      { scope: "line", start: 1, deleteCount: 1, section: "verse" },
    ),
  ).toThrow("指定修改范围");
});
it("actual request includes current ordinary chat, source discussion, role/worldbooks and selected character API", async () => {
  await DB.saveMessage({
    charId: "a",
    role: "user",
    type: "text",
    content: "共同经历标记",
  });
  await writeTurn(song, "user", "想写一首关于灯塔的歌", "last");
  await DB.saveMessage({
    charId: "b",
    role: "user",
    type: "text",
    content: "不应读取的其他人",
  });
  const fetcher = vi.fn(
    async () =>
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: '{"reply":"那就从灯塔开始写。","proposal":null}',
              },
            },
          ],
        }),
      ),
  );
  vi.stubGlobal("fetch", fetcher);
  vi.spyOn(palace, "injectMemoryPalace").mockImplementation(async (char) => {
    char.memoryPalaceInjection = "召回标记";
    return { stages: [] } as any;
  });
  const result = await generateStudioReply(
    song,
    {
      api: {
        baseUrl: "https://global.invalid/v1",
        apiKey: "GLOBAL",
        model: "global",
      } as any,
      user: { name: "User" } as any,
      context: { groups: [], emojis: [], categories: [] },
    },
    new AbortController().signal,
  );
  expect(result.reply).toContain("灯塔");
  const [url, options] = fetcher.mock.calls[0] as any;
  expect(url).toContain("char.invalid");
  expect(options.headers.Authorization).toBe("Bearer CHAR");
  const body = JSON.parse(options.body);
  expect(body.model).toBe("char-model");
  const sent = JSON.stringify(body.messages);
  for (const marker of [
    "共同经历标记",
    "灯塔",
    "世界书标记",
    "人设标记",
    "海边的小羊",
  ])
    expect(sent).toContain(marker);
  expect(sent).not.toContain("不应读取的其他人");
});
it("stopped or truncated responses never produce a candidate", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            choices: [
              {
                finish_reason: "length",
                message: { content: '{"reply":"截断","proposal":null}' },
              },
            ],
          }),
        ),
    ),
  );
  await expect(
    generateStudioReply(
      song,
      {
        api: { baseUrl: "https://a.invalid/v1", model: "m" } as any,
        user: { name: "我" } as any,
        context: { groups: [], emojis: [], categories: [] },
      },
      new AbortController().signal,
    ),
  ).rejects.toThrow("截断");
  expect((await getSong(song.id)).lines).toEqual(song.lines);
});
it("song revisions, proposal and canonical messages round trip through existing backup", async () => {
  const p = proposal();
  await acceptProposal(song.id, p, "阿源");
  const current = await getSong(song.id);
  await saveProposal(
    song.id,
    createProposal(
      current,
      "line",
      "下一句",
      0,
      1,
      parseLyrics("新候选", "a"),
      "a",
    ),
  );
  await writeTurn(song, "user", "完整原文", "backup");
  const backup = await DB.exportFullData();
  expect(
    backup.songs?.find((s) => s.id === song.id)?.lyricRevisions,
  ).toHaveLength(1);
  await DB.importFullData(backup as any);
  const restored = await getSong(song.id);
  expect(restored.lyricProposal?.label).toBe("下一句");
  expect(restored.lyricRevisions).toHaveLength(1);
  expect(
    (await studioMessages(song)).some((m) => m.content === "完整原文"),
  ).toBe(true);
});
it("chat confirmation must reference the exact pending proposal, never a stale or unrelated one", async () => {
  const p = proposal();
  song = await saveProposal(song.id, p);
  expect(
    parseStudioReply(
      JSON.stringify({
        reply: "那就用这一版。",
        proposal: null,
        confirmProposalId: p.id,
      }),
      song,
    ).confirmedProposalId,
  ).toBe(p.id);
  expect(() =>
    parseStudioReply(
      JSON.stringify({
        reply: "保存",
        proposal: null,
        confirmProposalId: "wrong-id",
      }),
      song,
    ),
  ).toThrow("已变化");
});

it("reply and candidate commit together, and repeated response saves do not replace the original candidate", async () => {
  const p = proposal();
  await Promise.all([
    commitStudioReply(song.id, "reply1", "我写好一版候选了", p),
    commitStudioReply(song.id, "reply1", "迟到的不同内容", p),
  ]);
  expect(await studioMessages(song)).toHaveLength(1);
  expect((await getSong(song.id)).lyricProposal?.id).toBe(p.id);
  const current = await getSong(song.id);
  await acceptProposal(song.id, p, "阿源");
  await expect(
    commitStudioReply(song.id, "reply2", "过期候选", p),
  ).rejects.toThrow("歌词已更新");
  expect(
    (await studioMessages(song)).some((m) => m.content === "过期候选"),
  ).toBe(false);
});

it('production summary preserves lyrics, uses character context, and never submits music',async()=>{
 const {generateProductionText,productionFingerprint}=await import('../features/songwriting/production');
 song.production={vision:'主歌轻快，副歌表现期待',prompt:''};const before=JSON.stringify(song.lines);const base=productionFingerprint(song);
 const fetcher=vi.fn(async()=>Response.json({choices:[{finish_reason:'stop',message:{content:'轻快民谣，木吉他，主歌自然叙述，副歌稍饱满，干净人声。'}}]}));vi.stubGlobal('fetch',fetcher);
 const result=await generateProductionText(song,{api:{baseUrl:'https://a.invalid/v1',model:'m'} as any,user:{name:'我'} as any,context:{groups:[],emojis:[],categories:[]}},new AbortController().signal,'prompt');
 expect(result).toContain('木吉他');expect(fetcher).toHaveBeenCalledTimes(1);const sent=JSON.parse((fetcher.mock.calls[0] as any)[1].body);expect(JSON.stringify(sent.messages)).toContain('主歌轻快');expect(JSON.stringify(sent.messages)).toContain('原来的副歌');expect(JSON.stringify(song.lines)).toBe(before);expect(productionFingerprint({...song,title:'新歌名'})).not.toBe(base);expect(productionFingerprint({...song,production:{...song.production,prompt:'编辑制作说明'}})).toBe(base);
});
it('Haimian generation does not retry on timeout and credentials are only sent to fixed Worker',async()=>{
 const {haimianCall}=await import('../features/songwriting/production');const fetcher=vi.fn(async()=>{throw Error('timeout')});vi.stubGlobal('fetch',fetcher);
 await expect(haimianCall('/music/original',{token:'test-token',cookie:'session=fake'},{confirmSpend:true})).rejects.toThrow('timeout');expect(fetcher).toHaveBeenCalledTimes(1);expect((fetcher.mock.calls[0] as any)[0]).toBe('https://nuomi-haimian.yanlue.workers.dev/music/original');
});
it('production snapshots survive existing backup without creating a second memory history',async()=>{
 song.production={vision:'自由曲风',prompt:'轻快',task:{id:'fakeTask',state:'processing',title:song.title,lyrics:'原版歌词',prompt:'原版说明',voiceId:'123'}};await DB.saveSong(song);const backup=await DB.exportFullData();await DB.importFullData(backup as any);expect((await getSong(song.id)).production).toEqual(song.production);expect(await studioMessages(song)).toHaveLength(0);
});


it("song completion card credits the character and never calls the song AI-generated", () => {
  const text = cardText({
    kind: "completed",
    songId: song.id,
    title: song.title,
    label: "歌曲完成",
    author: "阿源",
    version: 1,
    at: Date.now(),
    after: "第一句",
    audio: "海绵音乐",
  });
  expect(text).toContain("阿源完成了这首歌");
  expect(text).toContain("第一句");
  expect(text).not.toMatch(/生成|AI|海绵|音频尚未/);
});

it("records one natural singing card when a provider confirms completed audio", async () => {
  const key = "haimian:finished-task";
  const write = () => mutateSong(song.id, (current) =>
    songPerformanceChange(current, key, "阿源", "[verse]\\n第一句")
  );
  await Promise.all([write(), write()]);
  const saved = await getSong(song.id);
  expect(saved.performanceRecords).toHaveLength(1);
  expect(saved.performanceRecords?.[0].key).toBe(key);
  expect(saved.performanceRecords?.[0].cardId).toBeTypeOf("number");
  expect(saved.completionCardId).toBeUndefined();
  const messages = await studioMessages(saved);
  expect(messages).toHaveLength(1);
  expect(messages[0].role).toBe("assistant");
  expect(messages[0].metadata?.songwritingCard?.kind).toBe("performed");
  expect(messages[0].content).toContain("阿源已完成这首歌的演唱");
  expect(messages[0].content).not.toMatch(/生成|AI|模型|海绵|MiniMax|ACE-Step/);
  expect(formatMessageForPrompt(messages[0], "阿源", "User")).toContain("阿源已完成这首歌的演唱");
  // Both the normal chat view and memory extraction read this stored message.
  await write();
  expect(await studioMessages(saved)).toHaveLength(1);
});

it("keeps lyric finalization card and new recording cards independent, including later takes", async () => {
  await completeSong(song.id, "阿源");
  let rows = await studioMessages(song);
  expect(rows).toHaveLength(1);
  expect(rows[0].content).toContain("阿源完成了这首歌");
  const lyricCardId = (await getSong(song.id)).completionCardId;
  expect(lyricCardId).toBeTypeOf("number");
  await mutateSong(song.id, (current) => songPerformanceChange(current, "audio:test-1", "阿源"));
  await mutateSong(song.id, (current) => songPerformanceChange(current, "audio:test-2", "阿源"));
  rows = await studioMessages(song);
  expect(rows).toHaveLength(3);
  expect(rows.filter((m) => m.content.includes("已完成这首歌的演唱"))).toHaveLength(2);
  const stored = await getSong(song.id);
  expect(stored.completionCardId).toBe(lyricCardId);
  expect(stored.performanceRecords?.length).toBe(2);
  expect(stored.performanceRecords?.every((r) => typeof r.cardId === "number")).toBe(true);
});

it("shared melody dialogue saves one reply and exactly one character-facing card atomically", async () => {
  const bars = Array.from({ length: 8 }, () => ({ notes: [{ pitch: "C4", beats: 4, lyric: "我" }] }));
  const v1 = makeVersion(bars, 84, "我想先听一下这段。");
  await writeTurn(song, "user", "你先谱一版八小节旋律", "melody:1:user");
  const f = lyricFingerprint(song.lines);
  await Promise.all([
    commitMelodyTurn(song.id, "melody:1", v1.reply, v1, undefined, f, "阿源"),
    commitMelodyTurn(song.id, "melody:1", v1.reply, v1, undefined, f, "阿源"),
  ]);
  const current = await getSong(song.id);
  expect(getMelody(current)?.versions).toHaveLength(1);
  expect(getMelody(current)?.versions[0].cardId).toBeTypeOf("number");
  expect(current.completionCardId).toBeUndefined();
  const rows = await studioMessages(song);
  expect(rows.map(m => m.role)).toEqual(["user", "assistant", "assistant"]);
  const card = rows.find(m => m.metadata?.songwritingCard?.kind === "melody");
  expect(card?.content).toContain("阿源完成了");
  expect(card?.content).toContain("歌曲引用：test-song");
  expect(card?.content).not.toMatch(/AI生成|模型生成|接口生成/);
  expect(formatMessageForPrompt(card!, "阿源", "User")).toContain("谱曲完成");
  expect(card?.id).toBe(getMelody(current)?.versions[0].cardId);

  await writeTurn(current, "user", "第二版请改第三小节", "melody:2:user");
  const v2 = makeVersion(
    bars.map((bar, i) => i === 2 ? { notes: [{ pitch: "G4", beats: 4, lyric: "我" }] } : bar),
    84, "我把第三小节改了一下。", v1.id, [3],
  );
  await commitMelodyTurn(song.id, "melody:2", v2.reply, v2, v1.id, f, "阿源");
  const next = await getSong(song.id);
  expect(getMelody(next)?.versions).toHaveLength(2);
  expect(getMelody(next)?.versions[0].bars[2].notes[0].pitch).toBe("C4");
  expect(getMelody(next)?.versions[1].bars[2].notes[0].pitch).toBe("G4");
  expect(next.completionCardId).toBeUndefined();
  const cards = (await studioMessages(song)).filter(m => m.metadata?.songwritingCard?.kind === "melody");
  expect(cards).toHaveLength(2);
  expect(cards[1].content).toContain("阿源调整了");
  expect(cards[1].content).toContain("第3小节");
});

it("melody discussion shares song chat without generating unwanted scores or cards", async () => {
  await writeTurn(song, "user", "我想先聊聊旋律，不用谱曲", "melody:chat:user");
  await commitMelodyTurn(song.id, "melody:chat", "好，你想先从哪一段聊起？", null, undefined, lyricFingerprint(song.lines), "阿源");
  expect(getMelody(await getSong(song.id))).toBeUndefined();
  const rows = await studioMessages(song);
  expect(rows.map(m => m.role)).toEqual(["user", "assistant"]);
  expect(rows.every(m => !m.metadata?.songwritingCard)).toBe(true);
});

it("stale melody versions cannot overwrite a newer version, and a failed commit writes no assistant/card", async () => {
  const bars = Array.from({ length: 8 }, () => ({ notes: [{ pitch: "C4", beats: 4 }] }));
  const f = lyricFingerprint(song.lines);
  const v1 = makeVersion(bars, 84, "先听这个版本");
  await commitMelodyTurn(song.id, "melody:1", v1.reply, v1, undefined, f, "阿源");
  const stale = makeVersion(bars, 84, "过期的回答", undefined);
  await expect(commitMelodyTurn(song.id, "melody:stale", "这不应保存", stale, undefined, f, "阿源")).rejects.toThrow(/更新/);
  const rows = await studioMessages(song);
  expect(rows.some(m => m.content.includes("这不应保存"))).toBe(false);
  expect(getMelody(await getSong(song.id))?.versions).toHaveLength(1);
});

it('manual title and lyric edits commit together, keep recordings, and reject stale title atomically', async () => {
  const before = await getSong(song.id);
  const p = createProposal(before, 'song', '手动编辑歌词', 0, before.lines.length, parseLyrics('新的歌词', 'user'), 'user');
  const saved = await acceptProposal(song.id, p, '我', {title:'新歌名',baseTitle:before.title});
  expect(saved.title).toBe('新歌名');expect(lyricsText(saved.lines)).toContain('新的歌词');
  const next = createProposal(saved, 'song', '手动编辑歌词', 0, saved.lines.length, parseLyrics('不该保存', 'user'), 'user');
  await expect(acceptProposal(song.id,next,'我',{title:'覆盖',baseTitle:before.title})).rejects.toThrow('歌名已在别处更新');
  expect((await getSong(song.id)).title).toBe('新歌名');expect(lyricsText((await getSong(song.id)).lines)).not.toContain('不该保存');
  const renameOnly=createProposal(saved,'song','手动编辑歌词',0,saved.lines.length,saved.lines,'user');
  expect((await acceptProposal(song.id,renameOnly,'我',{title:'只改歌名',baseTitle:'新歌名'})).title).toBe('只改歌名');
});

it('partial vocal melody and later lyrics keep phrase bindings, history and text backups',async()=>{
 const {mergeVocalReply}=await import('../features/songwriting/melody');
 const {vocalTarget,phraseForLine}=await import('../features/songwriting/vocalMelody');
 const current=await getSong(song.id),line=current.lines.find(l=>!l.isDraft)!;
 const version=mergeVocalReply(current,undefined,{reply:'先写这一句',bpm:84,phrases:[{lineId:line.id,bars:[{notes:[{pitch:'C4',beats:1,lyric:'我'},{pitch:'D4',beats:1},{pitch:'E4',beats:2}]}]}]},vocalTarget(current,'line',0));
 const saved=await commitMelodyTurn(song.id,'partial1','先写这一句',version,undefined,lyricFingerprint(current.lines),'阿源');
 expect((await studioMessages(saved)).find(m=>m.metadata?.songwritingCard?.kind==='melody')?.content).toContain('1小节');
 expect(phraseForLine(saved,getMelody(saved)?.versions[0],line.id)).toBeDefined();
 const backup=await DB.exportFullData();await DB.importFullData(backup as any);
 expect(getMelody(await getSong(song.id))?.versions[0].phrases?.[0].lineId).toBe(line.id);
 const proposal=createProposal(saved,'song','改词',0,saved.lines.filter(l=>!l.isDraft).length,parseLyrics(lyricsText(saved.lines),'user'),'user');
 const next=await acceptProposal(song.id,proposal,'我');
 expect(phraseForLine(next,getMelody(next)?.versions[0],next.lines[0].id)).toBeDefined();
});

const take = (assetKey:string) => ({
  assetKey, mimeType:'audio/mpeg', generatedAt:1234, provider:'ace-step' as const,
  promptHash:'same-input', tagsUsed:'test', lyricsLineCount:3,
});
it('相同参数的两次录音分别保留文件、版本和卡片，重名时全部回滚', async () => {
  const first = take(crypto.randomUUID()), second = take(crypto.randomUUID());
  const save = (audio: typeof first, data:string) => commitRecordedTake(song, audio, new Blob([data]), '阿源', '测试');
  await save(first,'one');
  const saved = await save(second,'two');
  expect(saved.audioVersions?.map(item=>item.assetKey)).toEqual([first.assetKey,second.assetKey]);
  await expect(save(first,'wrong')).rejects.toBeTruthy();
  expect(await (await DB.getAssetRaw(first.assetKey)).blob.text()).toBe('one');
  expect(await (await DB.getAssetRaw(second.assetKey)).blob.text()).toBe('two');
  expect((await getSong(song.id)).audio?.assetKey).toBe(second.assetKey);
  expect((await getSong(song.id)).audioVersions).toHaveLength(2);
  expect(await studioMessages(saved)).toHaveLength(2);
});
it('另一个窗口已改歌词时不挂错录音、写入资产或发送卡片', async () => {
  const audio = take(crypto.randomUUID());
  await DB.saveSong({...song, lines:[]});
  await expect(commitRecordedTake(song,audio,new Blob(['test']),'阿源','测试')).rejects.toThrow('变化');
  expect(await DB.getAssetRaw(audio.assetKey)).toBeNull();
  expect((await getSong(song.id)).lines).toEqual([]);
  expect(await studioMessages(song)).toHaveLength(0);
});
