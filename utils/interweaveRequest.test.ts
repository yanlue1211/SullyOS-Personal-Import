import {buildCastRelationships} from '../features/interweave/context';
import {it,expect,beforeEach} from 'vitest';
import {DB} from './db';
import {ContextBuilder} from './context';
import {buildFirePack} from './activeMsgClient';
import {emptyState,newNetwork,newPerson,newPair} from '../features/interweave/model';
import {saveState,STATE_KEY,readState} from '../features/interweave/storage';
import {loadGroupRelationshipContext,loadRelationshipContext} from '../features/interweave/request';
import type {CharacterProfile} from '../types';
const char={id:'weave-char',name:'角色甲',avatar:'',systemPrompt:'基础性格',memories:[],timeAwarenessEnabled:false} as unknown as CharacterProfile;
const user={name:'User',bio:'',avatar:''};
beforeEach(async()=>{await DB.deleteAsset(STATE_KEY);await DB.saveCharacter(char);const s=emptyState(),n=newNetwork('团体');s.networks.push(n);const a=newPerson('甲'),b=newPerson('乙');a.id='a';b.id='b';a.charIds=[char.id,'parallel'];b.charIds=['other'];s.people.push(a,b);n.personIds=['a','b'];n.background='GROUP_FACT';const pair=newPair('a','b');pair.fields={aToB:'ATTITUDE_AB',bToA:'ATTITUDE_BA',habits:'HABITS',cpNames:'CP_NAMES'};n.pairs.push(pair);await saveState(s);});
it('actual single-character entrances receive relationship settings before memory, novel defaults empty',async()=>{for(const scene of ['chat.private','offline.date','offline.call','offline.companion','apps.checkPhone','apps.schedule','apps.journal','apps.starwish','proactive.away'] as const){const r=await ContextBuilder.buildCharacterContext({char,user,scene,history:[]});expect(r.coreContext).toContain('ATTITUDE_AB');expect(r.coreContext).toContain('ATTITUDE_BA');expect(r.coreContext.indexOf('GROUP_FACT')).toBeLessThan(r.coreContext.indexOf('### 记忆系统'));}const novel=await ContextBuilder.buildCharacterContext({char,user,scene:'apps.novel',history:[]});expect(novel.coreContext).not.toContain('GROUP_FACT');});
it('actual proactive pack carries the same stable relation text; removed networks absent next pack',async()=>{const relation=await loadRelationshipContext(char.id);const pack=await buildFirePack(char,user,[],{weatherEnabled:false,newsEnabled:false} as any,{all:[],categories:[]});expect(JSON.stringify(pack)).toContain('ATTITUDE_AB');expect(relation).toContain('GROUP_FACT');const s=await readState();s.networks=[];await saveState(s);const next=await buildFirePack(char,user,[],{weatherEnabled:false,newsEnabled:false} as any,{all:[],categories:[]});expect(JSON.stringify(next)).not.toContain('GROUP_FACT');});
it('requests without explicit performers retain the audience intersection',async()=>{const s=await readState();s.networks[0].pairs[0].fields.notes='ONLY_MINE';s.networks[0].pairs[0].fieldAccess.notes={scope:'selected',charIds:[char.id]};await saveState(s);const rel=await loadGroupRelationshipContext([char.id,'other']);expect(rel).not.toContain('ONLY_MINE');const request=ContextBuilder.buildGroupWorldbookRequest({members:[char],user,scene:'group.groupChat',history:[],relationshipContext:rel,render:slots=>[{role:'system',content:slots.after}]});expect(JSON.stringify(request)).toContain('CP_NAMES');});
it('shared-only public scene keeps basic knowledge without private attitudes or unrelated network suppression',async()=>{const s=await readState(),p=newPerson('局外人'),n=newNetwork('无关关系网');p.charIds=['outsider'];s.people.push(p);n.personIds=[p.id];s.networks.push(n);await saveState(s);const rel=await loadRelationshipContext(char.id,{sharedOnly:true});expect(rel).toContain('GROUP_FACT');expect(rel).toContain('HABITS');expect(rel).not.toContain('ATTITUDE_AB');});
it('character deletion unbinds transactionally, preserves identity and rejects stale relation draft',async()=>{const s=await readState();await DB.deleteCharacter(char.id);const fresh=await readState();expect(fresh.people.find(p=>p.id==='a')?.charIds).toEqual(['parallel']);expect(fresh.networks[0].pairs).toHaveLength(1);await expect(saveState(s)).rejects.toThrow();});
it('memory/format-only tasks do not gain relationship settings',async()=>{const r=await ContextBuilder.buildCharacterContext({char,user,scene:'memory.summary',history:[]});expect(r.coreContext).not.toContain('GROUP_FACT');});
it('multi-actor layouts keep speaker-specific public attitudes and emit shared CP material once',async()=>{const s=await readState(),third=newPerson('丙');third.charIds=['third'];s.people.push(third);s.networks[0].personIds.push(third.id);await saveState(s);const t=await loadGroupRelationshipContext([char.id,'other','third']);expect(t).toContain('ATTITUDE_AB');expect(t).toContain('ATTITUDE_BA');expect(t.match(/CP_NAMES/g)).toHaveLength(1);expect(t).not.toContain('parallel');});
it('deleting an invited Char also removes selected permissions while preserving unrelated viewers',async()=>{const s=await readState();s.networks[0].access={scope:'selected',charIds:['invited','keep']};s.networks[0].pairs[0].fieldAccess.notes={scope:'selected',charIds:['invited','keep']};await saveState(s);await DB.saveCharacter({...char,id:'invited'});await DB.deleteCharacter('invited');const next=await readState();expect(next.networks[0].access.charIds).toEqual(['keep']);expect(next.networks[0].pairs[0].fieldAccess.notes?.charIds).toEqual(['keep']);});

it('explicitly selected multi-actor networks retain shared background and CP without duplicate summaries',async()=>{const s=await readState();s.networks[0].access={scope:'selected',charIds:[char.id,'other']};s.networks[0].pairs[0].fields.summary='独特的关系概要';await saveState(s);const result=await loadGroupRelationshipContext([char.id,'other']);expect(result).toContain('GROUP_FACT');expect(result).toContain('CP_NAMES');expect(result.match(/独特的关系概要/g)).toHaveLength(1);});

function sevenActors() {
 const state=emptyState(), network=newNetwork('七人关系网');
 state.networks.push(network);
 const cast=['严浩翔','贺峻霖','甲','乙','丙','丁','戊'].map((name,i)=>{
  const person=newPerson(name);
  person.id='person-'+i;
  const id='char-private-'+i;
  person.charIds=[id];
  state.people.push(person);
  network.personIds.push(person.id);
  return {id,name};
 });
 const pair=newPair(network.personIds[0],network.personIds[1]);
 pair.fields={
  relation:'共同成长的家人', habits:'私下也有生疏', aCallsB:'贺儿', bCallsA:'严浩翔（几乎不会有别的任何称呼）',
  bToA:'几乎不会主动去互动', notes:'只给用户看', experiences:'个人视角\n### 标题保留', privateInteraction:'三人经历',
 };
 for(const key of ['aCallsB','bCallsA','bToA'] as const)pair.fieldAccess[key]={scope:'participants'};
 pair.fieldAccess.notes={scope:'user'};
 pair.fieldAccess.experiences={scope:'selected',charIds:[cast[1].id]};
 pair.fieldAccess.privateInteraction={scope:'selected',charIds:cast.slice(1,4).map(c=>c.id)};
 network.pairs.push(pair);
 return {state,network,pair,cast};
}

it('群像按单人权限分区，双向称呼、单人及指定三人资料各一份，公共总结不扩权',async()=>{
 const {state,cast}=sevenActors();
 const current=await readState();
 await saveState({...state,revision:current.revision});
 const ids=cast.map(c=>c.id);
 const text=await loadGroupRelationshipContext(ids,{performers:cast});
 const sections=text.split('【本轮知情角色：');
 const pair=sections.find(s=>s.startsWith('严浩翔、贺峻霖】'));
 expect(pair).toContain('A 对 B 的称呼：贺儿');
 expect(pair).toContain('B 对 A 的称呼：严浩翔（几乎不会有别的任何称呼）');
 expect(pair).toContain('几乎不会主动去互动');
 expect(sections.find(s=>s.startsWith('贺峻霖】'))).toContain('个人视角\n### 标题保留');
 expect(sections.find(s=>s.startsWith('贺峻霖、甲、乙】'))).toContain('三人经历');
 for(const word of ['共同成长的家人','私下也有生疏','几乎不会主动去互动','贺儿','个人视角','三人经历'])
  expect(text.split(word)).toHaveLength(2);
 expect(text).not.toMatch(/只给用户看|char-private-/);
 const publicText=await loadGroupRelationshipContext(ids,{sharedOnly:true,performers:cast});
 expect(publicText).toContain('私下也有生疏');
 expect(publicText).not.toMatch(/贺儿|几乎不会主动去互动|个人视角|三人经历|只给用户看/);
 expect(await loadGroupRelationshipContext(ids,{performers:cast,networkIds:[]})).toBe('');
});

it('局外人不阻断已有知情者；关系权限、实体覆盖、同名绑定和空值尊重个人读取',()=>{
 const {state,network,pair,cast}=sevenActors();
 const other={id:'other-instance',name:cast[1].name};
 state.people[1].charIds.push(other.id);
 network.entities.push({id:'custom',override:true,a:{personId:pair.b,charId:other.id},b:{personId:pair.a},
  fields:{aCallsB:'独立称呼',bCallsA:''},fieldAccess:{},access:{scope:'participants'}});
 const group=[...cast,other,{id:'outside',name:'网外'}];
 const result=buildCastRelationships(state,group);
 expect(result).toContain('本轮第8位）】');
 expect(result).toContain('B 对 A 的称呼：独立称呼');
 expect(result).not.toContain('网外');
 expect(buildCastRelationships(state,[other])).not.toMatch(/贺儿|个人视角|几乎不会有别的任何称呼/);
 expect(buildCastRelationships(state,cast.slice(2))).not.toMatch(/独立称呼|贺儿|个人视角/);
 pair.access={scope:'user'};
 expect(buildCastRelationships(state,group)).toBe('');
 network.enabled=false;
 expect(buildCastRelationships(state,group)).toBe('');
});
