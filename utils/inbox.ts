import { summary } from '../features/personal/calls/results';
import type { Message } from '../types';
import { readResponseStatus } from '../features/personal/responseStatus/protocol';
import { parseVirtualMedia } from '../features/personal/chatMedia/format';
import { chatPreviewText } from './chatPreviewText';
import { stripFishCuesForDisplay } from './voiceCues';
import { isChatPreviewMessage } from './chatMessageVisibility';

export const inboxScope = /^\.sully-inbox(?:-[\w-]+)?(?=[\s.#:[>]|$)/;
export const inboxHint = '.sully-inbox、.sully-inbox-row 等消息列表专属选择器';
export const groupPreview = (m: Message) => isChatPreviewMessage({ ...m, groupId: undefined });
// Each descending IndexedDB cursor owns its filter. Never load the conversation to find the sender.
export function inboxCursor(group: boolean) {
  const visible = group ? groupPreview : isChatPreviewMessage;
  let userOnly = false;
  let time: number | undefined;
  return {
    accept(message: Message) {
      if (!visible(message)) return false;
      time ??= message.timestamp;
      if (userOnly) return message.role === 'user';
      const kind = responseKind(message);
      userOnly = kind === 'read' || kind === 'unread';
      return !userOnly;
    },
    get time() { return time; },
  };
}
function responseKind(m: Message) {
  if (m.role !== 'assistant' || !(m.type === 'score_card' || m.metadata?.responseStatus)) return;
  return readResponseStatus(m.content, m.metadata)?.kind;
}
export function preview(m?: Message) {
  if (!m) return '暂无消息';
  if (m.metadata?.callResult) return '[' + summary(m.metadata.callResult) + ']';
  if (m.metadata?.outgoingDeclined) return '[' + (m.metadata.outgoingDeclined === 'video' ? '视频' : '语音') + '通话 · 对方已拒绝] ' + m.content.slice(0,60);
  const status = responseKind(m);
  if (status) return status === 'busy' ? '[忙碌中]' : '暂无消息';
  const kind = m.metadata?.realMedia?.kind ?? m.metadata?.mediaCleared?.kind;
  if (kind === 'video' || m.metadata?.archivedVideoUnderstanding) return '[视频]';
  if (kind === 'image' || m.type === 'image') return '[图片]';
  if (m.type === 'voice' || m.type === 'audio' || m.metadata?.userVoice) return '[语音]';
  if (m.type === 'text') {
    const media = parseVirtualMedia(m.content);
    if (media) return '[' + media.kind + ']';
    if (m.role === 'assistant' && /<[语語]音[^>]*>/.test(m.content)) return '[语音]';
  }
  if (m.type === 'social_profile_card') return '[分享 Spark 主页]';
  if (m.type === 'social_card') return '[分享帖子]';
  if (String(m.type).includes('video') || /^data:video\//.test(m.content)) return '[视频]';
  if (/^data:audio\//.test(m.content)) return '[语音]';
  const label = chatPreviewText({ ...m, content: m.content.slice(0, 220) });
  return (m.role === 'assistant' && m.type === 'text' ? stripFishCuesForDisplay(label) || '[消息]' : label).slice(0, 100);
}
export function inboxTime(time: number, now = new Date()) {
  if (!time) return '';
  const date = new Date(time);
  const day = (d: Date) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86400000;
  const diff = day(now) - day(date);
  if (!diff) return date.toTimeString().slice(0, 5);
  if (diff === 1) return '昨天';
  if (diff > 1 && diff < 7) return '星期' + '日一二三四五六'[date.getDay()];
  return (
    (now.getFullYear() === date.getFullYear() ? '' : date.getFullYear() + '/') +
    (date.getMonth() + 1) +
    '/' +
    date.getDate()
  );
}
export function inboxOrder(a: { pinned: boolean; time: number }, b: typeof a) {
  return Number(b.pinned) - Number(a.pinned) || b.time - a.time;
}
