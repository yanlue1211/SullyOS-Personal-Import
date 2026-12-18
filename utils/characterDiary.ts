import type { DiaryEntry, Message } from '../types';

/** Used only for an explicit diary generation request, never ordinary chat. */
export function characterDiaryInstructions(independent: boolean, date: string): string {
  return `本次任务：${independent ? `以角色自己的第一人称书写 ${date} 的私人日记，不需要用户先写日记。这是属于角色自己的表达空间，写给自己看，而不是向用户汇报生活或回复用户。` : `阅读用户 ${date} 的日记，以角色口吻写回复日记，回应具体内容，同时分享自己的生活。`}
### 写作重心
发生过的事情只是日记的素材，角色对这些事情的主观体验才是日记的重点。根据自己真正感兴趣、在意或想记录的内容自由展开，包括个人想法、感受、碎碎念、吐槽、自言自语、未说出口的话、突发奇想，以及与某件事有关的联想。
不必完整复述当天的经历，也不必覆盖聊天记录中的所有事件。哪怕只是一个很小的细节、一件在意的事情，或者一个突然冒出来的念头，也可以成为整篇日记的主题。即使当天没有特别值得记录的大事，角色依然可以有自己的思考与表达。
### 个人风格
完全遵循角色原有的人格、年龄、价值观、知识背景、表达习惯与当时的心境。不同角色应当拥有能够体现自身性格的日记文风。
允许思绪跳跃、话题转换、口语化表达、不完整的句子和自然的情绪流露。段落、标点、措辞和叙述节奏由角色自行决定，不要求统一结构、文学性或完整的起承转合。
日记不必始终围绕用户。角色拥有自己的生活、兴趣、烦恼、期待和关注点，也可以记录与用户无关的内容。不默认恋爱关系。
### 篇幅与自由度
通常写约${independent ? '600—1000' : '400—700'}个汉字，可随当日心情、表达欲与角色习惯自然浮动。不要因缺少重大事件就将日记缩减成几句生活摘要，也无需为了达到字数而重复内容或刻意抒情。
自然结束即可，不强制总结、感悟、升华或展望明天。
### 事实边界
聊天记录与已有记忆是可供参考的经历，而不是必须完成的总结清单。尊重已经发生的事实；符合角色设定的个人生活细节可以自然补充，但不得擅自编造用户的行为、双方共同经历或其他未经证实的已完成事件。不要将计划直接视为已经发生的事实，也不要混入日记日期之后的经历。
${independent ? '用户可能读到这篇日记，但正文仍是写给自己的。' : '对用户的回应与自己的生活自然融合，不机械逐条作答。'}`;
}

export function diaryCardBelongsToEntry(message: Pick<Message, 'charId' | 'groupId' | 'role' | 'type' | 'content'>, entry: DiaryEntry): boolean {
  if (message.charId !== entry.charId || message.groupId || message.role !== 'system' || message.type !== 'score_card') return false;
  try {
    const card = JSON.parse(message.content);
    return card?.type === 'diary_card' && card.date === entry.date
      && (card.diaryKind || 'exchange') === (entry.kind || 'exchange')
      && (card.diaryId === undefined || card.diaryId === entry.id);
  } catch { return false; }
}

/** Exclude only the linked legacy card or explicitly identified cards of this diary. */
export function filterDiaryGenerationHistory(messages: Message[], entry: DiaryEntry): Message[] {
  return messages.filter(message => {
    if (!diaryCardBelongsToEntry(message, entry)) return true;
    if (message.id === entry.chatCardMessageId) return false;
    return JSON.parse(message.content).diaryId !== entry.id;
  });
}
