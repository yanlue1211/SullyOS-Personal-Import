import { describe, it, expect, vi } from 'vitest';
import { ContextBuilder } from './context';
import { toMountedWorldbook, deferWorldbookRolls, resolveWorldbookEntries, collectDeferredWorldbookRolls, formatWorldbookSection, renderWorldbookRolls } from './worldbook';
import type { Worldbook, CharacterProfile, UserProfile } from '../types';
const book = (id:string, scenes?:string[]):Worldbook => ({id,title:id,content:`WB_${id}`,category:'测试书',constant:true,createdAt:1,updatedAt:1,scenes});
describe('personal worldbook scene integration',()=>{
 it('filters global and personal entries before keyword/probability while keeping legacy unrestricted and app-managed theater',async()=>{
  const c={id:'scene-char',name:'场景角色',systemPrompt:'人设',memories:[],mountedWorldbooks:[{...toMountedWorldbook(book('chat',['chat'])),globalMount:true},toMountedWorldbook(book('memory',['memory'])),toMountedWorldbook(book('legacy'))]} as unknown as CharacterProfile;
  const user={name:'用户',bio:''} as UserProfile;
  const text=JSON.stringify(await ContextBuilder.buildCharacterContext({char:c,user,scene:'chat.private',history:[]}));
  expect(text).toContain('WB_chat');expect(text).toContain('WB_legacy');expect(text).not.toContain('WB_memory');
  const memory=JSON.stringify(await ContextBuilder.buildCharacterContext({char:c,user,scene:'memory.summary',history:[]}));
  expect(memory).not.toContain('WB_chat');expect(memory).toContain('WB_memory');
  const theater=ContextBuilder.buildWorldbookRequest({books:c.mountedWorldbooks!,charName:c.name,userName:user.name,history:[],scene:'apps.storyTheater',render:slots=>[{role:'system',content:slots.before+slots.after}]});
  expect(JSON.stringify(theater)).toContain('WB_chat');expect(JSON.stringify(theater)).toContain('WB_memory');
 });
 it('samples existing probability at pack construction once, then filters kinds without resampling or leaking guards',()=>{
  const random=vi.spyOn(Math,'random').mockReturnValue(.1);
  try{
   const books=deferWorldbookRolls([{...toMountedWorldbook(book('self',['proactive.self'])),useProbability:true,probability:50},toMountedWorldbook(book('all'))]);
   const entries=resolveWorldbookEntries(books,[],'角色','用户');expect(random).toHaveBeenCalledTimes(1);
   const template=formatWorldbookSection(entries,'世界书');const rolls=collectDeferredWorldbookRolls(books);expect(rolls[0].probability).toBe(100);
   const noResample=vi.fn(()=>{throw Error('must not resample')});
   expect(renderWorldbookRolls(template,rolls,noResample,'scheduled')).not.toContain('WB_self');
   const self=renderWorldbookRolls(template,rolls,noResample,'self');expect(self).toContain('WB_self');expect(self).toContain('WB_all');expect(self).not.toContain('AMSG_WB');expect(noResample).not.toHaveBeenCalled();
  }finally{random.mockRestore();}
 });
});
