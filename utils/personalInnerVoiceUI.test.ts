// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it } from 'vitest';
import InnerVoiceChip, { INNER_VOICE_THEMES, InnerVoiceCard } from '../features/personal/innerVoice/InnerVoiceChip';
import RecordingEditTrigger from '../features/personal/chatMedia/RecordingEditTrigger';
it('keeps heart content collapsed, opens a dialog, omits empty dark feelings and closes on Escape', async()=>{
 (globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
 const host=document.createElement('div');document.body.append(host);const root=createRoot(host);
 await act(async()=>root.render(React.createElement(InnerVoiceChip,{value:{state:'放下画笔',thoughts:'总算能休息了',undercurrent:''}})));
 expect(document.querySelector('[aria-label="角色心声"]')).toBeNull();
 await act(async()=>host.querySelector('button')!.click());
 const modal=document.querySelector('[aria-label="角色心声"]')!;
 expect(modal.textContent).toContain('总算能休息了');expect(modal.textContent).not.toContain('暗流');
 await act(async()=>window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'})));
 expect(document.querySelector('[aria-label="角色心声"]')).toBeNull();await act(async()=>root.unmount());host.remove();
});
it('opens two independent editable fields from a recording context press',async()=>{
 const host=document.createElement('div');document.body.append(host);const root=createRoot(host);
 await act(async()=>root.render(React.createElement(RecordingEditTrigger,{id:1,transcript:'我下班了',analysis:'语气平静',children:React.createElement('span',null,'声音细节')})));
 await act(async()=>host.firstElementChild!.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true})));
 const areas=document.querySelectorAll('[aria-label="修改语音识别"] textarea');expect(areas).toHaveLength(2);expect((areas[0] as HTMLTextAreaElement).value).toBe('我下班了');expect((areas[1] as HTMLTextAreaElement).value).toBe('语气平静');
 await act(async()=>root.unmount());host.remove();
});

it('renders iridescent rabbit using the existing three-section format and rabbit, bell, wind-chime motifs', async () => {
 (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
 expect(INNER_VOICE_THEMES.rabbit).toBe('镭射兔兔');
 const host=document.createElement('div');document.body.append(host);const root=createRoot(host);
 await act(async()=>root.render(React.createElement(InnerVoiceCard,{theme:'rabbit',value:{state:'在窗边',thoughts:'等一等',undercurrent:'微微期待'}})));
 const card=host.querySelector('.inner-voice-card[data-theme="rabbit"]');
 expect(card).not.toBeNull();
 expect(card?.textContent).toContain('兔兔此刻');
 expect(card?.textContent).toContain('铃音轻响');
 expect(card?.textContent).toContain('花间私语');
 expect(card?.querySelector('.inner-voice-card-heading > span')?.textContent).toBe('🐰');
 expect(card?.querySelector('.inner-voice-card-motif')?.textContent).toBe('🎐');
 expect(card?.querySelector('[data-entry="state"] h4')?.textContent).toContain('🐇');
 expect(card?.querySelectorAll('.inner-voice-card-entry')).toHaveLength(3);
 await act(async()=>root.unmount());host.remove();
});
