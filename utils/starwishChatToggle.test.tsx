// @vitest-environment jsdom
import React,{act} from 'react';
import {createRoot} from 'react-dom/client';
import {expect,it,vi} from 'vitest';
import StarwishLinkButton from '../components/chat/StarwishLinkButton';
import * as storage from '../features/starwish/storage';
import {DB} from './db';
import {wishContext} from '../features/starwish/bridge';
(globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
async function until(check:()=>boolean){for(let i=0;i<100;i++){if(check())return;await act(async()=>new Promise(r=>setTimeout(r,10)));}throw Error('switch did not settle');}
it('chat toggle shares persistent context gate, updates externally, isolates roles and preserves bottles on disable/failure',async()=>{
 const a='wish-toggle-a',b='wish-toggle-b';for(const id of [a,b])await DB.saveCharacter({id,name:id} as any);
 const bottle=await storage.perform(a,'user',{action:'create',name:'保留这瓶',kind:'shared',shape:'star',palette:'grape',capacity:10});
 await storage.perform(a,'user',{action:'write',bottleId:bottle.bottleId!,texts:['原文不删除']});
 const host=document.createElement('div');document.body.append(host);const root=createRoot(host);
 const render=async(id:string)=>{await act(async()=>root.render(<StarwishLinkButton charId={id}/>));};
 await render(a);const button=()=>host.querySelector('button')!;await until(()=>!button().disabled);expect(button().getAttribute('aria-pressed')).toBe('false');
 await act(async()=>button().click());await until(()=>button().getAttribute('aria-pressed')==='true');expect((await wishContext(a)).stable).toContain('星愿瓶');
 await act(async()=>storage.perform(a,'user',{action:'settings',enabled:false}));await until(()=>button().getAttribute('aria-pressed')==='false');expect((await wishContext(a)).stable).toBe('');expect((await storage.readState(a)).bottles[0].stars[0].text).toBe('原文不删除');
 await act(async()=>button().click());await until(()=>button().getAttribute('aria-pressed')==='true');
 await render(b);await until(()=>!button().disabled);expect(button().getAttribute('aria-pressed')).toBe('false');expect((await storage.readState(a)).enabled).toBe(true);
 const failure=vi.spyOn(storage,'perform').mockRejectedValueOnce(Error('断网未保存'));
 await act(async()=>button().click());await until(()=>!!host.querySelector('[role="alert"]'));expect(button().getAttribute('aria-pressed')).toBe('false');expect((await storage.readState(b)).enabled).toBe(false);failure.mockRestore();
 await act(async()=>root.unmount());host.remove();
});
