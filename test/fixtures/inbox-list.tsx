/** Real Inbox rendering and cursor-backed previews, with only synthetic local data. */
import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import Inbox from '../../apps/Inbox';
import { OSPreviewProvider } from '../../context/OSContext';
import { DB } from '../../utils/db';
import { markHint } from '../../utils/inboxHints';
import type { CharacterProfile, GroupProfile, OSTheme } from '../../types';

const palette = ['#c8d8f4', '#e7c5d3', '#dce8cc', '#f5d9b3', '#d3d0eb', '#c9e4de', '#efddc8', '#bdd4e2', '#eae2cf'];
const figures = [
  '<circle cx="50" cy="46" r="25" fill="#ffed9e"/><path d="M0 77L32 43 54 70 75 36 100 70V100H0Z" fill="#567e91"/>',
  '<path d="M23 58L20 26 42 39 59 39 82 26 78 58Q79 79 50 81 22 79 23 58Z" fill="#f8eadd"/><circle cx="39" cy="57" r="4" fill="#76575c"/><circle cx="62" cy="57" r="4" fill="#76575c"/><path d="M46 65Q50 69 55 65" fill="none" stroke="#76575c" stroke-width="3"/>',
  '<path d="M50 82V36M50 57Q15 56 21 31 44 31 50 57M50 68Q85 60 80 39 58 40 50 68" fill="#8aaa76" stroke="#64885d" stroke-width="4"/><circle cx="50" cy="29" r="14" fill="#f7d4a0"/>',
  '<path d="M18 33H72V58Q72 78 45 78T18 58Z" fill="#fff4e1"/><path d="M72 39Q96 35 89 52Q86 63 72 61" fill="none" stroke="#fff4e1" stroke-width="8"/><ellipse cx="45" cy="35" rx="26" ry="9" fill="#9d6b4e"/>',
  '<path d="M61 17A32 32 0 1 0 83 69 37 37 0 0 1 61 17Z" fill="#fff1b8"/><circle cx="76" cy="23" r="3" fill="#fff"/><circle cx="85" cy="45" r="2" fill="#fff"/>',
  '<path d="M0 58Q24 34 49 54T100 46V100H0Z" fill="#74b5ba"/><path d="M0 77Q27 54 50 74T100 64V100H0Z" fill="#4a8d9b"/><circle cx="73" cy="25" r="13" fill="#fff2c5"/>',
  '<circle cx="29" cy="36" r="13" fill="#b68964"/><circle cx="71" cy="36" r="13" fill="#b68964"/><circle cx="50" cy="58" r="32" fill="#d6ad84"/><circle cx="39" cy="56" r="4" fill="#73533d"/><circle cx="61" cy="56" r="4" fill="#73533d"/><ellipse cx="50" cy="69" rx="11" ry="8" fill="#f4d9ae"/>',
  '<path d="M10 25L91 48 48 67 35 83 35 53Z" fill="#fff" stroke="#6d9baa" stroke-width="3"/><path d="M35 53L91 48" fill="none" stroke="#6d9baa" stroke-width="3"/>',
  '<path d="M50 16L60 38 85 40 66 56 73 82 50 68 27 82 34 56 15 40 40 38Z" fill="#f1bf63" stroke="#fff3cf" stroke-width="3"/>',
];
const avatar = (i: number) => 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" fill="${palette[i % palette.length]}"/>${figures[i % figures.length]}</svg>`);
const names = ['小满', '阿禾', '云朵', '桂花拿铁', '月亮收藏家', '海边来信', '小栗', '沿着风走', '星星朋友'];
const characters = names.map((name, i) => ({ id: `inbox-demo-${i}`, name: `示例角色${i}`, socialName: name, avatar: avatar(i), systemPrompt: '' })) as CharacterProfile[];
const group: GroupProfile = { id: 'inbox-demo-group', name: '周末一起吃饭 🍿', members: characters.slice(0, 4).map(c => c.id), avatar: avatar(8), createdAt: 1 };
const today = new Date();
const stamp = (days: number, hours: number, minutes: number) => {
  const time = new Date(today); time.setDate(time.getDate() - days); time.setHours(hours, minutes, 0, 0); return +time;
};
const snippets = ['语音示例', '晚点把照片发给你', '刚到家，外面有点冷', '今天的咖啡很好喝', '窗边的月亮特别亮', '图片示例', '明天要记得带伞', '视频示例', '最近很想去看星星'];
for (const [i, c] of characters.entries()) {
  await DB.saveMessage({ charId: c.id, role: 'assistant', type: i === 0 ? 'voice' : i === 5 ? 'image' : 'text', ...(i === 7 ? { metadata: { realMedia: { kind: 'video' } } } : {}), content: snippets[i], timestamp: stamp(i > 6 ? 7 : i > 4 ? 1 : 0, 15, 44 - i * 5) });
}
await DB.saveMessage({ charId: characters[1].id, groupId: group.id, role: 'assistant', type: 'text', content: '晚上见！大家都来', timestamp: stamp(0, 16, 3) });
markHint(`group:${group.id}`, '@全体成员');
localStorage.setItem('chat_draft_inbox-demo-6', '那我明天带过来');
const customCss = '.sully-inbox {background:#fdf4f7;} .sully-inbox-avatar {border-radius:10px;}';
const counts = { 'inbox-demo-0': 2, 'inbox-demo-3': 1, 'inbox-demo-5': 6, 'group:inbox-demo-group': 120 };
const report = { visits: [] as unknown[], tools: [] as string[], closed: 0 };
Object.assign(window, { inboxListQA: report });
function Page() {
  const [theme, setTheme] = useState<Partial<OSTheme>>({ inboxPins: characters.slice(0, 3).map(c => c.id), inboxFavorites: [characters[3].id], ...(location.search.includes('custom') ? { inboxCss: customCss } : {}) });
  return <OSPreviewProvider value={{
    characters, groups: [group], userProfile: { name: '小言', avatar: avatar(2), bio: '' }, theme,
    unreadMessages: counts,
    closeApp: () => report.closed++,
    openInboxTool: (tool: string) => report.tools.push(tool),
    enterConversation: (id: string, isGroup: boolean) => report.visits.push([id, isGroup]),
    updateTheme: async (patch: Partial<OSTheme>) => setTheme(current => ({ ...current, ...patch })),
    addToast: () => {},
  } as any}><Inbox /></OSPreviewProvider>;
}
createRoot(document.getElementById('root')!).render(<Page/>);
