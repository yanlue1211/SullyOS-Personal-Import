import type { Message } from '../types';

export function mentionFor(message: Message, user: string) {
  if (message.role !== 'assistant' || message.type !== 'text' || !message.groupId) return '';
  // Current group replies carry only text. Require a leading address and a token boundary.
  let text = message.content.trimStart();
  let tag = '';
  while (/^[@＠]/u.test(text)) {
    const name = [user.trim(), '全体成员'].find(n => n && text.slice(1).startsWith(n)
      && /^(?:$|[\s，,。！!？?、:：])/u.test(text.slice(1 + n.length)));
    if (!name) break;
    if (name !== '全体成员') return '有人@我';
    tag = '@全体成员';
    text = text.slice(name.length + 1).replace(/^[\s，,、]+/u, '');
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
