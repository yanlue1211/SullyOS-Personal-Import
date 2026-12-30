// @vitest-environment jsdom
import React,{act} from 'react';
import {createRoot} from 'react-dom/client';
import {expect,it,vi} from 'vitest';
import {initialRestUpdates,personalRest,assessmentPrompt} from './restAssessment';
import {localQuiet,restPatch,profile} from './restProfile';
import {withMemberRest} from './groupChat/restSettings';
import {groupRest} from './groupChat/quiet';
import {GroupRestSettings} from '../components/chat/GroupRestSettings';
import {GroupAssessment} from '../components/character/RestEditor';
const state=vi.hoisted(()=>({updateCharacter:vi.fn(),apiConfig:{}}));
vi.mock('../context/OSContext',()=>({useOS:()=>state}));
vi.mock('./safeApi',()=>({safeFetchJson:vi.fn(),extractContent:vi.fn()}));
(globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
const names=['马嘉祺','丁程鑫','宋亚轩','刘耀文','张真源','严浩翔','贺峻霖'];
it('仅注入对应人习惯，未匹配的角色不套用健康钟点',()=>{
  for(const name of names){
    const p=personalRest(name)!;
    expect(profile(p)).toEqual(p);
    expect(localQuiet(p)).toBeTruthy();
    const prompt=assessmentPrompt({name,systemPrompt:''});
    expect(prompt).toContain(p.note);
    for(const other of names.filter(n=>n!==name))expect(prompt).not.toContain(personalRest(other)!.note);
  }
  expect(assessmentPrompt({name:'小明',systemPrompt:''})).not.toMatch(/23:00|07:00|王者/);
  expect(personalRest('丁程鑫的朋友')).toBeUndefined();
  expect(personalRest('宋亚轩')).toMatchObject({bedTo:'04:00',riseTo:'14:00'});
});
it('七人各一张卡，编辑不覆盖旧群时段和离开后禁发',async()=>{
  const host=document.createElement('div'),root=createRoot(host);
  const members=names.map((name,i)=>({id:String(i),name,restRevision:2,restProfile:personalRest(name)})) as any[];
  await act(()=>root.render(<GroupAssessment members={members}/>));
  expect(host.querySelectorAll('details')).toHaveLength(7);
  expect(host.textContent).not.toContain('评估未设置成员');
  const c=members[1],patch=restPatch(c,personalRest('马嘉祺'));
  expect(patch.awayMessage).toBeUndefined();
  const updated={...c,...patch};
  expect(withMemberRest({},[updated]).memberQuiet?.[c.id]).toEqual(localQuiet(c.restProfile));
  const manual={manualRestRevision:{[c.id]:2}};
  expect(withMemberRest(manual,[updated])).toBe(manual);
  expect(withMemberRest({},[{...updated,...restPatch(updated,c.restProfile)}]).memberQuiet?.[c.id]).toEqual(localQuiet(c.restProfile));
  await act(()=>root.unmount());
});
it('首次只填空白且唯一的全名，不改变禁发设置',()=>{
  const c:any={id:'a',name:'宋亚轩'};
  expect(initialRestUpdates([{...c,restProfile:personalRest('马嘉祺')}])).toHaveLength(0);
  expect(initialRestUpdates([c,{...c,id:'b'}])).toHaveLength(0);
  const patch=initialRestUpdates([c])[0].apply(c);
  expect(patch.awayMessage).toBeUndefined();
  expect(patch.restProfile).toEqual(personalRest(c.name));
  expect(withMemberRest({},[{...c,...patch}])).toEqual({});
  expect(initialRestUpdates([{...c,...patch}])).toHaveLength(0);
});

it('群作息界面可改为单独设置、恢复旧版时段',async()=>{
  const c:any={id:'s',name:'宋亚轩',restRevision:123,restProfile:personalRest('宋亚轩')};
  const host=document.createElement('div'),root=createRoot(host);
  function Panel(){
    const [s,set]=React.useState({});
    return <GroupRestSettings s={s} members={[c]} patch={fields=>set({...s,...fields})}/>;
  }
  await act(()=>root.render(<Panel/>));
  const select=host.querySelector('select')!;
  expect(select.value).toBe('personal');
  for(const value of ['off','follow','custom','personal']){
    await act(()=>{select.value=value;select.dispatchEvent(new Event('change',{bubbles:true}));});
    expect(select.value).toBe(value);
  }
  expect(host.querySelector<HTMLInputElement>('[aria-label="宋亚轩休息开始"]')?.value).toBe('04:00');
  await act(()=>root.unmount());
});

it('只更新未改过的旧内置说明，保留手调与旧时段',()=>{
 const c:any={name:'丁程鑫',id:'d',restRevision:1,restProfile:{...personalRest('丁程鑫'),note:'拍摄日设过七点闹钟，关掉后又睡到十一点。没工作更爱睡懒觉，可以睡到下午两点。闹钟响或醒过一次不算正式起床。'}};
 const update=initialRestUpdates([c])[0];
 expect(update.apply(c).restProfile?.note).toContain('弟弟');
 expect(update.apply({...c,restProfile:{...c.restProfile,hours:8}})).toEqual({});
 expect(initialRestUpdates([{...c,...update.apply(c)}])).toHaveLength(0);
});
