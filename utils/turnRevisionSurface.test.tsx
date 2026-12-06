// @vitest-environment jsdom
import React, {act} from 'react';
import {createRoot} from 'react-dom/client';
import {expect,it,vi} from 'vitest';
import TurnRevisionDialog from '../components/chat/TurnRevisionDialog';
import {memoryRepairStyles} from '../components/chat/memoryRepairStyles';
import { readFileSync } from 'node:fs';
it('uses original author surface and text renderer, and previews inner voice before acceptance',async()=>{
 (globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
 const show=vi.spyOn(HTMLDialogElement.prototype,'showModal').mockImplementation(function(){this.setAttribute('open','');});
 const close=vi.spyOn(HTMLDialogElement.prototype,'close').mockImplementation(function(){this.removeAttribute('open');});
 const host=document.createElement('div');document.body.append(host);const root=createRoot(host);
 const voice={state:'放下杯子',thoughts:'不说出口的新想法',undercurrent:''};
 const original={id:1,charId:'c',role:'assistant',type:'text',content:'旧稿',timestamp:1} as any;
 const accept=vi.fn(async()=>{}),done=vi.fn();
 try{
  await act(async()=>root.render(<TurnRevisionDialog charId="c" charName="角色" canRevise roundRows={[original]} onClose={done} onAccept={accept} onPreview={async()=>({mode:'reroll',originals:[original],bubbles:[{type:'text',content:'**新版正文**',metadata:{innerVoice:voice}}]})}/>));
  expect(host.querySelector('dialog')?.classList.contains('memory-repair-root')).toBe(true);
  expect(host.textContent).not.toContain('高级工具');
  expect(host.textContent).not.toContain('手动校准记忆水位');
  expect(host.querySelector('style')?.textContent).toBe(memoryRepairStyles);
  const button=[...host.querySelectorAll('button')].find(b=>b.textContent==='生成候选回复')!;
  await act(async()=>button.click());
  expect(host.querySelector('strong')?.textContent).toBe('新版正文');
  expect(host.querySelector('.inner-voice-card')?.textContent).toContain('不说出口的新想法');
  expect(accept).not.toHaveBeenCalled();
  await act(async()=>[...host.querySelectorAll('button')].find(b=>b.textContent==='采用新版')!.click());
  expect(accept).toHaveBeenCalledOnce();expect(accept.mock.calls[0][0].bubbles[0].metadata.innerVoice).toEqual(voice);
 }finally{await act(async()=>root.unmount());host.remove();show.mockRestore();close.mockRestore();}
});

it('keeps waterline calibration under the original history range entry and guards loaded character history',()=>{
 const modals=readFileSync('components/chat/ChatModals.tsx','utf8');
 const chat=readFileSync('apps/Chat.tsx','utf8');
 const revision=readFileSync('components/chat/TurnRevisionDialog.tsx','utf8');
 expect(modals).toMatch(/紫色 · 记忆宫殿水位线[\s\S]*?<summary[^>]*>高级工具<\/summary>[\s\S]*?disabled=\{!historyLoaded\}[\s\S]*?setModalType\('memory-line-calibration'\)/);
 expect(modals).toContain("modalType === 'memory-line-calibration' && isMemoryPalaceEnabled && historyLoaded && onWaterlineSaved");
 expect(modals).toContain("onClose={() => setModalType('history-manager')} onSaved={onWaterlineSaved}");
 expect(chat).toContain('historyLoaded={historyLoadedFor === char.id}');
 expect(chat).toContain("historyLoadedFor !== activeCharacterId) setModalType('none')");
 expect(revision).not.toContain('WaterlineCalibrationModal');
});
