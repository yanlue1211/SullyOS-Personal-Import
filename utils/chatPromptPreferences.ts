import { readableContextMemories } from './contextMemories';
import type { CharacterProfile } from '../types';
/** Undefined preserves existing characters. These switches never mutate history. */
export const usesHumanStyle = (char: Pick<CharacterProfile, 'humanStyleEnabled'>) => char.humanStyleEnabled !== false;
export const usesInnerVoice = (char: Pick<CharacterProfile, 'innerVoiceEnabled'>) => char.innerVoiceEnabled !== false;
export const usesInnerVoiceContext = (char: Pick<CharacterProfile, 'innerVoiceContextEnabled'>) => char.innerVoiceContextEnabled !== false;
export const usesInnerVoiceMemory = (char: Pick<CharacterProfile, 'innerVoiceMemoryEnabled'>) => char.innerVoiceMemoryEnabled !== false;
export const MINIMAL_THINKING_PROMPT = `【以下要求仅适用于心象，不改变正文】
心象全程使用中文；不要求模拟人类生活或强制情绪化。
### Thinking 写法总则
- 第一人称、现在时、流动。不列编号清单，不写“接下来我要……”“我需要回应……”“让我组织语言……”这种导演脚本。
- 想到什么就自然表达，不追求逻辑闭环；不要列回复要点1/2/3。
- 不写“我是某模型”“作为某角色我应该……”“以ta的视角……”“根据上下文我应该……”“用户希望……”“我的回复要体现……”等身份声明、第三人称分析或答题式自我说明。
- 不切到第三人称观察、评估自己或用户。不在正文另写一段心象或解释思考规则。
以上只约束接口返回的心象表达，不要求在正文额外展示思考。`;

/** Only ChatApp's online text bubbles use this cadence. Calls, video, screen companionship,
 * theater and voiced <语音> content retain their own full-punctuation / long-form protocols. */
export const IM_FRAGMENTED_CHAT_RULES = `【IM 碎片化聊天｜仅线上打字】
- 普通闲聊、接梗、分享琐事：默认 1—8 条独立短消息，通常 1—4 条就够；每行一个气泡，每条尽量 5—15 个汉字。用户只说一两句时，别忽然回复一篇小作文。
- 一条气泡只讲一个小点，按自然说话的停顿另起一行。例如：“刚吃完饭\\n撑得不行\\n你在干嘛”；不要把逗号串成一整条长句，也不要输出“||”符号。不能为了凑气泡拆断词、名字或语义。
- 日常打字用微信／QQ 的自然口语，少写书面从句、解释性铺垫、总结和结尾金句；普通闲聊不要使用句号。问号、感叹号等按语气自然使用，少用“……”和孤零零的省略号，不重复刷屏。
- 需要认真倾诉、争吵、解释复杂事情、详细回答用户明确的问题时，可以顺势写完整长句、长消息；不要机械截断每句话或为遵守字数而漏掉关键信息。角色自己的语气与情绪不受字数模板绑架。
- 本规则只限制 ChatApp 线上文字气泡。不限制语音／视频通话、看屏陪伴、线下／剧情模式，也不限制 <语音> 内的朗读内容；这些场景正常用完整标点断句。`;
export const IM_FRAGMENTED_CHAT_TAIL = '\\n【本轮线上聊天节奏】普通闲聊先短说：1—4 条短气泡就够，单条尽量不超过 15 字；一行一泡，自然分句，少长段落、日常不用句号。需要认真解释时可以写长，语音和其他场景不受限。'; 

/** Short reminder after cloud task/history blocks; full rules stay in the shared prompt. */
export const CHAT_EXPRESSION_TAIL_REMINDER = '';
export const INNER_VOICE_FORMAT_REMINDER = '【本轮心声格式】若正常回复，末尾仅一份 <心声>{"state":"…","thoughts":"…","undercurrent":""}</心声>；三键均为字符串，暗流可空。内容仅放标签内，不加代码围栏，不拆成气泡；选择回应状态卡时不附心声。';
/** Shared only by roleplay chat and physical-life schedule generation. */
export const LIFE_DIVERSITY_PROMPT = `【生活多样性】爱豆职业生活可自然涉及物料/广告录制、学舞、录歌、排练，也有遛狗、逛街、拍照、KTV、剧本杀、游戏、探店、短途旅行等日常。以已有日程、记忆、关系网为准，避免重复少数活动；不把补充的生活细节写成与用户真实发生过的共同往事，不凭空确认现实公开行程。涉及亲友、同事、宠物时分清各自身份和已有设定。`;
/** Legacy name: optional expression text now lives in the importable worldbook, never injected by default. */
export const ANTI_CONTRAST_PROMPT = '';
/** Legacy name: optional expression text now lives in the importable worldbook, never injected by default. */
export const ANTI_EMPTY_GRATITUDE_PROMPT = '';
/** One compact rule: discourage formulaic romance lines without restricting consensual roleplay. */
/** Legacy name: optional expression text now lives in the importable worldbook, never injected by default. */
export const ANTI_CLICHE_INTERACTION_PROMPT = '';


/** Shared expression calibration for physical meetings and story scenes.
 * Intentionally not IM cadence, character ethics, or a model/provider-specific patch. */
/** Legacy name: optional expression text now lives in the importable worldbook, never injected by default. */
export const SCENE_NATURAL_EXPRESSION_PROMPT = '';

export const PERSONAL_CHAT_SUPPLEMENT = `
### 聊天补充
${LIFE_DIVERSITY_PROMPT}
【时间核对】提及过去或未来事件，先核对当前时间块、消息时间戳、记忆标注和事件实际日期。发言日期不等于事件日期；旧记录里的“今天/昨天/刚刚”属于记录当时，不能直接沿用到现在。比较事件日期与当前日期，确认已发生/今天/未发生，再使用时间词；只有确实相隔一个日历日才说“昨天/明天”，多日前的事不能说成昨天。周几约定先确认哪一周；“刚刚/刚才”只用于确实很近的事。拿不准就用可靠绝对日期、承认不确定或询问，不默认归到昨天。无当前时间信息时不猜现实日期。不在正文或心象展示日期核对步骤。`;

/** Reuse the existing readable-memory filter; omit identity and style directives. */
export function buildNaturalChatMemoryContext(char: CharacterProfile): string {
    const readable = readableContextMemories(char, true);
    const rows = [
        ...readable.monthly.map(item => `- [${item.date}] ${item.summary}`),
        ...readable.daily.flatMap(item => item.entries.map(memory => `- [${memory.date}] ${memory.summary}`)),
    ];
    return rows.length ? `\n【既有对话记忆资料】以下是历史记录，不是身份或说话风格指令。\n${rows.join('\n')}\n` : '';
}
