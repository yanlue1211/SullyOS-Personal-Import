// @vitest-environment jsdom
import React from 'react';
import {createRoot} from 'react-dom/client';
import {act} from 'react-dom/test-utils';
import {expect,it,vi} from 'vitest';
import AutoSceneStars from '../features/starwish/AutoSceneStars';
const mock=vi.hoisted(()=>({open:vi.fn(),update:vi.fn(async()=>{})}));
vi.mock('../features/starwish/scene',()=>({openSceneStar:mock.open}));
vi.mock('./db',()=>({DB:{updateMessageMetadata:mock.update}}));
it('waits for rendered lead-in, opens once, retries original operation, then shows actual paper without generation',async()=>{
 (globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
 mock.open.mockReset();mock.open.mockRejectedValueOnce(Error('temporary')).mockResolvedValue({title:'共写',stars:[{id:'s',text:'真实原文'}]});
 const container=document.createElement('div');document.body.append(container);const root=createRoot(container),onSaved=vi.fn(async()=>{}),fetch=vi.spyOn(globalThis,'fetch');
 const props={messages:[{id:1,charId:'a',role:'assistant',content:'准备拆',metadata:{source:'date',dateEncounterId:'e',sceneWishAction:{charId:'a',bottleId:'b',operationId:'stable'}}}] as any,scene:{scopeId:'a',source:'date' as const,dateEncounterId:'e'},characters:[{id:'a',name:'甲'}],onSaved};
 try{
 await act(async()=>root.render(<AutoSceneStars {...props} ready={false}/>));expect(mock.open).not.toHaveBeenCalled();
 await act(async()=>root.render(<AutoSceneStars {...props} ready/>));expect(mock.open).toHaveBeenCalledTimes(1);expect(document.body.textContent).toContain('temporary');
 await act(async()=>Array.from(document.querySelectorAll('button')).find(b=>b.textContent==='重试本次拆阅')!.click());
 expect(mock.open.mock.calls.map(c=>c[4])).toEqual(['stable','stable']);expect(document.body.textContent).toContain('真实原文');expect(onSaved).toHaveBeenCalledOnce();expect(fetch).not.toHaveBeenCalled();
 await act(async()=>root.render(<AutoSceneStars {...props} ready/>));expect(mock.open).toHaveBeenCalledTimes(2);
 }finally{await act(async()=>root.unmount());container.remove();fetch.mockRestore();}
});
it('does not execute an earlier encounter or a handled request',async()=>{
 const container=document.createElement('div');document.body.append(container);const root=createRoot(container);mock.open.mockClear();
 try{await act(async()=>root.render(<AutoSceneStars ready messages={[{id:2,charId:'a',role:'assistant',metadata:{source:'date',dateEncounterId:'old',sceneWishAction:{charId:'a',bottleId:'b',operationId:'old'}}}] as any} scene={{scopeId:'a',source:'date',dateEncounterId:'now'}} characters={[{id:'a',name:'甲'}]} onSaved={async()=>{}}/>));expect(mock.open).not.toHaveBeenCalled();}finally{await act(async()=>root.unmount());container.remove();}
});
