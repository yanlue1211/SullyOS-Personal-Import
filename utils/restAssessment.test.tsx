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
it('已设置成员可一键更新，保留开关与延迟，未匹配的人不变',async()=>{
  const host=document.createElement('div'),root=createRoot(host);
  const members=[...names,'其他'].map((name,i)=>({id:String(i),name,restProfile:personalRest('马嘉祺'),
    awayMessage:{enabled:i!==0,delayMinutes:120,followRest:false,quietHours:{enabled:false,startTime:'00:30',endTime:'08:30'}}})) as any[];
  await act(()=>root.render(<GroupAssessment members={members}/>));
  await act(()=>host.querySelector('button')!.click());
  expect(state.updateCharacter).toHaveBeenCalledTimes(7);
  for(const [id,apply] of state.updateCharacter.mock.calls){
    const c=members[Number(id)],p=apply(c),q=localQuiet(personalRest(c.name))!;
    expect(p.awayMessage).toEqual({enabled:c.awayMessage.enabled,delayMinutes:120,followRest:true,quietHours:{enabled:true,startTime:q.start,endTime:q.end}});
    expect(p.restRevision).toBeGreaterThan(0);
  }
  await act(()=>root.unmount());
});
it('旧群设置被覆盖，之后仍能单独修改，再次保存个人作息重新覆盖',()=>{
  const c:any={id:'s',name:'宋亚轩',customTimezoneEnabled:true,customTimezone:'Asia/Shanghai'};
  const updated={...c,...restPatch(c,personalRest(c.name))};
  const s={memberQuiet:{s:{off:true,start:'00:30',end:'08:30'},other:{start:'23:00',end:'08:00'}}};
  const effective=withMemberRest(s,[updated]);
  expect(effective.memberQuiet?.other).toEqual(s.memberQuiet.other);
  expect(effective.memberQuiet?.s).toEqual({start:'04:00',end:'11:30'});
  const blocked=(time:string)=>groupRest(effective,'s',Date.parse('2026-12-30T'+time+':00+08:00'),'Asia/Shanghai');
  expect(blocked('03:59')).toBe(false);
  expect(blocked('04:00')).toBe(true);
  expect(blocked('11:29')).toBe(true);
  expect(blocked('11:30')).toBe(false);
  const manual={...s,manualRestRevision:{s:updated.restRevision}};
  expect(withMemberRest(manual,[updated])).toBe(manual);
  expect(withMemberRest(manual,[{...updated,...restPatch(updated,updated.restProfile)}]).memberQuiet?.s).toEqual(effective.memberQuiet?.s);
  expect(localQuiet({...updated.restProfile,riseFrom:'04:00'})).toBeUndefined();
});

it('首次仅套用唯一同名角色并保留原作息，后续手改不被重置',()=>{
  const before={id:'a',name:'宋亚轩',restProfile:personalRest('马嘉祺'),awayMessage:{enabled:true,delayMinutes:180,followRest:false}} as any;
  const list=initialRestUpdates([before,{id:'b',name:'小宋'} as any]);
  expect(list).toHaveLength(1);
  const after={...before,...list[0].apply(before)};
  expect(after.previousRestProfile).toEqual(before.restProfile);
  expect(after.restProfile).toEqual(personalRest('宋亚轩'));
  expect(after.awayMessage).toMatchObject({enabled:true,delayMinutes:180,followRest:true});
  after.awayMessage.followRest=false;
  expect(initialRestUpdates([after])).toHaveLength(0);
  expect(list[0].apply(after)).toEqual({});
  expect(list[0].apply({...before,name:'其他'})).toEqual({});
  expect(initialRestUpdates([before,{...before,id:'b'}])).toHaveLength(0);
});

it('群作息界面可改为单独设置、重新跟随个人作息',async()=>{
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
