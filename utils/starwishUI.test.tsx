// @vitest-environment jsdom
import React,{act} from 'react';import {createRoot} from 'react-dom/client';import {expect,it} from 'vitest';
import StarwishApp from '../apps/StarwishApp';import {OSPreviewProvider} from '../context/OSContext';import {DB} from './db';import {perform,readState,stateKey} from '../features/starwish/storage';import {emptyState} from '../features/starwish/model';
(globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
async function until(check:()=>boolean){for(let i=0;i<60;i++){if(check())return;await act(async()=>new Promise(r=>setTimeout(r,10)));}throw Error('UI did not settle');}
it('actual App hides an unsent character gift, renders independent bottle controls, opens original text and switches roles',async()=>{const chars=[{id:'ui-wish-a',name:'伙伴A'},{id:'ui-wish-b',name:'伙伴B'}];for(const c of chars){await DB.saveCharacter(c as any);await DB.saveAsset(stateKey(c.id),JSON.stringify({...emptyState(c.id),enabled:true}));}
 const b=await perform(chars[0].id,'user',{action:'create',name:'共同收藏',kind:'shared',capacity:10,shape:'star',palette:'grape'});await perform(chars[0].id,'char',{action:'write',bottleId:b.bottleId!,texts:['这是一张准确原文纸条']});await perform(chars[0].id,'char',{action:'create',name:'这个秘密瓶不能出现',kind:'gift',capacity:99,shape:'shell',palette:'soda'});
 const host=document.createElement('div');document.body.append(host);const root=createRoot(host);await act(async()=>root.render(<OSPreviewProvider value={{characters:chars,activeCharacterId:chars[0].id,apiConfig:{},userProfile:{name:'User'},groups:[],realtimeConfig:{},closeApp:()=>{},addToast:()=>{}} as any}><StarwishApp/></OSPreviewProvider>));
 const button=(text:string)=>Array.from(host.querySelectorAll('button')).find(b=>b.textContent?.includes(text))!;
 await until(()=>!!button('共同收藏'));expect(host.textContent).not.toContain('这个秘密瓶不能出现');expect(host.querySelectorAll('.swish-shelf-item')).toHaveLength(1);
 await act(async()=>button('共同收藏').click());expect(host.querySelector('svg[aria-label*="瓶内1颗星星"]')).not.toBeNull();expect(host.textContent).not.toContain('这是一张准确原文纸条');await act(async()=>button('拆一颗星星').click());await act(async()=>button('展开纸条').click());await until(()=>host.textContent!.includes('这是一张准确原文纸条'));expect(host.querySelector('.swish-letter-text')?.textContent).toBe('这是一张准确原文纸条');await act(async()=>button('标记为已实现').click());await until(()=>!!host.querySelector('.swish-stamp'));expect((await readState(chars[0].id)).bottles[0].stars[0].fulfilledAt).toBeTruthy();
 const select=host.querySelector<HTMLSelectElement>('select[aria-label="选择角色"]')!;await act(async()=>{select.value=chars[1].id;select.dispatchEvent(new Event('change',{bubbles:true}));});await until(()=>host.querySelector('.swish-footer-note')?.textContent?.includes('伙伴B')===true);expect(host.querySelectorAll('.swish-shelf-item')).toHaveLength(0);expect(host.textContent).not.toContain('共同收藏');await act(async()=>root.unmount());host.remove();});

it('creation follows the chosen shelf, keeps preparation private and enables shared participation',async()=>{
 const char={id:'ui-wish-defaults',name:'默认测试'};await DB.saveCharacter(char as any);
 const host=document.createElement('div');document.body.append(host);const root=createRoot(host);
 await act(async()=>root.render(<OSPreviewProvider value={{characters:[char],activeCharacterId:char.id,apiConfig:{},userProfile:{name:'User'},groups:[],realtimeConfig:{},closeApp:()=>{},addToast:()=>{}} as any}><StarwishApp/></OSPreviewProvider>));
 const button=(text:string)=>Array.from(host.querySelectorAll('button')).find(b=>b.textContent?.includes(text))!;
 await until(()=>!!button('新建一只瓶子'));expect(host.querySelector('[role="switch"]')).toBeNull();expect(button('星星收藏册')).toBeUndefined();expect(button('时光珍藏')).toBeTruthy();
 await act(async()=>button('悄悄准备').click());await act(async()=>button('新建一只瓶子').click());
 expect(Array.from(host.querySelectorAll('select')).find(s=>s.value==='gift')).toBeTruthy();
 await act(async()=>button('把空瓶放上收藏架').click());await until(()=>!!button('把这份心意送给TA'));
 let state=await readState(char.id);expect(state.enabled).toBe(false);expect(state.bottles[0].kind).toBe('gift');
 const {dynamicContext}=await import('../features/starwish/model');expect(dynamicContext(state)).toBe('');
 await act(async()=>host.querySelector<HTMLButtonElement>('button[aria-label="返回"]')!.click());await act(async()=>button('我们的瓶子').click());await act(async()=>button('新建一只瓶子').click());
 expect(Array.from(host.querySelectorAll('select')).find(s=>s.value==='shared')).toBeTruthy();
 await act(async()=>button('把空瓶放上收藏架').click());await until(()=>!!button('请TA折星星'));
 expect(button('翻开收藏册')).toBeTruthy();state=await readState(char.id);expect(state.enabled).toBe(true);expect(state.bottles.map(b=>b.kind)).toEqual(['gift','shared']);expect(dynamicContext(state)).not.toContain('悄悄攒给你的星星');
 await act(async()=>root.unmount());host.remove();
});
