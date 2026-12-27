import { it, expect } from 'vitest';
import { keepDecorations, skins } from '../components/chat/ChatSkins';
it('keeps decorations and strips old toolbar styling only at render time', () => {
  const before =
    '.sully-chat-root{background:#fed}.sully-chat-header{color:gold}.sully-bubble-ai{border:1px solid}.sully-chat-avatar-wrap::after{background:url("avatar.png")}';
  const after = keepDecorations(before);
  expect(after).toContain('#fed');
  expect(after).toContain('avatar.png');
  expect(after).toContain('.sully-bubble-ai');
  expect(after).not.toContain('gold');
  expect(Object.keys(skins)).toHaveLength(7);
});
