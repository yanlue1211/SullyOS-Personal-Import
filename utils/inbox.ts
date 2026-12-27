import { summary } from '../features/personal/calls/results';
import type { Message } from '../types';
import { chatPreviewText, isChatPreviewMessage } from './chatMessageVisibility';

export const inboxScope = /^\.sully-inbox(?:-[\w-]+)?(?=[\s.#:[>]|$)/;
export const inboxHint = '.sully-inbox、.sully-inbox-row 等消息列表专属选择器';
export const groupPreview = (m: Message) => isChatPreviewMessage({ ...m, groupId: undefined });
export function preview(m?: Message) {
  if (!m) return '暂无消息';
  if (m.metadata?.callResult) return '[' + summary(m.metadata.callResult) + ']';
  if (m.metadata?.outgoingDeclined) return '[' + (m.metadata.outgoingDeclined === 'video' ? '视频' : '语音') + '通话 · 对方已拒绝] ' + m.content.slice(0,60);
  if (String(m.type).includes('video') || /^data:video\//.test(m.content)) return '[视频]';
  if (/^data:audio\//.test(m.content)) return '[语音]';
  return chatPreviewText({ ...m, content: m.content.slice(0, 220) }).slice(0, 100);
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
