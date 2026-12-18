// @vitest-environment jsdom
import React,{act} from 'react';
import {createRoot,type Root} from 'react-dom/client';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import EmotionSettingsPanel from '../components/chat/EmotionSettingsPanel';
let root:Root,host:HTMLDivElement;const save=vi.fn();
beforeEach(()=>{(globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;save.mockReset();host=document.createElement('div');document.body.append(host);root=createRoot(host);});
afterEach(async()=>{await act(async()=>root.unmount());host.remove();});
async function edit(el:HTMLInputElement,value:string){await act(async()=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(el,value);el.dispatchEvent(new Event('input',{bubbles:true}));});}
const commit=async()=>act(async()=>[...host.querySelectorAll('button')].find(b=>b.textContent==='保存副 API 配置')!.click());
const render=async()=>act(async()=>root.render(<EmotionSettingsPanel char={{id:'emotion',name:'角色',emotionConfig:{enabled:true,api:{baseUrl:'https://own.test/v1',apiKey:'own-key',model:'own'}}} as any} apiPresets={[]} addApiPreset={vi.fn()} onSave={save} onClearBuffs={vi.fn()}/>));
it('rejects partial emotion drafts; intentionally clearing all three fields follows main',async()=>{
 await render();const texts=host.querySelectorAll<HTMLInputElement>('input[type=text]');const key=host.querySelector<HTMLInputElement>('input[type=password]')!;
 await edit(texts[0],'');await commit();expect(save).not.toHaveBeenCalled();expect(host.querySelector('[role=alert]')?.textContent).toContain('地址');
 await edit(key,'');await edit(texts[1],'');await commit();expect(save).toHaveBeenCalledWith({enabled:true,api:undefined});
});
it('keeps a complete emotion endpoint passwordless instead of borrowing another key',async()=>{
 await render();await edit(host.querySelector<HTMLInputElement>('input[type=password]')!,'');await commit();
 expect(save).toHaveBeenCalledWith({enabled:true,api:{baseUrl:'https://own.test/v1',apiKey:'',model:'own'}});
});
