import { describe, expect, it } from 'vitest';
import type { CharacterProfile, NovelBook } from '../types';
import { buildPrompt, getNovelFocusPeople, getNovelPerson, normalizeNovelNarration, novelNarrationPreview, buildNovelUserReference, getNovelRequestUser, novelIncludesUser } from './novelUtils';
const chars = [{id:'a',name:'执笔甲'},{id:'b',name:'旁人'}] as CharacterProfile[];
const user = {name:'User',bio:'USER_BIO'} as any;
const base = {id:'book',coverStyle:'sage',worldSetting:'',segments:[],createdAt:1,lastActiveAt:1,collaboratorIds:['a'],protagonists:[],title:'旧书',summary:'旧简介',narration:{viewpoint:{kind:'character',characterId:'a'},people:{a:'first'},userPerson:'second'}} as NovelBook;
describe('work-scoped novel narration',()=>{
 it('offers an author without cast, excludes unrelated neural characters and enforces person in final prompt',()=>{
  const people=getNovelFocusPeople(base,chars);expect(people.map(p=>p.id)).toEqual(['a']);
  expect(novelNarrationPreview(base.narration,people,[],user.name)).toBe('我推开门，看见你坐在窗边。');
  const prompt=buildPrompt(chars[0],user,base,'','HISTORY_他推开门',{write:true,comment:false,analyze:false},[],chars);
  expect(prompt).toContain('「执笔甲」的正文人称为第一人称');expect(prompt).toContain('明确人称优先于历史正文风格');
 });
 it('keeps manual identities and two aliases of the same source distinct',()=>{
  const cast=[{id:'x',name:'王子',role:'主角',description:'AU',sourceCharacterId:'a',narrativePerson:'first' as const},{id:'y',name:'另一个王子',role:'配角',description:'AU',sourceCharacterId:'a'},{id:'z',name:'手动人物',role:'配角',description:'',sourceCharacterId:''}];
  const book={...base,protagonists:cast};const people=getNovelFocusPeople(book,chars);expect(people).toHaveLength(4);
  const narration={viewpoint:{kind:'character' as const,characterId:'novel-cast:x'},userPerson:'third' as const};
  expect(getNovelPerson(narration,people[1],cast)).toBe('first');
  expect(novelNarrationPreview(narration,people,cast,'User')).toBe('我推开门，看见User坐在窗边。');
  expect(buildPrompt(chars[0],user,{...book,narration},'','',{write:true,comment:false,analyze:false},[],chars)).toContain('主视角跟随「王子」');
 });
 it('shares one exact linked identity with author and uses cast person as source of truth',()=>{
  const p={id:'x',name:'执笔甲',role:'主角',description:'',sourceCharacterId:'a',narrativePerson:'third' as const};
  const people=getNovelFocusPeople({...base,protagonists:[p]},chars);expect(people).toHaveLength(1);
  expect(getNovelPerson(base.narration,people[0],[p])).toBe('third');
 });
 it('clears invalid legacy focus without mutating history; resolves only unique source aliases',()=>{
  const narration={viewpoint:{kind:'character' as const,characterId:'b'}};
  expect(normalizeNovelNarration(narration,getNovelFocusPeople(base,chars)).viewpoint).toBeUndefined();expect(narration.viewpoint.characterId).toBe('b');
  expect(normalizeNovelNarration({viewpoint:{kind:'omniscient',bias:{kind:'character',characterId:'gone'}}},[]).viewpoint).toEqual({kind:'omniscient',bias:undefined});
 });
 it('keeps base profile for character authors and opt-in AI cast, with AU priority',()=>{
  expect(buildNovelUserReference(user)).toContain('USER_BIO');expect(buildNovelUserReference(user)).toContain('小说专属设定、世界观和已确定剧情优先');
  for(const creativeIdentity of ['ai','independent','collaborative'] as const){
   const prompt=buildPrompt(creativeIdentity==='ai'?undefined:chars[0],user,{...base,creativeIdentity},'','',{write:true,comment:true,analyze:true},[],chars);
   if(creativeIdentity==='independent') expect(prompt).toContain('幕后编辑指令');
   expect(prompt).toContain('对话、作者吐槽和分析');
   expect(novelIncludesUser({...base,creativeIdentity})).toBe(creativeIdentity!=='ai');
   expect(buildNovelUserReference(user,{...base,creativeIdentity}).includes('USER_BIO')).toBe(creativeIdentity!=='ai');
  }
 });
 it('omits actual User name and bio, discussion attribution, and stale User narration unless explicitly selected in AI mode',()=>{
  const profile={name:'REAL_USER_NAME',bio:'PRIVATE_BIO_MARKER',avatar:'PRIVATE_AVATAR'};
  const book={...base,creativeIdentity:'ai' as const,narration:{viewpoint:{kind:'user' as const},userPerson:'first' as const}};
  const options={write:true,comment:false,analyze:false};
  const discussion=[{id:'d',type:'discussion' as const,authorId:'user',content:'此前的编辑建议',timestamp:1}];
  const off=buildPrompt(undefined,profile,book,'开始','',options,discussion,chars);
  expect(off).not.toContain(profile.name);expect(off).not.toContain(profile.bio);expect(off).toContain('编辑：此前的编辑建议');
  expect(buildNovelUserReference(profile,book)).toBe('');expect(getNovelRequestUser(book,profile)).toEqual({name:'User',bio:'',avatar:''});
  expect(normalizeNovelNarration(book.narration,[],false).viewpoint).toBeUndefined();
  expect(normalizeNovelNarration({viewpoint:{kind:'omniscient',bias:{kind:'user'}}},[],false).viewpoint).toEqual({kind:'omniscient'});
  expect(novelNarrationPreview(book.narration,[],[],profile.name,false)).not.toContain(profile.name);
  const on={...book,userAsProtagonist:true};
  expect(buildPrompt(undefined,profile,on,'开始','',options,discussion,chars)).toContain('REAL_USER_NAME（User，已选剧中人）');
  expect(buildNovelUserReference(profile,on)).toContain('PRIVATE_BIO_MARKER');expect(getNovelRequestUser(on,profile)).toBe(profile);
  expect(buildNovelUserReference(profile,on)).toContain('不得套用给其他人物');
 });
});
