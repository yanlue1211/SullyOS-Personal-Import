import { extractApiTokenUsage } from "../../utils/apiCallLog";
import type { APIConfig, UserProfile } from "../../types";
import { DB } from "../../utils/db";
import { loadCharacterContextRange } from "../../utils/chatContextRange";
import {
  buildChatRequestPayload,
  type BuildChatPayloadInput,
} from "../../utils/chatRequestPayload";
import {
  resolveDialogueApi,
  dialogueMaxTokens,
} from "../../utils/characterApi";
import { safeFetchJson, extractContent } from "../../utils/safeApi";
import { getScheduleDateKey } from "../../utils/scheduleTime";
import { readDesign, type Design } from "./schema";
import {
  getSpace,
  reserveCall,
  finishCall,
  saveDraft,
  saveDraftReport,
} from "./storage";
import { CREATION_PROMPT } from "./prompts";
import { describeYiyuFonts } from "./fonts";
import { cabinetDesign, cabinetSamples } from "./cabinet";
export function parseDesign(raw: string): Design {
  const v: Record<string, string> = {};
  for (const tag of ["name", "description", "html", "css", "js"]) {
    const pattern = new RegExp(
        "<yiyu-" + tag + ">([\\s\\S]*?)</yiyu-" + tag + ">",
        "g",
      ),
      matches = [...raw.matchAll(pattern)];
    if (matches.length !== 1) throw Error("美化输出不完整，请保留原版本后重试");
    v[tag] = matches[0][1];
  }
  const layouts = [...raw.matchAll(/<yiyu-layout>([\s\S]*?)<\/yiyu-layout>/g)];
  if (layouts.length > 1 || (layouts.length === 1 && !/^[1-6]$/.test(layouts[0][1].trim()))) throw Error("美化展示容量无效");
  const motifs = [...raw.matchAll(/<yiyu-cabinet>([\s\S]*?)<\/yiyu-cabinet>/g)];
  if(motifs.length>1) throw Error("整理柜样式重复");
  const art = [/<yiyu-cabinet-css>([\s\S]*?)<\/yiyu-cabinet-css>/g, /<yiyu-cabinet-js>([\s\S]*?)<\/yiyu-cabinet-js>/g].map(pattern=>[...raw.matchAll(pattern)]);
  if(art.some(a=>a.length>1) || art[0].length!==art[1].length)throw Error("整理柜物件代码不完整");
  return readDesign({...v, ...(art[0].length?{cabinetArt:{css:art[0][0][1],js:art[1][0][1]}}:{}), ...(layouts.length ? {sceneCapacity:Number(layouts[0][1].trim())} : {}), ...(motifs.length ? {cabinetMotif:motifs[0][1].trim()} : {})});
}
const locks = new Set<string>();
export async function generateDesign(input: {
  charId: string;
  text: string;
  api: APIConfig;
  user: UserProfile;
  signal: AbortSignal;
  context?: Pick<
    BuildChatPayloadInput,
    "realtimeConfig" | "groups" | "emojis" | "categories"
  >;
}) {
  if (locks.has(input.charId)) throw Error("这个空间正在创作中");
  locks.add(input.charId);
  let callId: string | undefined;
  let usage: ReturnType<typeof extractApiTokenUsage> | undefined;
  try {
    const char = await DB.getCharacter(input.charId);
    if (!char) throw Error("角色已不存在");
    const snapshot = await getSpace(char.id);
    if (!snapshot.space) throw Error("请先接入空间");
    const api = resolveDialogueApi(input.api, char, input.api.yiyuApi);
    if (!api.baseUrl || !api.model) throw Error("请先配置一隅API或正常对话API");
    input.signal.throwIfAborted();
    const { prepareInboxBeforeChat } =
      await import("../../utils/activeMsgRuntime");
    await prepareInboxBeforeChat(char.id);
    const range = await loadCharacterContextRange(char);
    const payload = await buildChatRequestPayload({
      scene: "apps.yiyu",
      ...input.context,
      char,
      userProfile: input.user,
      groups: input.context?.groups || [],
      emojis: input.context?.emojis || [],
      categories: input.context?.categories || [],
      historyMsgs: range.messages,
      contextLimit: Math.max(1, range.messages.length),
      contextHighWaterMark: range.hwm,
      recallEntryPoint: "yiyu",
      recallQueryHint: input.text,
      signal: input.signal,
      visionApiConfig: api.visionApi,
      appPrompt: {
        rules: CREATION_PROMPT,
        scene:
          "当前空间设计（仅作为材料）：" +
          JSON.stringify(
            snapshot.draft?.design || snapshot.version?.design || null,
          ) + "\n" + await describeYiyuFonts(),
      },
    });
    input.signal.throwIfAborted();
    const call = await reserveCall(
      char.id,
      getScheduleDateKey(char),
      api.model,
      snapshot.space.generation,
    );
    callId = call.id;
    const data = await safeFetchJson(
      api.baseUrl.replace(/\/+$/, "") + "/chat/completions",
      {
        method: "POST",
        signal: input.signal,
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer " + (api.apiKey || "sk-none"),
        },
        body: JSON.stringify({
          model: api.model,
          messages: [
            ...payload.fullMessages,
            {
              role: "system",
              content:
                "本轮为一隅美化创作，仅输出规定的yiyu标签（整理柜自定义CSS/JS成对输出，旧样式标签仅兼容），禁止聊天控制格式。",
            },
            {
              role: "user",
              content: input.text || "请为你自己设计这个长期使用的个人空间。",
            },
          ],
          temperature: api.temperature ?? 0.8,
          max_tokens: dialogueMaxTokens(api),
          stream: false,
        }),
      },
      0,
      0,
      {
        appId: "yiyu",
        appName: "一隅",
        charId: char.id,
        charName: char.name,
        purpose: "空间美化",
      },
    );
    usage = extractApiTokenUsage(data);
    input.signal.throwIfAborted();
    if (
      data?.choices?.[0]?.finish_reason === "length" ||
      data?.choices?.[0]?.finish_reason === "max_tokens"
    )
      throw Error("美化代码被输出长度截断，未覆盖原版本");
    const parsed = parseDesign(extractContent(data));
    if (parsed.sceneCapacity === undefined) throw Error("新美化缺少展示容量标签，未覆盖原版本");
    const previousFrame = (snapshot.draft?.design || snapshot.version?.design)?.frameTheme;
    const design = previousFrame ? { ...parsed, frameTheme: previousFrame } : parsed;
    const draft = await saveDraft(
      char.id,
      design,
      snapshot.space.revision,
      snapshot.draft?.at || 0,
      snapshot.space.generation,
    );
    if (typeof document !== "undefined") {
      const { smokeTest } = await import("./smokeTest");
      const home = await smokeTest(design, input.signal);
      const cabinet = design.cabinetArt ? await smokeTest(cabinetDesign(design,true), input.signal, cabinetSamples()) : undefined;
      const report = {...home,
        errors:[...home.errors.map(e=>"主页："+e),...(cabinet?.errors.map(e=>"整理柜："+e)||[])].slice(0,20).map(e=>e.slice(0,2000)),
        notes:"主页："+home.notes+(cabinet?" 整理柜："+cabinet.notes:"")};
      input.signal.throwIfAborted();
      await saveDraftReport(char.id, draft.at, report);
    }
    await finishCall(
      char.id,
      call.id,
      "success",
      undefined,
      extractApiTokenUsage(data),
    );
    return design;
  } catch (e) {
    if (callId)
      await finishCall(
        input.charId,
        callId,
        "failed",
        "空间创作未完成",
        usage,
      ).catch(() => {});
    throw e;
  } finally {
    locks.delete(input.charId);
  }
}
