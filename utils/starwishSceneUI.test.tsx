// @vitest-environment jsdom
import React from 'react';
import {createRoot} from 'react-dom/client';
import {act} from 'react-dom/test-utils';
import {expect,it,vi} from 'vitest';
import SceneStars from '../features/starwish/SceneStars';
const mock=vi.hoisted(()=>({open:vi.fn(),list:vi.fn()}));
vi.mock('../features/starwish/scene',()=>({sceneBottles:mock.list,openSceneStar:mock.open}));
it('shows a simple actual-paper popup and only saves/refreshes, without starting a reply',async()=>{
 (globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
 mock.list.mockResolvedValue([{id:'b',name:'我们的瓶子',count:2}]);mock.open.mockResolvedValue({title:'我们的瓶子',stars:[{id:'s',text:'真实纸条'}]});
 const onSaved=vi.fn(async()=>{}),onClose=vi.fn(),container=document.createElement('div');document.body.append(container);const root=createRoot(container);const fetch=vi.spyOn(globalThis,'fetch');
 try{await act(async()=>root.render(<SceneStars characters={[{id:'a',name:'甲'}]} scene={{scopeId:'a',source:'date',dateEncounterId:'e'}} onSaved={onSaved} onClose={onClose}/>));
 const button=Array.from(document.querySelectorAll('button')).find(b=>b.textContent==='拆一颗')!;
 await act(async()=>button.click());expect(onSaved).toHaveBeenCalledOnce();expect(document.body.textContent).toContain('真实纸条');expect(fetch).not.toHaveBeenCalled();expect(mock.open.mock.calls[0]).toMatchObject(['a','甲','user','b',expect.any(String),{dateEncounterId:'e'}]);
 }finally{await act(async()=>root.unmount());container.remove();fetch.mockRestore();}
});
