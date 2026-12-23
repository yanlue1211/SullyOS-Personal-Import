import {expect,it,vi} from 'vitest';
vi.mock('./chatRequestPayload',()=>({buildChatRequestPayload:vi.fn(async()=>({fullMessages:[]}))}));
import {buildChatRequestPayload} from './chatRequestPayload';
import * as safe from './safeApi';
import {askCharacter} from '../features/starwish/runtime';
import {DB} from './db';
import {perform,readState} from '../features/starwish/storage';
it('the explicit fold invitation includes the same starwish knowledge and live bottle context',async()=>{
 const id='runtime-kept';await DB.saveCharacter({id,name:'丁程鑫'} as any);await perform(id,'user',{action:'settings',enabled:true});const made=await perform(id,'user',{action:'create',name:'实物小瓶',kind:'shared',shape:'star',palette:'grape',capacity:52});
 const fetch=vi.spyOn(safe,'safeFetchJson').mockResolvedValue({choices:[{message:{content:'<星愿瓶>'+JSON.stringify({action:'write',bottleId:made.bottleId,texts:['今天的晚霞']})+'</星愿瓶>'},finish_reason:'stop'}]});
 try{await askCharacter({charId:id,bottleId:made.bottleId!,kind:'write',count:1,api:{baseUrl:'https://example.invalid/v1',apiKey:'test',model:'test'} as any,user:{name:'User'} as any,signal:new AbortController().signal});const rules=vi.mocked(buildChatRequestPayload).mock.calls[0][0].appPrompt!.rules;expect(rules).toContain('实物瓶子');expect(rules).toContain('实物小瓶');expect(rules).toContain('collect(bottleId');expect(fetch).toHaveBeenCalledTimes(1);}finally{fetch.mockRestore();}
});

it('explicit open invitation uses two calls, keeps pre-open speech before the card and feeds the actual paper into the second request',async()=>{const id='runtime-open-ordered';await DB.saveCharacter({id,name:'丁程鑫'} as any);await perform(id,'user',{action:'settings',enabled:true});const made=await perform(id,'user',{action:'create',name:'抽星星',kind:'shared',shape:'star',palette:'grape',capacity:52});await perform(id,'user',{action:'write',bottleId:made.bottleId!,texts:['纸条原文']});const fetch=vi.spyOn(safe,'safeFetchJson').mockResolvedValueOnce({choices:[{message:{content:'先拆一颗。<星愿瓶>'+JSON.stringify({action:'open',bottleId:made.bottleId,count:1})+'</星愿瓶>'},finish_reason:'stop'}]}).mockResolvedValueOnce({choices:[{message:{content:'原来是这句话！'},finish_reason:'stop'}]});try{await askCharacter({charId:id,bottleId:made.bottleId!,kind:'open',count:1,api:{baseUrl:'https://example.invalid/v1',apiKey:'test',model:'test'} as any,user:{name:'User'} as any,signal:new AbortController().signal});expect(fetch).toHaveBeenCalledTimes(2);const body=JSON.parse(String(fetch.mock.calls[1][1]?.body));expect(body.messages.some((m:any)=>m.role==='assistant'&&m.content==='先拆一颗。')).toBe(true);expect(JSON.stringify(body.messages)).toContain('纸条原文');expect(JSON.stringify(body.messages)).toContain('淡紫色');const ms=(await DB.getRawStoreData('messages')).filter(m=>m.charId===id).slice(-3);expect(ms.map(m=>m.type)).toEqual(['text','starwish_card','text']);expect(ms[0].content).toBe('先拆一颗。');expect(ms[2].content).toBe('原来是这句话！');}finally{fetch.mockRestore();}});

async function seedInvitation(id:string){await DB.saveCharacter({id,name:'C'} as any);await perform(id,'user',{action:'settings',enabled:true});const made=await perform(id,'user',{action:'create',name:'retry',kind:'shared',shape:'star',palette:'grape',capacity:10});await perform(id,'user',{action:'write',bottleId:made.bottleId!,texts:['a','b','c']});return made.bottleId!;}
const response=(content:string)=>({choices:[{message:{content},finish_reason:'stop'}]});
function invite(charId:string,bottleId:string,kind:'open'|'write'='open',count:number|'all'=1,operationId='invitation'){return askCharacter({charId,bottleId,kind,count,operationId,api:{baseUrl:'https://example.invalid/v1',apiKey:'test',model:'test'} as any,user:{name:'U'} as any,signal:new AbortController().signal});}
it('retries only the saved read continuation, even after every star was already opened, and saves reply once',async()=>{
 const id='retry-open-safe',b=await seedInvitation(id);const spy=vi.spyOn(safe,'safeFetchJson').mockResolvedValueOnce(response('<星愿瓶>'+JSON.stringify({action:'open',bottleId:b,count:'all'})+'</星愿瓶>')).mockRejectedValueOnce(Error('network')).mockResolvedValueOnce(response('已经看完纸条'));
 try{await expect(invite(id,b,'open','all')).rejects.toThrow('network');expect((await readState(id)).bottles[0].stars.filter(s=>s.openedAt)).toHaveLength(3);await invite(id,b,'open','all');expect(spy).toHaveBeenCalledTimes(3);expect(JSON.stringify(JSON.parse(String(spy.mock.calls[2][1].body)).messages)).toContain('a');expect(JSON.stringify(JSON.parse(String(spy.mock.calls[2][1].body)).messages)).toContain('淡紫色');await invite(id,b,'open','all');expect(spy).toHaveBeenCalledTimes(3);expect((await DB.getRawStoreData('messages')).filter(m=>m.charId===id&&m.metadata?.starwishReplyTurn==='invitation')).toHaveLength(1);}finally{spy.mockRestore();}
});
it('rejects incomplete, foreign, wrong-kind and wrong-count invitation actions before any mutation',async()=>{
 const id='invitation-validation',b=await seedInvitation(id);const spy=vi.spyOn(safe,'safeFetchJson');
 try{for(const raw of ['<星愿瓶>'+JSON.stringify({action:'archive',bottleId:b}),'<星愿瓶>'+JSON.stringify({action:'open',bottleId:'foreign',count:1})+'</星愿瓶>','<星愿瓶>'+JSON.stringify({action:'archive',bottleId:b})+'</星愿瓶>','<星愿瓶>'+JSON.stringify({action:'open',bottleId:b,count:'all'})+'</星愿瓶>']){spy.mockResolvedValueOnce(response(raw));await expect(invite(id,b)).rejects.toThrow();}const s=await readState(id);expect(s.bottles[0].archivedAt).toBeUndefined();expect(s.bottles[0].stars.filter(s=>s.openedAt)).toHaveLength(0);spy.mockResolvedValueOnce(response('<星愿瓶>'+JSON.stringify({action:'write',bottleId:b,texts:['x','y']})+'</星愿瓶>'));await expect(invite(id,b,'write')).rejects.toThrow('数量');expect((await readState(id)).bottles[0].stars).toHaveLength(3);}finally{spy.mockRestore();}
});
it('blocks impossible invitation quantity without charging a request',async()=>{const id='invitation-count-local',b=await seedInvitation(id);const spy=vi.spyOn(safe,'safeFetchJson');try{await expect(invite(id,b,'open',4)).rejects.toThrow('足够');expect(spy).not.toHaveBeenCalled();}finally{spy.mockRestore();}});
it('retains completed continuation in memory on local save failure so retry does not pay again',async()=>{
 const storage=await import('../features/starwish/storage');const original=storage.saveInvitationReply;const id='invitation-save-failure',b=await seedInvitation(id);
 const fetch=vi.spyOn(safe,'safeFetchJson').mockResolvedValueOnce(response('<星愿瓶>'+JSON.stringify({action:'open',bottleId:b,count:1})+'</星愿瓶>')).mockResolvedValueOnce(response('一份已完成的回复'));
 const save=vi.spyOn(storage,'saveInvitationReply').mockRejectedValueOnce(Error('disk failure')).mockImplementation(original);
 try{await expect(invite(id,b)).rejects.toThrow('disk failure');await invite(id,b);expect(fetch).toHaveBeenCalledTimes(2);expect((await readState(id)).bottles[0].stars.filter(s=>s.openedAt)).toHaveLength(1);}finally{fetch.mockRestore();save.mockRestore();}
});

it('manual note invitation sends exact opened paper and notes once, rejects mismatched actions and retries completed draft without paying again',async()=>{
 const {askStarNote}=await import('../features/starwish/runtime');const storage=await import('../features/starwish/storage');const id='runtime-note',b=await seedInvitation(id);await perform(id,'char',{action:'open',bottleId:b,count:1});const star=(await readState(id)).bottles[0].stars.find(s=>s.openedAt)!;await perform(id,'user',{action:'annotate',bottleId:b,starId:star.id,text:'先写一条批注'});
 const args={charId:id,bottleId:b,starId:star.id,operationId:'note-invite',api:{baseUrl:'https://example.invalid/v1',model:'test'} as any,user:{name:'U'} as any,signal:new AbortController().signal};
 const fetch=vi.spyOn(safe,'safeFetchJson').mockResolvedValue(response('<星愿瓶>'+JSON.stringify({action:'annotate',bottleId:b,starId:star.id,text:'贴在星旁的回复'})+'</星愿瓶>'));
 const original=storage.perform,save=vi.spyOn(storage,'perform').mockRejectedValueOnce(Error('disk full')).mockImplementation(original);
 try{await expect(askStarNote(args)).rejects.toThrow('disk full');await askStarNote(args);await askStarNote(args);expect(fetch).toHaveBeenCalledTimes(1);const sent=JSON.stringify(JSON.parse(String(fetch.mock.calls[0][1].body)).messages);expect(sent).toContain(star.text);expect(sent).toContain('colorName');expect(sent).toContain('先写一条批注');expect((await readState(id)).bottles[0].stars.find(s=>s.id===star.id)?.notes).toHaveLength(2);
 for(const raw of ['<星愿瓶>{"action":"annotate"}', '<星愿瓶>'+JSON.stringify({action:'annotate',bottleId:b,starId:'wrong',text:'bad'})+'</星愿瓶>','<星愿瓶>'+JSON.stringify({action:'rename',bottleId:b,name:'wrong'})+'</星愿瓶>']){fetch.mockResolvedValueOnce(response(raw));await expect(askStarNote({...args,operationId:crypto.randomUUID()})).rejects.toThrow();}expect((await readState(id)).bottles[0].stars.find(s=>s.id===star.id)?.notes).toHaveLength(2);
 }finally{fetch.mockRestore();save.mockRestore();}
});
it('does not request a paid note for unopened paper',async()=>{const {askStarNote}=await import('../features/starwish/runtime');const id='runtime-note-unopened',b=await seedInvitation(id),star=(await readState(id)).bottles[0].stars[0];const fetch=vi.spyOn(safe,'safeFetchJson');try{await expect(askStarNote({charId:id,bottleId:b,starId:star.id,operationId:'closed',api:{} as any,user:{} as any,signal:new AbortController().signal})).rejects.toThrow('已拆');expect(fetch).not.toHaveBeenCalled();}finally{fetch.mockRestore();}});

it('邀请拆阅后可直接批注真实纸条，重复邀请不额外调用',async()=>{
 const id='invitation-follow',bottleId=await seedInvitation(id);
 const fetch=vi.spyOn(safe,'safeFetchJson').mockResolvedValueOnce(response('<星愿瓶>'+JSON.stringify({action:'open',bottleId,count:1})+'</星愿瓶>')).mockImplementationOnce(async()=>{
  const star=(await readState(id)).bottles[0].stars.find(s=>s.openedAt)!;
  return response('写好啦。<星愿瓶>'+JSON.stringify({action:'annotate',bottleId,starId:star.id,text:'今天'})+'</星愿瓶>');
 });
 try{await invite(id,bottleId);await invite(id,bottleId);expect(fetch).toHaveBeenCalledTimes(2);expect((await readState(id)).bottles[0].stars.flatMap(s=>s.notes||[])).toHaveLength(1);}finally{fetch.mockRestore();}
});
