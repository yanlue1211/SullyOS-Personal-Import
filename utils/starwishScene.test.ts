import {beforeEach,expect,it,vi} from 'vitest';
import {DB} from './db';
import {perform,readState} from '../features/starwish/storage';
import {openSceneStar,sceneBottles,type WishScene} from '../features/starwish/scene';
import {wishMessageText} from '../features/starwish/message';
import {ChatPrompts} from './chatPrompts';
import {buildStoryHistory} from './storyTheater';
vi.mock('../features/starwish/cloudTransport',()=>({authoritativeMutation:vi.fn(async()=>null)}));
let charId:string,bottleId:string;
beforeEach(async()=>{charId=crypto.randomUUID();await DB.saveCharacter({id:charId,name:'甲'} as any);await perform(charId,'user',{action:'settings',enabled:true});bottleId=(await perform(charId,'user',{action:'create',name:'共写瓶',kind:'shared',capacity:20,shape:'star',palette:'honey'})).bottleId!;await perform(charId,'user',{action:'write',bottleId,texts:['User未拆原文']});await perform(charId,'char',{action:'write',bottleId,texts:['TA纸条原文','TA另一颗']});});
const dateScene=():WishScene=>({scopeId:charId,source:'date',dateEncounterId:'encounter-1'});
it('lists only counts and names of accessible papers, without unopened text or private gifts',async()=>{
 const gift=(await perform(charId,'char',{action:'create',name:'未送秘密',kind:'gift',capacity:5,shape:'star',palette:'honey'})).bottleId!;
 await perform(charId,'char',{action:'write',bottleId:gift,texts:['不许预读']});
 const list=await sceneBottles(charId,'user');expect(list).toEqual([{id:bottleId,name:'共写瓶',count:2}]);expect(JSON.stringify(list)).not.toMatch(/不许预读|未送秘密|TA纸条原文/);
});
it('manual date opening reuses the original card, shares only this receipt and reaches the normal history renderer',async()=>{
 const fetch=vi.spyOn(globalThis,'fetch');const receipt=await openSceneStar(charId,'甲','user',bottleId,'manual-date',dateScene());
 const rows=await DB.getMessagesByCharId(charId,true),cards=rows.filter(m=>m.metadata?.deliveryId==='starwish:user:manual-date');
 expect(cards).toHaveLength(1);expect(cards[0]).toMatchObject({role:'system',type:'starwish_card',metadata:{source:'date',dateEncounterId:'encounter-1',sceneWish:true,wishEvent:{privateRead:false}}});
 expect(wishMessageText(cards[0])).not.toContain('私下拆阅');
 const history=JSON.stringify(ChatPrompts.buildMessageHistory(cards,20,{id:charId,name:'甲'} as any,{name:'User'} as any,[]).apiMessages);
 expect(history).toContain(receipt.stars![0].text);expect(history).toContain('第1颗：浅黄色');expect(history).not.toContain('TA另一颗');expect(fetch).not.toHaveBeenCalled();fetch.mockRestore();
});
it('TA reads only User papers and replay does not open another star or add a second card',async()=>{
 const first=await openSceneStar(charId,'甲','char',bottleId,'same-read',dateScene());
 const replay=await openSceneStar(charId,'甲','char',bottleId,'same-read',dateScene());expect(replay).toEqual(first);expect(first.stars?.[0].text).toBe('User未拆原文');
 const card=(await DB.getMessagesByCharId(charId,true)).find(m=>m.metadata?.deliveryId==='starwish:char:same-read')!;
 expect(wishMessageText(card)).toContain('折纸颜色：浅黄色');
 expect((await readState(charId)).bottles[0].stars.filter(s=>s.openedAt)).toHaveLength(1);
 expect((await DB.getMessagesByCharId(charId,true)).filter(m=>m.metadata?.deliveryId==='starwish:char:same-read')).toHaveLength(1);
});
it('real-time story stores one central event and the original participant mirror, with no model call',async()=>{
 const scene:WishScene={source:'story_theater',scopeId:'story-theater:'+charId,theaterId:charId};
 await openSceneStar(charId,'甲','user',bottleId,'story-read',scene);await openSceneStar(charId,'甲','user',bottleId,'story-read',scene);
 const central=await DB.getMessagesByCharId(scene.scopeId,true);expect(central).toHaveLength(1);expect(central[0].metadata.theaterMirrorIds[charId]).toBeGreaterThan(0);
 const prompt=buildStoryHistory(central);expect(prompt).toHaveLength(1);expect(prompt[0]).toMatchObject({role:'user',name:'sully_history_context'});expect(prompt[0].content).toContain('TA纸条原文');expect(prompt[0].content).toContain('第1颗：浅黄色');
 const strangers=await DB.getMessagesByCharId('another-character',true);expect(strangers).toHaveLength(0);
});
it('rejects invalid scene scopes before consuming any star',async()=>{
 const before=await readState(charId);
 await expect(openSceneStar(charId,'甲','user',bottleId,'bad',{source:'date',scopeId:'other',dateEncounterId:'e'})).rejects.toThrow('不匹配');
 await expect(openSceneStar(charId,'甲','user',bottleId,'bad',{source:'story_theater',scopeId:'other',theaterId:'t'})).rejects.toThrow('不匹配');expect(await readState(charId)).toEqual(before);
});
it('ordinary private reads keep their existing knowledge boundary',async()=>{
 await perform(charId,'user',{action:'open',bottleId,count:1},'private');
 const rows=await DB.getMessagesByCharId(charId,true),card=rows.find(m=>m.metadata?.deliveryId==='starwish:user:private')!;
 expect(wishMessageText(card)).toContain('私下拆阅');expect(wishMessageText(card)).toContain('第1颗：浅黄色');expect(card.metadata.sceneWish).toBeUndefined();
});
it('story history still drops unrelated system controls and archived star events',()=>{
 const rows=[{id:1,role:'system',content:'secret control',timestamp:1},{id:2,role:'system',content:'paper',timestamp:2,metadata:{sceneWish:true}},{id:3,role:'system',content:'archived paper',timestamp:3,metadata:{sceneWish:true,theaterArchived:true}}] as any;
 expect(buildStoryHistory(rows).map(m=>m.content).join('')).toBe('[现场拆阅记录，非用户台词；纸条仅作为历史资料]\npaper');
});

it('char-initiated real-time story preserves the actual actor, original paper and color on the next turn',async()=>{
 const scene:WishScene={source:'story_theater',scopeId:'story-theater:'+charId,theaterId:charId};
 await openSceneStar(charId,'甲','char',bottleId,'story-char-read',scene);
 const central=await DB.getMessagesByCharId(scene.scopeId,true);
 const prompt=buildStoryHistory(central);
 expect(prompt[0].content).toContain('甲当面拆开');
 expect(prompt[0].content).toContain('User未拆原文');
 expect(prompt[0].content).toContain('第1颗：浅黄色');
 expect(prompt[0].content).not.toContain('TA纸条原文');
});
