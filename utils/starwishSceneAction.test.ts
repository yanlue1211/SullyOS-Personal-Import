import {expect,it,vi} from 'vitest';
import {DB} from './db';
import {perform} from '../features/starwish/storage';
import {sceneWishPrompt,takeSceneWishAction} from '../features/starwish/sceneAction';
vi.mock('../features/starwish/cloudTransport',()=>({authoritativeMutation:vi.fn(async()=>null)}));
const actors=[{id:'a',name:'甲'},{id:'b',name:'乙'}];
const tool=(body:any)=>'他拿起瓶子，准备拆开。<星愿瓶>'+JSON.stringify(body)+'</星愿瓶>';
it('accepts one current actor opening one paper and strips the command',()=>{
 const parsed=takeSceneWishAction(tool({action:'open',charId:'a',bottleId:'bottle',count:1}),actors);
 expect(parsed.text).toBe('他拿起瓶子，准备拆开。');expect(parsed.action).toMatchObject({charId:'a',bottleId:'bottle',operationId:expect.any(String)});
 expect(takeSceneWishAction(tool({action:'open',bottleId:'bottle'}),[actors[0]]).action?.charId).toBe('a');
});
it.each([
 {action:'open',bottleId:'x'}, {action:'open',charId:'stranger',bottleId:'x'},
 {action:'open',charId:'a',bottleId:'x',count:2}, {action:'write',charId:'a',bottleId:'x'},
 {action:'open',charId:'a',bottleId:'x',starIds:['secret']},
])('rejects ambiguous actor, foreign actor, multi-open and unrelated actions: %j',body=>{expect(takeSceneWishAction(tool(body),actors).action).toBeUndefined();});
it('never executes truncated, multiple, fictional-scene or premature read reactions',()=>{
 const valid=tool({action:'open',charId:'a',bottleId:'x'});
 for(const raw of [valid+'他读完后笑了。',valid+valid,valid.replace('</星愿瓶>',''),'<星愿瓶>{}</星愿瓶>'])expect(takeSceneWishAction(raw,actors).action).toBeUndefined();
 expect(takeSceneWishAction(valid,actors,false).action).toBeUndefined();
 expect(takeSceneWishAction('普通剧情',actors)).toEqual({text:'普通剧情'});
});
it('catalog respects enable and private-gift boundaries and never reads unopened paper into prompts',async()=>{
 const id=crypto.randomUUID(),characters=[{id,name:'甲'}];await DB.saveCharacter({id,name:'甲'} as any);
 expect(await sceneWishPrompt(characters)).toBe('');await perform(id,'user',{action:'settings',enabled:true});
 const bottleId=(await perform(id,'user',{action:'create',name:'共写',kind:'shared',capacity:10,shape:'star',palette:'honey'})).bottleId!;
 await perform(id,'user',{action:'write',bottleId,texts:['正文不可预读']});
 const hidden=(await perform(id,'user',{action:'create',name:'未送秘密',kind:'gift',capacity:5,shape:'star',palette:'honey'})).bottleId!;
 await perform(id,'user',{action:'write',bottleId:hidden,texts:['隐藏正文']});
 const prompt=await sceneWishPrompt(characters);expect(prompt).toContain(bottleId);expect(prompt).not.toMatch(/正文不可预读|隐藏正文|未送秘密/);
});
