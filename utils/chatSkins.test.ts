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

import { frameBubbles, skinVars } from '../components/chat/ChatSkins';
it('七色白框默认使用配色，已有气泡和工坊样式优先，头像背景独立',()=>{
  for(const id of Object.keys(skins)) expect(skinVars(id)).toHaveProperty('--skin-base');
  expect(frameBubbles('default',false,[undefined,'.sully-chat-root{background:#fff}'])).toBe(true);
  expect(frameBubbles('dream',false,[])).toBe(false);
  expect(frameBubbles('default',true,[])).toBe(false);
  expect(frameBubbles('default',false,['.sully-bubble-ai{background:red}'])).toBe(false);
});
