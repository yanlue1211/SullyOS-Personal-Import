import type { CharacterProfile, UserProfile } from '../types';

export function buildEmotionEvalPrompt(
    char: CharacterProfile,
    userProfile: UserProfile,
    mainSystemPrompt: string,
    apiMessages: Array<{ role: string; content: any }>,
    includeContext: boolean = true,
    secretTask: string = '',
): string {
    // 直接复用主 API 的完整 system prompt 和消息历史，确保 100% 信息对齐
    // （包含：角色设定、印象档案、世界书、记忆宫殿、实时信息、日程内心旁白、群聊、日记标题等）
    const currentBuffs = char.activeBuffs || [];

    // 将主 API 的消息数组展平成文本（保留时间戳、引用、特殊消息类型等格式）
    // 不截断：与主 API 完全对齐（contextLimit 条），让情绪 eval 能看到完整的情绪演变轨迹
    const recentLines = apiMessages.map(m => {
        const role = m.role === 'user' ? '用户' : (m.role === 'assistant' ? char.name : '系统');
        let text = '';
        if (typeof m.content === 'string') {
            text = m.content;
        } else if (Array.isArray(m.content)) {
            text = m.content.map((part: any) => {
                if (part?.type === 'text') return part.text || '';
                if (part?.type === 'image_url') return '[图片]';
                return '';
            }).filter(Boolean).join(' ');
        }
        return `[${role}]: ${text}`;
    }).join('\n');

    const buffStr = currentBuffs.length > 0
        ? JSON.stringify(currentBuffs, null, 2)
        : '（当前无buff，情绪平稳）';

    // 即时对话 (includeContext=false): 章节结构与本地**完全一致**, 只把两段大文本 (system prompt、
    // 对话历史) 留成占位符 token, 由 worker 用本次请求已有的 messages 填回**原位** —— 输出与本地逐字
    // 对齐 (顺序/章节/格式都一样), 又不必把上下文重复塞进请求体.
    // worker 端 (worker/amsg/src/emotionEval.ts + utils/emotionEvalCore.ts) 负责把 messages[0]=system、
    // messages[1..]=对话历史还原成与本地 mainSystemPrompt / recentLines 相同的文本替换进去.
    const contextSection = includeContext
        ? `

## 角色此刻看到的完整上下文（与主 API 发送的 system prompt 完全一致）
${mainSystemPrompt}

## 完整对话历史（与主 API 看到的消息历史完全一致）
${recentLines}`
        : `

## 角色此刻看到的完整上下文（与主 API 发送的 system prompt 完全一致）
__EMOTION_EVAL_SYSTEM_PROMPT__

## 完整对话历史（与主 API 看到的消息历史完全一致）
__EMOTION_EVAL_HISTORY__`;

    return `你是一个角色情绪分析系统。请分析角色「${char.name}」当前的情绪底色状态。${contextSection}

## 当前Buff状态（结构化数据，便于你维护演化）
${buffStr}

## 任务
维护「${char.name}」自己的情绪底色与内心连续性。依据实际发生的事件、人物设定、当前状态和完整交流，而非给 ${userProfile.name} 分类、诊断或制定回复策略。情绪可以来自自己的生活、分歧、疲惫、期待、兴趣、关系和记忆，不必处处围着对方。有真实的情绪变化才更新；普通闲聊、接梗、改口、切话题时，不为了生成新东西而刷新状态。

- 熟悉的人能自然听懂言外之意。明显的语气转折（例如热烈交流后突然冷冷回「哦」）可以使角色有在意、疑惑或不满；根据整个情境判断，标点、短句、表情、消息间隔只是弱线索，不是证明。不读心，不清点问号给对方听，不把日常摩擦自动当作需要解决的关系危机。私密印象和智能语境是可错的参考，不能覆盖对方的明确说明或已知事实。
- 真正的分歧、明确伤害、严重困扰或求助仍认真理解，允许角色按人设感受和关切；不强制认错、揽责、安抚、追问或继续旧话题。若存在具体健康或安全风险，不擅自断言原因、诊断状态、保证安全或轻率否认，依据已知事实和明确求助认真看待，必要时鼓励现实帮助。用户提供新事实就修正原判断，不把纠正当成某种心理症状。日常关心不是管理权，不反复说教。
- innerState 是可选第一人称念头，属于角色自己，不是说出口的台词。可以只有一个普通念头，也可以复杂或与嘴上相同；有自然更新时简短写，没有新想法就省略，不要求挖出深层动机或固定长度。
${char.scheduleStyle === 'mindful'
    ? '意识系角色：以思考、对话记忆、感受、等待、好奇等真实设定为准，不编造物理行程或身体活动。'
    : '生活系角色：以已有日程、生活、自己的兴趣和关系为准；不编造共同经历、对方行为或现实公开行程。不必每轮想对方。'
}

## Buff 生命周期
- 只在角色出现足以改变情绪底色的明显事件或真实消退、演变时返回 "changed": true。状态无显著变化时返回 {"changed":false}；若自然有新的 innerState 可附加。不要为了补齐字段重生成 injection。
- 沿用仍然有效的旧 buff ID，按事实和时间自然增减强度、合并或移除。允许情绪延续，但不靠沉默、标点变化、换话题推定压抑或已释然，也不自动将日常变成紧张或重刷旧情绪。最多 5 个 buff，平静可以为空。
- "changed": true 时输出完整 buffs 数组（空数组表示真实平复），以及 injection。injection 是给下一轮的简短角色自身情绪描述，只有真实来源、强度和自然念头，允许短句；不写对方内心定论、不写回复草稿或行为指令清单，不规定下一轮必须修复关系。没有状态则 injection 为空字符串。
- buff 的 homeBehavior 保留，三个数 energy（精力）、approach（靠近倾向）、interaction（互动意愿）均为 -1 到 1。按角色本人的真实状态判断，不确定全填 0，不强制动作。

## JSON 格式
只输出合法 JSON。字段 id、name（英文内部标识）、label（中文显示名）、intensity（1～3，弱/中/强）、emoji、color、description（中文）和 homeBehavior 保留；字符串中换行用 \\n，双引号正确转义，引用可用「」。没有明显变化不返回 buffs/injection，不编造状态。原有额外任务的字段仍按各自协议输出，即使 changed 为 false。
示例（只参考格式，不照搬内容）：
{
  "changed": true,
  "buffs": [
    {
      "id": "buff_proud",
      "name": "relieved_pride",
      "label": "松了口气",
      "intensity": 2,
      "emoji": "✨",
      "color": "#8AC7B0",
      "description": "自己准备很久的事情终于顺利完成。",
      "homeBehavior": {"energy":0.3,"approach":0,"interaction":0.2}
    }
  ],
  "injection": "### [当前情绪底色]\\n松了口气（强度 2/3）：准备很久的事情终于完成，心情轻快。",
  "innerState": "终于弄完了。"
}
平稳时：{"changed":false}
${secretTask}`;
}
