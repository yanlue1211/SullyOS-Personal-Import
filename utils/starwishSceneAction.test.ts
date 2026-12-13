import {expect,it,vi} from 'vitest';
import {DB} from './db';
import {perform} from '../features/starwish/storage';
import {datePendingSceneWishPrompt,pendingSceneWishPrompt,sceneWishPrompt,takeSceneWishAction} from '../features/starwish/sceneAction';
import {openSceneStar,type WishScene} from '../features/starwish/scene';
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

it('keeps actual completed scene receipts pending until a saved reply, including final paper, retry, and reroll',async()=>{
 const id=crypto.randomUUID(),characters=[{id,name:'甲'}],scene:WishScene={scopeId:id,source:'date',dateEncounterId:'current'};
 await DB.saveCharacter({id,name:'甲'} as any);
 await perform(id,'user',{action:'settings',enabled:true});
 const b=(await perform(id,'user',{action:'create',name:'共写',kind:'shared',capacity:5,shape:'star',palette:'honey'})).bottleId!;
 await perform(id,'user',{action:'write',bottleId:b,texts:['User第一颗','User最后一颗'],colors:['#f8bdd2']});
 await perform(id,'char',{action:'write',bottleId:b,texts:['角色的纸条'],colors:['#cbb3ee']});
 const save=(role:'user'|'assistant',content:string,encounter='current')=>DB.saveMessage({charId:id,role,type:'text',content,metadata:{source:'date',dateEncounterId:encounter}});
 await save('assistant','准备拆');
 await openSceneStar(id,'甲','char',b,'first',scene);
 await openSceneStar(id,'甲','user',b,'manual',scene);
 await save('user','刚才的纸条');
 let prompt=await datePendingSceneWishPrompt(scene,characters);
 expect(prompt).toContain('已经当面拆开');expect(prompt).toContain('浅粉色');expect(prompt).toContain('淡紫色');expect(prompt).toContain('角色的纸条');
 expect(prompt.match(/真实纸条：/g)).toHaveLength(2);
 expect(await datePendingSceneWishPrompt(scene,characters)).toBe(prompt);
 await save('assistant','别的场次的回复','other');expect(await datePendingSceneWishPrompt(scene,characters)).toBe(prompt);
 const reply=await save('assistant','读完后的自然交流');
 expect(await datePendingSceneWishPrompt(scene,characters)).toBe('');
 expect(await datePendingSceneWishPrompt(scene,characters,reply)).toBe(prompt);
 await openSceneStar(id,'甲','char',b,'last',scene);
 expect(await sceneWishPrompt(characters)).toBe('');
 const last=await datePendingSceneWishPrompt(scene,characters);
 expect(last).toContain('浅粉色');expect(last).not.toContain('角色的纸条');expect(last.match(/真实纸条：/g)).toHaveLength(1);
});
it('real-time scene reads central verified receipts only, independent of the archived-history view',async()=>{
 const id=crypto.randomUUID(),characters=[{id,name:'乙'}],scene:WishScene={scopeId:'story-theater:'+id,source:'story_theater',theaterId:id};
 await DB.saveCharacter({id,name:'乙'} as any);
 await perform(id,'user',{action:'settings',enabled:true});
 const b=(await perform(id,'user',{action:'create',name:'共写',kind:'shared',capacity:5,shape:'star',palette:'grape'})).bottleId!;
 await perform(id,'user',{action:'write',bottleId:b,texts:['真实原文','仍未拆的另一颗'],colors:['#cbb3ee']});
 const receipt=await openSceneStar(id,'乙','char',b,'read',scene);
 const rows=await DB.getMessagesByCharId(scene.scopeId,true),card=rows[0];
 const prompt=pendingSceneWishPrompt(rows,scene,characters);
 expect(prompt).toContain(receipt.stars![0].text);expect(prompt).toContain('淡紫色');expect(prompt).toContain('乙已经当面拆开');
 expect(prompt).not.toContain(receipt.stars![0].text==='真实原文'?'仍未拆的另一颗':'真实原文');
 expect(pendingSceneWishPrompt(rows,scene,[{id:'other',name:'陌生角色'}])).toBe('');
 expect(pendingSceneWishPrompt([{...card,metadata:{...card.metadata,wishEvent:{...card.metadata.wishEvent,privateRead:true}}}],scene,characters)).toBe('');
 expect(pendingSceneWishPrompt([{...card,id:card.id+1,role:'assistant',content:'已回应'},card],scene,characters)).toBe('');
 expect(pendingSceneWishPrompt([{...card,metadata:{...card.metadata,theaterId:'other'}}],scene,characters)).toBe('');
});
