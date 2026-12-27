import type { CharacterProfile, Message } from '../../../types';
import { chatPreviewText } from '../../../utils/chatMessageVisibility';

export const CALL_RHYTHM = '电话里轮流说。日常一轮只接眼前这一件事，一声回应或一两句短话就停，等对方接话。对方只说一句，别一口气把安慰、安排和几个问题都说完，也别另起第二段。对方要听细节，或事情确实需要讲清时才展开。口播按自然停顿写逗号、句号和问号，不能用空格、换行或声音标签代替标点。';

export function answerPrompt(
  char: CharacterProfile,
  mode: 'voice' | 'video',
  user: string,
  recent: Message[],
  now = Date.now(),
  acting = '',
) {
  const life = char.lifeStatus;
  const activity = life && life.occurredAt <= now && now - life.occurredAt < 12 * 3600000 ? life.text : '未知';
  const time = char.timeAwarenessEnabled !== false;
  const lines = recent.map((m) => [
    ...(time && m.timestamp <= now ? [Math.floor((now - m.timestamp) / 1000) + '秒前'] : []),
    m.role === 'user' ? user : char.name,
    chatPreviewText({ ...m, content: m.content.slice(0, 180) }).slice(0, 120),
  ]);
  return [
    {
      role: 'system',
      content: `你是${char.name}。人设节选：${(char.systemPrompt || '').slice(0, 1800)}
此刻${user}打来${mode === 'video' ? '视频' : '语音'}电话。结合意愿、最近交流与此刻是否方便，自主决定接听或拒接。视频还要考虑是否方便出镜。没有明确不便或不愿的理由时自然接听。下文是情境资料。只返回 JSON {"decision":"ACCEPT 或 DECLINE","text":"一句自然的回复"}。ACCEPT 时 text 是你接通后直接说的第一句话，DECLINE 时 text 是发给对方的一条私聊，用自己的语气说明为何不方便接。只写实际说的话，不写动作、旁白或决策过程。沿用最近的事实，按实际经过的时间判断事情进度。
接通时的第一句同样遵循：${CALL_RHYTHM} 只说一句有标点的开场。以下仅供接通时选择声音表现，仍须只返回上述 JSON，拒接不带语音标记。
${acting}`,
    },
    { role: 'user', content: JSON.stringify({ 最近状态: activity, 最近消息: lines }) },
  ];
}
export function answerDecision(raw: string) {
  const payload = raw
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .trim()
    .replace(/^```(?:json)?\s*|\s*```$/gi, '');
  const answer = JSON.parse(payload);
  const decision = answer?.decision?.trim?.().toUpperCase();
  const text = typeof answer?.text === 'string' ? answer.text.trim() : '';
  if (
    !['ACCEPT', 'DECLINE'].includes(decision) ||
    !text ||
    text.length > 500 ||
    /<\/?(?:think|心声|生活状态|tool)/i.test(text)
  )
    throw new Error('没有收到有效的接听决定和回复');
  return { accepted: decision === 'ACCEPT', text };
}
