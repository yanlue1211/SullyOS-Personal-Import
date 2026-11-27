// @vitest-environment jsdom
import React,{act} from 'react';
import {createRoot} from 'react-dom/client';
import {beforeEach,afterEach,it,expect,vi} from 'vitest';
import {DB} from './db';
import MeituanApp from '../apps/MeituanApp';
import {normalizeShops,saveShops,saveShopProducts,normalizeProducts,saveCommerceMembers,readCommerce} from './personalCommerce';
import {safeFetchJson} from './safeApi';
vi.mock('../context/OSContext',()=>({useOS:()=>({characters:[{id:'a',name:'甲'}],userProfile:{name:'我'},apiConfig:{baseUrl:'https://model.example/v1',model:'test',apiKey:'test'},closeApp:vi.fn(),addToast:vi.fn()})}));
vi.mock('./safeApi',async original=>({...await original<typeof import('./safeApi')>(),safeFetchJson:vi.fn()}));
let host:HTMLDivElement,root:ReturnType<typeof createRoot>;
const settle=()=>new Promise(r=>setTimeout(r,50));
beforeEach(async()=>{(globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;await DB.deleteDB();host=document.createElement('div');document.body.append(host);root=createRoot(host);});
afterEach(async()=>{await act(async()=>root.unmount());host.remove();});
const click=async(predicate:(b:HTMLButtonElement)=>boolean)=>{const btn=[...host.querySelectorAll('button')].find(predicate);expect(btn).toBeDefined();await act(async()=>{btn!.click();await settle();});};
it('opens a saved food shop without calling the model, adds selected options and checks out',async()=>{
 const shop=normalizeShops([{name:'小面馆',category:'面食'}],'meituan')[0];await saveShops([shop],'meituan');
 const p=normalizeProducts([{title:'牛肉面',price:18,menuCategory:'主食',variants:[{name:'加料',options:[{label:'不加'},{label:'加蛋',addPrice:3}]}]}],'meituan');await saveShopProducts(p,shop);await saveCommerceMembers('meituan',['a']);
 await act(async()=>{root.render(React.createElement(MeituanApp));await settle();});
 expect(safeFetchJson).not.toHaveBeenCalled();
 await click(b=>b.classList.contains('mt-shop-card'));await click(b=>b.textContent==='主食');
 await click(b=>b.getAttribute('aria-label')==='牛肉面选规格');await click(b=>b.textContent?.startsWith('加蛋')||false);
 expect(host.querySelector('.mt-spec-bottom')?.textContent).toContain('21');
 await click(b=>b.textContent?.includes('加入购物车')||false);
 expect((await readCommerce()).meituanCart?.[0].selectedOptions).toEqual({加料:'加蛋'});
 await click(b=>b.textContent==='去结算');await click(b=>b.textContent==='确认下单');
 const state=await readCommerce();expect(state.orders).toHaveLength(1);expect(state.orders[0].unitPrice).toBe(21);expect(state.meituanCart).toEqual([]);
 expect(host.textContent).toContain('全部订单');
});
