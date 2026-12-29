import type { Message } from '../types';

export function mentionFor(message: Message, user: string) {
  if (message.role !== 'assistant' || message.type !== 'text' || !message.groupId) return '';
  // Only explicit, delimited addresses count. Ignore email addresses and longer names.
  let tag = '';
  const name = user.trim();
  for (const match of message.content.matchAll(/(?:^|[\s，,。！!？?、:：])[@＠]/gu)) {
    const text = message.content.slice(match.index! + match[0].length);
    const addressed = (target: string) => target && text.startsWith(target)
      && /^(?:$|[\s，,。！!？?、:：])/u.test(text.slice(target.length));
    if (addressed(name)) return '有人@我';
    if (addressed('全体成员')) tag = '@全体成员';
  }
  return tag;
}

const memory = new Map<string,string>();
export function hint(key: string) {
  try { return localStorage.getItem('inbox.mention.' + key) || ''; }
  catch { return memory.get(key) || ''; }
}
export function markHint(key: string, value = '') {
  if (value && hint(key) === '有人@我') return;
  if (value) memory.set(key, value);
  else memory.delete(key);
  try {
    if (value) localStorage.setItem('inbox.mention.' + key, value);
    else localStorage.removeItem('inbox.mention.' + key);
  } catch {}
}

export function privateDraft(id: string) {
  try { return localStorage.getItem('chat_draft_' + id)?.trim().slice(0, 100) || ''; }
  catch { return ''; }
}
