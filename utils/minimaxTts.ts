/**
 * Shared MiniMax TTS utility — used by ChatApp, DateApp, and CallApp
 */
import type { MessageTtsLookup } from './messageVoiceStorage';
import { CharacterProfile, APIConfig } from '../types';
import { resolveMiniMaxApiKey } from './minimaxApiKey';
import { minimaxFetch } from './minimaxEndpoint';
import { hashTtsParams, getCachedTts, saveCachedTts } from './ttsCache';
import { normalizeVoiceTags } from './sanitize';

const DEFAULT_MODEL = 'speech-2.8-hd';
export type MiniMaxParamVersion = 'legacy' | 'natural-v2';

/** 老角色没有该字段时必须继续使用历史参数，避免升级后声音突然变化。 */
export const getMiniMaxParamVersion = (vp: CharacterProfile['voiceProfile']): MiniMaxParamVersion =>
  vp?.minimaxParamVersion === 'natural-v2' ? 'natural-v2' : 'legacy';

const MINIMAX_LANGUAGE_BOOST_ALIASES: Record<string, string> = {
  zh: 'Chinese',
  'zh-cn': 'Chinese',
  'zh-hans': 'Chinese',
  'zh-tw': 'Chinese',
  'zh-hant': 'Chinese',
  yue: 'Chinese,Yue',
  en: 'English',
  ja: 'Japanese',
  ko: 'Korean',
  fr: 'French',
  es: 'Spanish',
  de: 'German',
  ru: 'Russian',
  ar: 'Arabic',
  it: 'Italian',
  pt: 'Portuguese',
  hi: 'Hindi',
  id: 'Indonesian',
  tr: 'Turkish',
  vi: 'Vietnamese',
};

/** 将项目内使用的 ISO 语种码转换成 MiniMax language_boost 的官方枚举。 */
export const normalizeMiniMaxLanguageBoost = (languageBoost?: string): string | undefined => {
  const value = (languageBoost || '').trim();
  if (!value) return undefined;
  return MINIMAX_LANGUAGE_BOOST_ALIASES[value.toLowerCase()] || value;
};

// MiniMax 支持的语气标签 — 这些在 TTS 中会被正确演绎，必须保留
export const VALID_INTERJECTION_TAGS = new Set([
  'chuckle', 'laughs', 'sighs', 'coughs', 'clear-throat', 'groans',
  'breath', 'pant', 'inhale', 'exhale', 'gasps', 'sniffs', 'snorts',
  'lip-smacking', 'humming', 'hissing', 'emm', 'burps', 'sneezes',
]);

// MiniMax voice_setting.emotion 合法取值（整条一个值）。其余/未知一律丢弃不传。
export const VALID_EMOTIONS = new Set([
  'happy', 'sad', 'angry', 'fearful', 'disgusted', 'surprised', 'calm', 'fluent',
]);

/**
 * MiniMax 聊天、电话共用的默认演出指南。用户自定义覆盖仍由原设置控制。
 * 经典模式保留自动标点停顿，显式停顿优先；新版自然模式仅保留显式停顿。
 */
export const VOICE_ACTING_GUIDE = `### MiniMax 语音演出指南

**1. 你是在说话，不是在念稿。**
语音台词只写角色实际说出口的话和合法演出标记，不写舞台指示、系统标记、时间戳或界面文字。不改变角色原有音色与说话习惯。用符合角色日常说话习惯的口语，句子长短自然交错。不要播音腔、客服腔、诗朗诵腔、戏剧腔或刻意压低/拉高语气。无需为了表现情绪而反复添加语气词、重复标点或故意把每个字拆开。

**2. 普通标点负责正常节奏，<#秒数#> 只负责特殊停顿。**
正常说话按文字本来需要的标点写，不必给每句手动标停顿。只有在真实的犹豫、话题或情绪转折、思考后开口、笑或叹气之后需要缓冲时，才使用 MiniMax 原生停顿标记。
- <#0.2#>～<#0.3#>：短暂停顿、轻微犹豫。
- <#0.4#>～<#0.6#>：明显一点的思考、语气转折。
- <#0.7#>～<#1.0#>：确实需要的较长沉默，少用。
有标点时，停顿标记放在标点后。停顿标记可紧接合法 Sound Tag，标记自身会产生停顿，不要再为了停顿补省略号或逗号。只在有实际声音或台词的两个部分之间使用；不要放在整段开头、结尾或连续堆叠。平常一句完整的话可能完全不需要手动停顿。

**3. Sound Tag（声音动作）含义与使用范围。**
Sound Tag 是角色此刻真的发出的声音，不是情绪标签，也不是为了证明角色有情绪而插入的装饰。只使用以下英文半角圆括号标签，按实际语境选择：
- (laughs)：笑出声；开心、觉得好笑或被逗笑时使用。
- (chuckle)：轻哼、低声冷笑；仅用于无奈、嫌弃、不以为然等轻微反应，不用来表达单纯开心。
- (breath)：普通自然换气，不用于刻意制造情绪。
- (inhale)：吸气，例如准备开口或调整呼吸。
- (exhale)：呼气、放松或释放情绪；不是叹气的替代音，不在它前面特地加省略号。
- (gasps)：倒吸气；仅在明显受惊、强烈惊讶等确实会倒吸气时使用，不用于普通疑问。
- (sighs)：叹气；疲惫、无奈、失望或释然时酌情使用，遵守下文专门的停顿规则。
- (sniffs)：吸鼻子；确实需要吸鼻子时使用，不作为难过的固定标志。
- (snorts)：喷鼻息、嗤笑；确实有不屑、嫌弃等反应时使用，不用于日常开心。
- (coughs)：真实咳嗽或生病；不用于轻咳暗示、换气、强调或缓解尴尬。
- (clear-throat)：确实在清嗓子时使用；与 (coughs) 不混用，不为转折而习惯性清嗓。
- (groans)：闷哼、因不适或不耐烦发出的声音；不作为普通撒娇、回应的填充音。
- (lip-smacking)：咂嘴、啧声；确实无语、嫌弃、不耐烦时使用，不在普通句中随意插入。
- (humming)：轻声哼唱或确实带鼻音的敷衍应和；不是一般的“嗯”。
- (emm)：确实需要思考、犹豫、斟酌时的“嗯”；日常闲聊、已有明确答案时不要插入。
- (pant)：真实喘气，如运动后或呼吸急促时；不为普通情绪增加喘息。
- (hissing)：因疼痛等确实发出的“嘶”声；不作普通感叹。
- (burps)：打嗝；仅在真的打嗝时使用。
- (sneezes)：打喷嚏；仅在真的打喷嚏时使用。

较长且有情绪起伏的语音，平均每 2～4 句可以自然出现一次；平淡时少用，普通短句可以完全没有。不要为了凑频率而制造声音，同一段不连续堆叠、不重复同一种动作。非句首的动作前要有自然标点或明确停顿标记作为边界，不额外补无意义标点。除确实需要缓冲的情境外，(exhale)/(breath)/(inhale)/(gasps) 可直接接后续台词，不强制再停顿。普通轻笑也不必一律停顿。
格式示例：✓ (exhale)我为什么要搜这种东西，(lip-smacking)万一被算法记住了怎么办。
错误示例：✗ 我为什么要搜这种东西(lip-smacking)万一被算法记住了怎么办。
如果本来没有标点但需要在动作前停顿，可以用 <#0.3#> 作为边界；不需要声音时直接说话即可。

**4. 尤其不要习惯性叹气。**
(sighs) 仅在真实无奈、疲惫、释然等确实会叹气的时刻使用；不是换段、安慰、撒娇或转折的默认动作，也不要每轮都叹气。通常同一条语音最多一次。可以仅用停顿表达思考或转折，没必要叹气。
如果叹气接在上一句后，通常在自然句末标点之后加 <#0.3#>～<#0.5#> 再叹气；叹气后还要继续说话时加 <#0.4#>～<#0.7#> 再接台词。不要用省略号代替这段停顿，也不要叹完立刻抢着说下一句。示例：
今天真的太累了。<#0.4#>(sighs)<#0.6#>算了，不说了。
不需要叹气的转折：我想了想。<#0.4#>还是明天再去吧。
轻松日常：你吃饭了吗？我刚到家。

**5. Emotion 与声音动作分工。**
Emotion 是整条语音的基础情绪，不是必须填写的字段。正常聊天可以不指定，只有确实有明确情绪时才按当前格式选择合法值 happy、sad、angry、fearful、disgusted、surprised、calm、fluent；普通吐槽、玩笑、撒娇不等于愤怒或悲伤。不要为了表现一点情绪强行指定强烈 emotion，也不要同时堆叠多个强烈声音动作、情绪词和标点来放大效果。台词和少量声音动作轻微配合即可。
外语语音遵循相同原则，语气词换成对应语言的自然口头语；以上标记只写在实际朗读内容里，不写进普通文字消息或字幕。`;

// [happy]/【angry】… 这类情绪标签是给系统读取/设定 emotion 用的，绝不能被朗读或显示出来。
const EMOTION_TAG_RE = /[\[【]\s*(?:happy|sad|angry|fearful|disgusted|surprised|calm|fluent)\s*[\]】]/gi;
/** 移除文本里所有 [emotion] / 【emotion】 标记（任意位置），避免被朗读或显示。 */
export const stripEmotionTags = (text: string): string => (text || '').replace(EMOTION_TAG_RE, '');

/**
 * 把「只给 TTS 用」的演出标记从要显示给用户的文本里清掉。
 * <#秒#> 停顿标记和 (sighs)/(chuckle) 这类动作词是写给语音合成的，
 * 不应该原样出现在聊天气泡 / 转文字面板里（否则用户看到一堆 <#0.4#>）。
 * 只删白名单内的动作词；普通括号内容（比如正常的西文括注）保持不动。
 */
export const cleanVoiceMarkupForDisplay = (text?: string | null): string => {
  if (!text) return '';
  return text
    .replace(/<#\s*[\d.]+\s*#>/g, '')                 // 停顿标记 <#0.4#>
    .replace(/\(([^)]{1,40})\)/g, (m, inner: string) =>
      VALID_INTERJECTION_TAGS.has(inner.trim().toLowerCase()) ? '' : m) // 动作词，仅删白名单
    .replace(/[ \t]{2,}/g, ' ')                        // 合并多余空格
    .replace(/[ \t]+([，。！？、；：,.!?…])/g, '$1')    // 标点前残留空格
    .replace(/([，、；：,])\s*\1+/g, '$1')               // 删标记后留下的连续重复标点
    .replace(/[ \t]*\n[ \t]*/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
};

// 设计：不再做「中文舞台指示 → 语气标签」的猜测式映射（体验差、不可预测、有损）。
// 改为「教 LLM 直接写官方 sound tag」+「客户端只做白名单消毒」。
// 因此这里只保留一个合法标签白名单（上方 VALID_INTERJECTION_TAGS），不保留任何中→英映射表。

/**
 * 消毒括号内容（不做任何映射，只做白名单）：
 * - 中文舞台指示（……）一律删除，绝不读出来；
 * - 西文括号仅保留合法 sound tag（如 (laughs)），其余删除。
 * LLM 现在被要求直接写官方英文 sound tag，所以这里不再翻译中文提示词。
 */
const stripParensPreservingTags = (text: string): string => {
  return stripEmotionTags(text)
    // 中文括号舞台指示：一律删除
    .replace(/（[^）]{0,48}）/g, '')
    // 西文括号：仅保留白名单 sound tag，其余删除
    .replace(/\(([^)]{1,80})\)/g, (_m, inner: string) => {
      const tag = inner.trim().toLowerCase();
      return VALID_INTERJECTION_TAGS.has(tag) ? `(${tag})` : '';
    });
};

/**
 * Clean text for TTS — strip stage directions, system tags, and voice markup.
 * If <语音>...</语音> tag exists, use its content (already translated for TTS).
 * Otherwise, strip（parenthetical cues）so they aren't read aloud.
 * Known interjection tags like (chuckle) / (sighs) are preserved.
 */
export const cleanTextForTts = (raw: string): string => {
  // 0. 语音标签自愈 — 历史坏数据 (未闭合/孤儿闭合/全角符号) 也要能解析出来
  raw = normalizeVoiceTags(raw);
  // 1. If <语音> tag exists (with or without emotion attribute), extract & use its content only
  const voiceTagMatch = raw.match(/<[语語]音[^>]*>([\s\S]*?)<\/\s*[语語]音\s*>/);
  if (voiceTagMatch) {
    return stripParensPreservingTags(voiceTagMatch[1]).replace(/\s+/g, ' ').trim();
  }

  let text = raw;
  // 2. Strip [[...]] system markers
  text = text.replace(/\[\[.*?\]\]/g, '');
  // 3. Strip %%BILINGUAL%% and everything after
  text = text.replace(/%%BILINGUAL%%[\s\S]*/i, '');
  // 4. Strip parenthetical cues (preserving valid interjection tags only)
  text = stripParensPreservingTags(text);
  // 5. Strip <语音>...</语音> / <字幕>...</字幕> tags if they somehow remain
  //    (字幕是显示用的中文对照, 绝不能被朗读)
  text = text.replace(/<[语語]音[^>]*>[\s\S]*?<\/\s*[语語]音\s*>/g, '');
  text = text.replace(/<字幕>[\s\S]*?<\/字幕>/g, '');
  // 6. Collapse whitespace
  text = text.replace(/\s+/g, ' ').trim();
  return text;
};

export interface ParsedVoiceOutput {
  /** Text OUTSIDE the <语音> tag — what shows in the chat bubble. */
  display: string;
  /** TTS-ready spoken text (sanitized: only whitelisted MiniMax sound tags kept). */
  speech: string;
  /**
   * Raw <语音> inner content, whitespace-collapsed only — square-bracket cues and
   * parens are PRESERVED. Fish Audio needs this so its native inline cues
   * ([happy]/[whispering]/[break]…) survive to the API; cleanTextForTtsFish does
   * the provider-appropriate cleaning downstream. Empty when no <语音> tag.
   */
  rawSpeech: string;
  /** Validated MiniMax emotion from the tag's emotion="…" attribute, or undefined. */
  emotion?: string;
  /** Whether a <语音> tag was present at all. */
  hasVoiceTag: boolean;
  /**
   * <字幕>…</字幕> 里的中文对照（外语语音模式下模型显式给出的翻译）。
   * 语音条「转文字」面板的翻译第一优先级用它 —— 有显式字幕就不用猜、不用调 LLM。
   */
  subtitle?: string;
}

// <语音 emotion="happy">…</语音> — emotion attribute optional, single/double/no quotes tolerated.
// 属性前空格可省 (<语音emotion=…> 也认), 闭合标签容许空格 / 简繁互换。
const VOICE_TAG_RE = /<[语語]音(?:[^>]*?emotion\s*=\s*["']?([a-zA-Z]+)["']?)?[^>]*>([\s\S]*?)<\/\s*[语語]音\s*>/;

/**
 * Parse an assistant message into display text + spoken text + emotion.
 * The single source of truth for the structured voice-output format that the
 * LLM is taught to emit. Invalid emotions are dropped (returns undefined) so a
 * malformed attribute can never reach the API.
 */
const SUBTITLE_BLOCK_RE = /<字幕>([\s\S]*?)<\/字幕>/;

export const parseVoiceOutput = (raw: string): ParsedVoiceOutput => {
  if (!raw) return { display: '', speech: '', rawSpeech: '', hasVoiceTag: false };
  // 语音标签自愈: 未闭合 / 孤儿闭合 / 全角符号 / 属性写歪, 先修再配对。
  // 新消息落库前 sanitize 已经修过, 这里主要救历史坏数据 + 非落库调用点 (电话/见面)。
  raw = normalizeVoiceTags(raw);
  const m = raw.match(VOICE_TAG_RE);
  if (!m) {
    // 没有语音标签: 落单的字幕标签剥掉留内文, 别把原始标签当正文
    return { display: raw.replace(/<\/?字幕>/g, '').trim(), speech: '', rawSpeech: '', hasVoiceTag: false };
  }
  const rawEmotion = (m[1] || '').trim().toLowerCase();
  const emotion = VALID_EMOTIONS.has(rawEmotion) ? rawEmotion : undefined;
  const speech = stripParensPreservingTags(m[2]).replace(/\s+/g, ' ').trim();
  // 不做 MiniMax 的括号/情绪标剥离，留给 cleanTextForTtsFish 按鱼声规则处理。
  const rawSpeech = m[2].replace(/\s+/g, ' ').trim();
  const subtitle = raw.match(SUBTITLE_BLOCK_RE)?.[1]?.trim() || undefined;
  // display = 语音块和字幕块之外的文字 (普通闲聊); 字幕单独走 subtitle 字段
  const display = raw
    .replace(/<[语語]音[^>]*>[\s\S]*?<\/\s*[语語]音\s*>/g, '')
    .replace(/<字幕>[\s\S]*?<\/字幕>/g, '')
    .trim();
  return { display, speech, rawSpeech, emotion, hasVoiceTag: true, subtitle };
};

/** 为 TTS 文本插入 MiniMax 原生停顿标签 <#秒数#>，让语音有自然停顿
 * 停顿层次（从短到长）:
 *   ，、；  →  0.06s  微停（换气级）
 *   。！？  →  0.12s  句末停顿
 *   ——     →  0.18s  话题转折 / 拖长
 *   ……     →  0.35s  欲言又止 / 沉默感
 *   \n     →  0.25s  段落换气
 */
const insertAutomaticSpeechBreaks = (text: string): string => {
  if (!text) return '';
  return text
    // 省略号：欲言又止 / 犹豫
    .replace(/[…]{2,}/g, '……<#0.45#>')          // 多个省略号连用，更长
    .replace(/[…]/g, '…<#0.35#>')               // 单个省略号
    .replace(/\.{3,}/g, '...<#0.35#>')           // 英文省略号
    // 破折号：话题转折、语气拉长
    .replace(/——/g, '——<#0.22#>')
    .replace(/--/g, '--<#0.22#>')
    // 句末标点：句子之间留出真实呼吸（别让角色一口气赶完）
    .replace(/([。])/g, '$1<#0.22#>')
    .replace(/([！？!?])/g, '$1<#0.26#>')        // 感叹/疑问停顿更明显
    // 句中标点：换气
    .replace(/([，,])/g, '$1<#0.10#>')
    .replace(/([、；;：:])/g, '$1<#0.07#>')
    // 换行：段落间停顿
    .replace(/\n/g, '\n<#0.30#>')
    // 去重：相邻多个停顿标签只保留最长的那个（封顶 0.6s）
    .replace(/(<#[\d.]+#>[\s]*){2,}/g, (match) => {
      const times = [...match.matchAll(/<#([\d.]+)#>/g)].map(m => parseFloat(m[1]));
      const maxTime = Math.min(Math.max(...times), 0.6);
      return `<#${maxTime.toFixed(2)}#>`;
    });
};

/**
 * 保留经典参数的原有自动标点节奏；手写停顿所在位置以手写值为准，
 * 不再与自动停顿取最大值或被旧的自动停顿 0.6s 上限截断。
 * 先分离显式标记，保护它前面的标点/换行，其他文本仍走原算法。
 */
export const insertSpeechBreaks = (text: string): string => {
  if (!text) return '';
  const parts = text.split(/(<#\s*\d+(?:\.\d+)?\s*#>(?:\s*<#\s*\d+(?:\.\d+)?\s*#>)*)/g);
  if (parts.length === 1) return insertAutomaticSpeechBreaks(text).trim();
  return parts.map((part, index) => {
    if (index % 2 === 1) {
      // 连续手写标记只取最长值，不叠加；按 MiniMax 接口时长边界保护。
      const seconds = [...part.matchAll(/<#\s*(\d+(?:\.\d+)?)\s*#>/g)]
        .map(match => Number(match[1]));
      const duration = Math.min(99.99, Math.max(0.01, ...seconds));
      return '<#' + Number(duration.toFixed(2)) + '#>';
    }
    // 显式停顿之后的空白/换行不额外补停顿。
    const leading = index > 0 ? (part.match(/^\s*/)?.[0] || '') : '';
    const body = part.slice(leading.length);
    // 显式标记之前整组标点都保留，但不再插入自动停顿。
    const trailing = index < parts.length - 1
      ? (body.match(/(?:[。！？!?，,、；;：:…\s]|——|--|\.{3,})+$/)?.[0] || '')
      : '';
    return leading + insertAutomaticSpeechBreaks(body.slice(0, body.length - trailing.length)) + trailing;
  }).join('').trim();
};

/**
 * Soft-clamp a numeric value to keep it within a safe range.
 * Preserves direction and feel but prevents extreme spikes that sound unnatural.
 */
const softClamp = (value: number, limit: number): number => {
  if (Math.abs(value) <= limit) return value;
  // Beyond the limit, compress logarithmically — still moves in the same direction but tapers off
  const sign = value > 0 ? 1 : -1;
  const excess = Math.abs(value) - limit;
  return sign * (limit + Math.log1p(excess) * (limit * 0.15));
};

/** Build timber_weights & voice_modify extras from a voiceProfile. */
export const buildTtsExtras = (
  vp: CharacterProfile['voiceProfile'],
  paramVersion: MiniMaxParamVersion = 'legacy',
) => {
  if (!vp) return {};
  const extras: any = {};
  const tw = vp.timberWeights;
  if (tw && tw.length > 1) {
    extras.timber_weights = (() => {
      const totalWeight = tw.reduce((sum: number, t: any) => sum + (t.weight || 0), 0);
      if (totalWeight === 0) return tw.map((t: any) => ({ voice_id: t.voice_id, weight: Math.round(100 / tw.length) }));
      const raw = tw.map((t: any) => ({ voice_id: t.voice_id, weight: Math.round((t.weight / totalWeight) * 100) }));
      const diff = 100 - raw.reduce((s: number, r: any) => s + r.weight, 0);
      if (diff !== 0) raw[0].weight += diff;
      return raw;
    })();
  }
  if (vp.voiceModify) {
    const vm: any = {};
    if (paramVersion === 'natural-v2') {
      // 新版只按接口的硬边界保护，确保捏声音试听与实际播放采用相同数值。
      const officialClamp = (value: number) => Math.max(-100, Math.min(100, Math.round(value)));
      if (vp.voiceModify.pitch) vm.pitch = officialClamp(vp.voiceModify.pitch);
      if (vp.voiceModify.intensity) vm.intensity = officialClamp(vp.voiceModify.intensity);
      if (vp.voiceModify.timbre) vm.timbre = officialClamp(vp.voiceModify.timbre);
    } else {
      // 经典参数原样保留历史的柔性限幅，防止老角色升级后声音突变。
      if (vp.voiceModify.pitch) vm.pitch = Math.round(softClamp(vp.voiceModify.pitch, 40));
      if (vp.voiceModify.intensity) vm.intensity = Math.round(softClamp(vp.voiceModify.intensity, 30));
      if (vp.voiceModify.timbre) vm.timbre = Math.round(softClamp(vp.voiceModify.timbre, 40));
    }
    if (vp.voiceModify.sound_effects) vm.sound_effects = vp.voiceModify.sound_effects;
    if (Object.keys(vm).length) extras.voice_modify = vm;
  }
  return extras;
};

/**
 * Build voice_setting fields (speed, vol, pitch, emotion) with safe ranges.
 * `emotionOverride` (validated MiniMax emotion, e.g. from a <语音 emotion="…"> tag)
 * wins over the character's static voiceProfile.emotion. Invalid values are ignored.
 */
export const buildVoiceSettings = (
  vp: CharacterProfile['voiceProfile'],
  emotionOverride?: string,
  paramVersion: MiniMaxParamVersion = 'legacy',
) => {
  if (paramVersion === 'natural-v2') {
    const savedEmotion = (vp?.emotion || '').trim().toLowerCase();
    const dynamicEmotion = (emotionOverride || '').trim().toLowerCase();
    // 用户手选的固定情感优先；选择“自动”时才采用每条语音的动态情感。
    const emotion = VALID_EMOTIONS.has(savedEmotion)
      ? savedEmotion
      : (VALID_EMOTIONS.has(dynamicEmotion) ? dynamicEmotion : '');
    return {
      speed: Math.max(0.5, Math.min(2, vp?.speed ?? 1)),
      vol: Math.max(0.01, Math.min(10, vp?.vol ?? 1)),
      pitch: Math.max(-12, Math.min(12, vp?.pitch ?? 0)),
      ...(emotion ? { emotion } : {}),
    };
  }

  const emotion = (emotionOverride && VALID_EMOTIONS.has(emotionOverride))
    ? emotionOverride
    : (vp?.emotion || '');
  return {
    // Clamp speed to 0.75–1.4 for natural human feel (API allows 0.5–2)
    speed: Math.max(0.75, Math.min(1.4, vp?.speed ?? 1)),
    vol: Math.max(0.3, Math.min(2, vp?.vol ?? 1)),
    // Clamp base pitch to ±8 semitones (API allows ±12) to avoid alien sound
    pitch: Math.max(-8, Math.min(8, vp?.pitch ?? 0)),
    // Normalize numbers/English so "2.8" etc. are read naturally
    english_normalization: true,
    ...(emotion ? { emotion } : {}),
  };
};

/**
 * 经典参数自动补标点停顿，显式停顿优先；新版保留模型原生韵律，只尊重文本中明确写出的停顿标签。
 */
export const prepareMiniMaxSpeechText = (
  text: string,
  vp: CharacterProfile['voiceProfile'],
): string => getMiniMaxParamVersion(vp) === 'natural-v2' ? (text || '').trim() : insertSpeechBreaks(text);

export interface MiniMaxTtsPayloadOptions {
  languageBoost?: string;
  emotion?: string;
  voiceId?: string;
  model?: string;
  groupId?: string;
  /** 电话经典模式保留 32k/128k 单声道音频设置。传输格式统一使用 HEX。 */
  legacyTransport?: 'shared' | 'call';
  /** 电话先处理整段再切块；切块后不能二次插入停顿。 */
  textAlreadyPrepared?: boolean;
}

/** 构建版本化 MiniMax 请求；聊天、约会和电话的新版参数共用这一处。 */
export const buildMiniMaxTtsPayload = (
  text: string,
  vp: CharacterProfile['voiceProfile'],
  options: MiniMaxTtsPayloadOptions = {},
): any => {
  const paramVersion = getMiniMaxParamVersion(vp);
  const payloadText = options.textAlreadyPrepared ? (text || '').trim() : prepareMiniMaxSpeechText(text, vp);
  const isLegacyCall = paramVersion === 'legacy' && options.legacyTransport === 'call';
  const payload: any = {
    model: options.model || vp?.model || DEFAULT_MODEL,
    text: payloadText,
    // Inline audio avoids a second, CORS-protected GET to MiniMax's regional OSS.
    // Transport format does not change the voice/acoustic settings or cache key.
    stream: false,
    output_format: 'hex',
    voice_setting: {
      voice_id: options.voiceId ?? vp?.voiceId ?? '',
      ...buildVoiceSettings(vp, options.emotion, paramVersion),
    },
    audio_setting: paramVersion === 'natural-v2' || isLegacyCall
      ? { format: 'mp3', sample_rate: 32000, bitrate: 128000, channel: 1 }
      : { format: 'mp3' },
    ...buildTtsExtras(vp, paramVersion),
  };

  // 旧版参数路径继续保留原始 ISO 短码，唯独粤语必须发送 MiniMax 官方枚举
  // `Chinese,Yue`；`yue` 本身不是 language_boost 的合法值。
  const languageBoost = paramVersion === 'natural-v2' || options.languageBoost?.trim().toLowerCase() === 'yue'
    ? normalizeMiniMaxLanguageBoost(options.languageBoost)
    : options.languageBoost || undefined;
  if (languageBoost) payload.language_boost = languageBoost;
  if (options.groupId) payload.group_id = options.groupId;
  return payload;
};

/** 新版使用独立缓存命名空间，绝不复用经典参数生成的旧音频。 */
export const buildMiniMaxTtsCacheKey = (
  payload: any,
  paramVersion: MiniMaxParamVersion = 'legacy',
): string => hashTtsParams({
  kind: paramVersion === 'natural-v2' ? 'minimax-t2a-natural-v2' : 'minimax-t2a',
  text: payload.text,
  model: payload.model,
  voice_setting: payload.voice_setting,
  timber_weights: payload.timber_weights,
  voice_modify: payload.voice_modify,
  language_boost: payload.language_boost,
  audio_setting: payload.audio_setting,
});

/** Convert hex audio from MiniMax to a playable Blob */
export const convertHexAudioToBlob = (hexAudio: string, mimeType = 'audio/mpeg'): Blob => {
  const cleanHex = hexAudio.trim().replace(/^0x/i, '');
  if (!cleanHex || cleanHex.length % 2 !== 0 || /[^\da-f]/i.test(cleanHex)) {
    throw new Error('MiniMax 返回的 HEX 音频数据格式异常');
  }
  const bytes = new Uint8Array(cleanHex.length / 2);
  for (let i = 0; i < cleanHex.length; i += 2) {
    bytes[i / 2] = Number.parseInt(cleanHex.slice(i, i + 2), 16);
  }
  return new Blob([bytes], { type: mimeType });
};

/** Fetch remote audio URL and return as Blob */
export const fetchRemoteAudioBlob = async (sourceUrl: string): Promise<Blob> => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    // Preserve signed URLs exactly; their signature/cache identity belongs to the upstream.
    const response = await fetch(sourceUrl, { cache: 'no-store', signal: controller.signal });
    if (!response.ok) throw new Error(`音频下载失败（HTTP ${response.status}）`);
    const type = response.headers.get('content-type') || '';
    if (/text\/html|application\/(?:json|xml)/i.test(type)) throw new Error('音频地址返回了错误页面');
    const blob = await response.blob();
    if (!blob.size) throw new Error('音频下载为空文件');
    return blob;
  } finally {
    clearTimeout(timer);
  }
};

export interface TtsSynthesisOptions {
  textAlreadyPrepared?: boolean;
  languageBoost?: string;
  groupId?: string;
  emotion?: string;
  messageLookup?: MessageTtsLookup;
}

export interface TtsResult {
  /** Playable URL for <audio> — a blob: URL when `blob` is present, otherwise a remote MiniMax CDN URL */
  url: string;
  /** Raw audio blob when available. Null when we fell back to the remote URL (CORS / network). */
  blob: Blob | null;
}

/**
 * Call MiniMax TTS and return both the raw blob (if available) and a playable URL.
 * Prefer this variant when you need to persist audio to storage — the blob can be
 * written to IndexedDB so the audio survives page/component reloads.
 */
export async function synthesizeSpeechDetailed(
  text: string,
  char: CharacterProfile,
  apiConfig: APIConfig,
  options?: TtsSynthesisOptions
): Promise<TtsResult> {
  const apiKey = resolveMiniMaxApiKey(apiConfig);
  if (!apiKey) throw new Error('缺少 MiniMax API Key');
  const vp = char.voiceProfile;
  if (!vp?.voiceId && (!vp?.timberWeights || vp.timberWeights.length === 0)) {
    throw new Error('角色未配置语音');
  }

  const paramVersion = getMiniMaxParamVersion(vp);
  const payload = buildMiniMaxTtsPayload(text, vp, {
    languageBoost: options?.languageBoost,
    emotion: options?.emotion,
    textAlreadyPrepared: options?.textAlreadyPrepared,
  });

  // Check the shared cache before hitting the network. Two call sites that
  // build the same payload get the same hash and reuse whichever one synthesized
  // the audio first — across sessions, across apps.
  const cacheKey = buildMiniMaxTtsCacheKey(payload, paramVersion);
  const cached = await getCachedTts(cacheKey, options?.messageLookup);
  if (cached) {
    return { url: URL.createObjectURL(cached), blob: cached };
  }

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${apiKey}`,
    'X-MiniMax-API-Key': apiKey,
  };
  if (options?.groupId) headers['X-MiniMax-Group-Id'] = options.groupId;

  const res = await minimaxFetch('/api/minimax/t2a', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data?.error || `TTS 失败 (HTTP ${res.status})`);

  // Check MiniMax business-level error (can return HTTP 200 with status_code != 0)
  const baseResp = data?.base_resp;
  if (baseResp && baseResp.status_code !== 0 && baseResp.status_code !== undefined) {
    throw new Error(`TTS 业务错误: ${baseResp.status_msg || `status_code=${baseResp.status_code}`}`);
  }

  const audio = data?.data?.audio;
  if (typeof audio !== 'string' || !audio.trim()) {
    // Log full response for debugging
    console.error('[TTS] No audio in response:', JSON.stringify(data).slice(0, 500));
    throw new Error('TTS 返回无音频数据');
  }

  let blob: Blob;
  if (/^https?:\/\//i.test(audio.trim())) {
    try {
      blob = await fetchRemoteAudioBlob(audio.trim());
    } catch (e) {
      // fetch() may fail due to CORS when hitting MiniMax CDN directly;
      // return the raw URL so <audio src=...> can load it without CORS.
      console.warn('[TTS] fetchRemoteAudioBlob failed, returning remote URL directly', (e as any)?.message || e);
      return { url: audio.trim(), blob: null };
    }
  } else {
    blob = convertHexAudioToBlob(audio);
  }
  // Persist to the shared cache in the background — the next identical request
  // (same text + voice settings) will be served locally.
  if (!options?.messageLookup) saveCachedTts(cacheKey, blob).catch(() => { /* ignore */ });
  return { url: URL.createObjectURL(blob), blob };
}

/**
 * Call MiniMax TTS and return a playable URL. Thin wrapper around
 * `synthesizeSpeechDetailed` — use that variant when you also need the raw blob.
 */
export async function synthesizeSpeech(
  text: string,
  char: CharacterProfile,
  apiConfig: APIConfig,
  options?: { languageBoost?: string; groupId?: string; emotion?: string; textAlreadyPrepared?: boolean }
): Promise<string> {
  const { url } = await synthesizeSpeechDetailed(text, char, apiConfig, options);
  return url;
}
