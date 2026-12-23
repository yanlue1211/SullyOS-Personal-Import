import {readWishCipher,writeWishCipher} from '../worker/amsg/src/starwishChunkStorage';
import {ActiveMsgClient} from './activeMsgClient';
import {withWishStorage,handleWishAuthority} from '../worker/amsg/src/starwishAuthority';
import {applyAuthoritativeWish} from '../features/starwish/authority';
import {packStars,outlinePolygon,inside} from '../features/starwish/packing';
import {outlines} from '../features/starwish/BottleArt';
import {beforeEach,describe,expect,it,vi} from 'vitest';
import {prepareOpenLeadIn,applyAction,emptyState,dynamicContext,estimateWishTokens,canWrite,stats,status,visible,PALETTES,type Action,type WishState} from '../features/starwish/model';
import {cloudProjection,cloudWishGuide,runCloudWish,WISH_SNAPSHOT,WISH_JOURNAL} from '../features/starwish/cloud';
import {DB,openDB} from './db';
import {perform,readState,stateKey,commitAuthorityState} from '../features/starwish/storage';
import {wishMessageText} from '../features/starwish/message';
import {paperColorName,wishResultForModel} from '../features/starwish/paperColor';
import {normalizeMessageContent} from './messageFormat';
import {ChatPrompts} from './chatPrompts';
import {consumeWishActions,wishContext,resolveWishTurn} from '../features/starwish/bridge';
import {isActivityTextAsset,exportActivityTextAsset} from './activityBackup';
import {classifyLLMOutput} from '../worker/amsg/src/classifier';
import {sanitizeForNotification} from './sanitize';
let serial=0;const step=(s:WishState,actor:'user'|'char',action:Action,id='op'+ ++serial)=>applyAction(s,s.charId,actor,action,id,1000+serial);
function create(kind:'shared'|'gift'='shared',owner:'user'|'char'='user',capacity=10){const start={...emptyState('a'),enabled:true};const r=step(start,owner,{action:'create',kind,name:'我们的星星',capacity,shape:'star',palette:'grape'});return {s:r.state,id:r.result.bottleId!};}
describe('starwish deterministic permissions and lifecycle',()=>{
 it('counts lifetime capacity independently of unread stars; full is not archived',()=>{let {s,id}=create('shared','user',3);s=step(s,'user',{action:'write',bottleId:id,texts:['一','二','三']}).state;s=step(s,'char',{action:'open',bottleId:id,count:2}).state;expect(stats(s.bottles[0],'char')).toMatchObject({total:3,remaining:0,unopened:1,opened:2});expect(status(s.bottles[0])).toBe('已写满');expect(canWrite(s.bottles[0],'user')).toBe(false);expect(()=>step(s,'user',{action:'write',bottleId:id,texts:['四']})).toThrow();});
 it('does not allow opening own stars, inaccessible gifts, foreign actors or foreign bottles',()=>{let {s,id}=create('gift');s=step(s,'user',{action:'write',bottleId:id,texts:['只有送出才可读']}).state;expect(visible(s.bottles[0],'char')).toBe(false);expect(()=>step(s,'char',{action:'open',bottleId:id,count:'all'})).toThrow();expect(()=>step(s,'user',{action:'open',bottleId:id,count:1})).toThrow();expect(()=>applyAction(s,'b','user',{action:'gift',bottleId:id},'x',1)).toThrow();});
 it('gift can be sent early, then only recipient opens and no further writes',()=>{let {s,id}=create('gift','char');s=step(s,'char',{action:'write',bottleId:id,texts:['一颗心意']}).state;s=step(s,'char',{action:'gift',bottleId:id}).state;expect(canWrite(s.bottles[0],'char')).toBe(false);expect(()=>step(s,'char',{action:'open',bottleId:id,count:1})).toThrow();s=step(s,'user',{action:'open',bottleId:id,count:'all'}).state;expect(status(s.bottles[0])).toBe('已拆完');expect(dynamicContext(s,'char')).not.toContain(id);});
 it('archiving preserves unread text and manual historical opening does not reactivate it',()=>{let {s,id}=create();s=step(s,'char',{action:'write',bottleId:id,texts:['以后才拆']}).state;s=step(s,'user',{action:'archive',bottleId:id}).state;expect(s.bottles[0].stars[0].openedAt).toBeUndefined();expect(dynamicContext(s)).toBe('');s=step(s,'user',{action:'open',bottleId:id,count:1}).state;expect(s.bottles[0].stars[0].text).toBe('以后才拆');expect(dynamicContext(s)).toBe('');});
 it('theme changes preserve original colors, text and dates',()=>{let {s,id}=create();s=step(s,'user',{action:'write',bottleId:id,texts:['一点日常'],colors:['#123456']}).state;const star=structuredClone(s.bottles[0].stars[0]);s=step(s,'user',{action:'beautify',bottleId:id,palette:'soda',shape:'shell',colors:['#abcdef']}).state;expect(s.bottles[0].stars[0]).toEqual(star);});
 it('batch opening validates every id before applying, and retries return one stable result',()=>{let {s,id}=create();s=step(s,'user',{action:'write',bottleId:id,texts:['一','二']}).state;expect(()=>step(s,'char',{action:'open',bottleId:id,starIds:[s.bottles[0].stars[0].id,'missing']})).toThrow();expect(s.bottles[0].stars.every(s=>!s.openedAt)).toBe(true);const first=step(s,'char',{action:'open',bottleId:id,count:2},'same');const second=step(first.state,'char',{action:'open',bottleId:id,count:2},'same');expect(second.duplicate).toBe(true);expect(second.state).toEqual(first.state);expect(second.result.stars?.map(s=>s.text).sort()).toEqual(['一','二']);});
 it('private preparation is continuous and bounded, without user-secret leakage',()=>{let {s,id}=create('gift','char',99);for(let i=0;i<20;i++)s=step(s,'char',{action:'write',bottleId:id,texts:['星星'+i+'，想一起去散步。'],summary:'想一起散步、去海边捡贝壳。'}).state;expect(dynamicContext(s)).toContain('星星19');expect(dynamicContext(s).length).toBeLessThan(2400);expect(dynamicContext(s)).not.toContain('星星0');const other=step(s,'user',{action:'create',kind:'gift',name:'不许TA知道',capacity:10,shape:'heart',palette:'honey'});expect(dynamicContext(other.state)).not.toContain('不许TA知道');expect(cloudProjection(other.state).bottles.some(b=>b.name==='不许TA知道')).toBe(false);});
 it('dynamic context never contains unopened user text or user-read identities',()=>{let {s,id}=create();s=step(s,'user',{action:'write',bottleId:id,texts:['不能提前偷看']}).state;expect(dynamicContext(s)).not.toContain('不能提前偷看');s=step(s,'char',{action:'write',bottleId:id,texts:['自己写的']}).state;s=step(s,'user',{action:'open',bottleId:id,count:1}).state;expect(dynamicContext(s)).not.toContain(s.bottles[0].stars[1].id);});
});
describe('starwish persistent transactions, privacy projections and backups',()=>{
 beforeEach(async()=>{serial++;await DB.saveCharacter({id:'a',name:'A'} as any);await DB.saveCharacter({id:'b',name:'B'} as any);await DB.saveAsset(stateKey('a'),JSON.stringify({...emptyState('a'),enabled:true}));});
 it('atomically writes one card and one batch across concurrent retry, isolating roles',async()=>{const b=await perform('a','user',{action:'create',name:'共同',kind:'shared',capacity:10,shape:'moon',palette:'soda'});await Promise.all([1,2,3].map(()=>perform('a','user',{action:'write',bottleId:b.bottleId!,texts:['原文']},'exactly-once')));expect((await readState('a')).bottles[0].stars).toHaveLength(1);expect((await DB.getRawStoreData('messages')).filter((m:any)=>m.metadata?.deliveryId==='starwish:user:exactly-once')).toHaveLength(1);expect((await readState('b')).bottles).toHaveLength(0);});
 it('secret preparation emits no public card or reply and off means zero injected prompt',async()=>{const b=await perform('a','char',{action:'create',name:'秘密惊喜',kind:'gift',capacity:99,shape:'shell',palette:'soda'},'hidden-create');const raw='<星愿瓶>'+JSON.stringify({action:'write',bottleId:b.bottleId,texts:['一张纸条']})+'</星愿瓶>';const parsed=await consumeWishActions('不能显示这段秘密'+raw,'a','hidden-write');expect(parsed.privateAction).toBe(true);expect(parsed.text).toBe('');expect((await DB.getRawStoreData('messages')).some((m:any)=>m.content.includes('秘密惊喜'))).toBe(false);await perform('a','user',{action:'settings',enabled:false});expect(await wishContext('a')).toEqual({stable:'',dynamic:''});await consumeWishActions(raw,'a','not-applied');expect((await readState('a')).bottles[0].stars).toHaveLength(1);});
 it('user private reads preserve full original with the same knowledge boundary for chat and memory',async()=>{const b=await perform('a','user',{action:'create',name:'读纸条',kind:'shared',capacity:10,shape:'star',palette:'grape'});await perform('a','char',{action:'write',bottleId:b.bottleId!,texts:['准确原文']});await perform('a','user',{action:'open',bottleId:b.bottleId!,count:1});const m=(await DB.getRawStoreData('messages')).filter((m:any)=>m.type==='starwish_card').at(-1)!;expect(wishMessageText(m)).toContain('准确原文');expect(wishMessageText(m)).toContain('记忆提取不可');});
 it('text backup retains complete state byte for byte; media-only paths can exclude it',async()=>{const raw=JSON.stringify(await readState('a'));expect(isActivityTextAsset(stateKey('a'))).toBe(true);expect(exportActivityTextAsset({id:stateKey('a'),data:raw})?.data).toBe(raw);const db=await openDB();expect(db.objectStoreNames.contains('assets')).toBe(true);});
});
describe('worker real action journal contract',()=>{
 it('recognizes non-native action tags and strips private body from notifications',()=>{const raw='<星愿瓶>{"action":"list"}</星愿瓶>';const classified=classifyLLMOutput(raw);expect(classified.kind).toBe('tool-request');expect(sanitizeForNotification(raw)).toBe('');});
 it('executes against the same authority and silently re-emits an idempotent receipt',async()=>{const source=create('gift','char',30);let current=source.s;const authority={read:async()=>current,apply:async(actor:any,action:any,id:string,at:number)=>{const r=await applyAuthoritativeWish({read:async()=>current,write:async(s)=>{current=s;}},'a',actor,action,id,at);return r;}};const pushes:any[]=[];const io={scratch:{wishAuthority:authority},readState:async()=>[],writeState:async()=>{},emitResult:async(p:any)=>{pushes.push(p);}};const action:Action={action:'write',bottleId:source.id,texts:['第一天写下的秘密']};await runCloudWish(io,'a',action,'background-1',2000);await runCloudWish(io,'a',action,'background-1',2000);expect(current.bottles[0].stars).toHaveLength(1);expect(await cloudWishGuide(io,'a')).toContain('第一天写下的秘密');expect(pushes.every(p=>p.notification.show===false)).toBe(true);});
});

it('keeps the full silhouette of every piled star inside all seven bottles',()=>{for(const path of Object.values(outlines)){const poly=outlinePolygon(path);for(const count of [1,23,52,85]){const positions=packStars(path,count);expect(positions.length).toBeGreaterThan(0);for(const p of positions){for(let n=0;n<12;n++){const a=n*Math.PI/6;expect(inside(poly,p.x+p.size/2+Math.cos(a)*p.size*.55,p.y+p.size/2+Math.sin(a)*p.size*.55)).toBe(true);}}}}});
it('restores complete bottle originals and colors using the actual full backup/import path',async()=>{const current=await readState('a');const exported=await DB.exportFullData();expect(exported.assets?.find(a=>a.id===stateKey('a'))?.data).toBe(JSON.stringify(current));await DB.saveAsset(stateKey('a'),JSON.stringify(emptyState('a')));await DB.importFullData(exported as any);expect(await readState('a')).toEqual(current);});

it('feeds actual opened text into only one continuation and never executes a nested action',async()=>{await DB.saveCharacter({id:'continuation',name:'C'} as any);await perform('continuation','user',{action:'settings',enabled:true});const b=await perform('continuation','user',{action:'create',name:'回顾',kind:'shared',capacity:10,shape:'star',palette:'grape'});await perform('continuation','user',{action:'write',bottleId:b.bottleId!,texts:['必须读取的真实原文']});let calls=0;const raw='<星愿瓶>'+JSON.stringify({action:'open',bottleId:b.bottleId,count:1})+'</星愿瓶>';const result=await resolveWishTurn(raw,'continuation','read-first',async data=>{calls++;expect(data).toContain('必须读取的真实原文');expect(JSON.parse(data).stars[0]).toMatchObject({color:'#cbb3ee',colorName:'淡紫色'});return '我看到了。<星愿瓶>{"action":"create"}</星愿瓶>';});expect(result.text).toBe('我看到了。');expect(calls).toBe(1);expect((await readState('continuation')).bottles).toHaveLength(1);});

function authorityFixture(){const data=new Map<string,any>();let queue=Promise.resolve();const ctx={storage:{get:async(k:string)=>data.get(k),put:async(k:string,v:string)=>{data.set(k,v);}},blockConcurrencyWhile:(work:()=>Promise<any>)=>{const task=queue.then(work);queue=task.catch(()=>{});return task;}};return {ctx,data,env:{AMSG_MASTER_KEY:'a'.repeat(64),AMSG_SERVER_TOKEN:'test-shared'}};}
it('actual encrypted Durable Object serializes competing last-slot writes and duplicate retries',async()=>{const {ctx,data,env}=authorityFixture();const source=create('shared','user',1);await withWishStorage(ctx,env,{userId:'u',charId:'a',actor:'user',id:'enable',at:1,seed:source.s,action:{action:'settings',enabled:true}});const action:Action={action:'write',bottleId:source.id,texts:['最后一格']};const results=await Promise.allSettled([withWishStorage(ctx,env,{userId:'u',charId:'a',actor:'char',id:'background',at:2,action}),withWishStorage(ctx,env,{userId:'u',charId:'a',actor:'user',id:'foreground',at:3,action})]);expect(results.filter(r=>r.status==='fulfilled')).toHaveLength(1);const before=await withWishStorage(ctx,env,{userId:'u',charId:'a'});expect(before.state.bottles[0].stars).toHaveLength(1);expect(JSON.stringify([...data.values()])).not.toContain('最后一格');const retry=await withWishStorage(ctx,env,{userId:'u',charId:'a',actor:'char',id:'background',at:5,action});expect(retry.state).toEqual(before.state);});
it('does not replace a live authority with a stale offline snapshot or discard unsynced originals',async()=>{const {ctx,env}=authorityFixture();const source=create('shared','user',3);await withWishStorage(ctx,env,{userId:'u',charId:'a',actor:'char',id:'first',at:1,seed:source.s,action:{action:'write',bottleId:source.id,texts:['后台原文']}});const offline=step(source.s,'user',{action:'write',bottleId:source.id,texts:['离线原文']}).state;await expect(withWishStorage(ctx,env,{userId:'u',charId:'a',actor:'user',id:'stale',at:3,seed:offline,action:{action:'write',bottleId:source.id,texts:['另一次']}})).rejects.toThrow('未合并');expect((await withWishStorage(ctx,env,{userId:'u',charId:'a'})).state.bottles[0].stars.map(s=>s.text)).toEqual(['后台原文']);expect(offline.bottles[0].stars[0].text).toBe('离线原文');});
it('authority HTTP route rejects missing shared key before storage and cannot expose a different identity',async()=>{const {env}=authorityFixture();const json=(status:number,body:unknown)=>new Response(JSON.stringify(body),{status});const response=await handleWishAuthority(new Request('https://qa.invalid/starwish-authority',{method:'POST',body:JSON.stringify({charId:'a'})}),env,json);expect(response.status).toBe(401);});

it('installs newer central receipts atomically, refuses stale response overwrite and never duplicates cards',async()=>{const charId='authority-sync';await DB.saveCharacter({id:charId,name:'同步'} as any);let s={...emptyState(charId),enabled:true};const created=step(s,'user',{action:'create',name:'同步瓶',kind:'shared',capacity:10,shape:'star',palette:'grape'});s=created.state;await commitAuthorityState(s);const old=structuredClone(s);s=step(s,'char',{action:'write',bottleId:created.result.bottleId!,texts:['原文保留']}).state;await commitAuthorityState(s);await commitAuthorityState(s);await commitAuthorityState(old);expect((await readState(charId)).bottles[0].stars).toHaveLength(1);expect((await DB.getRawStoreData('messages')).filter(m=>m.charId===charId)).toHaveLength(2);});
it('network failure after linking leaves the original local state and all public cards unchanged',async()=>{const charId='authority-offline';await DB.saveCharacter({id:charId,name:'离线'} as any);const before={...emptyState(charId),cloudLinked:true,enabled:true};await DB.saveAsset(stateKey(charId),JSON.stringify(before));const spy=vi.spyOn(ActiveMsgClient,'starwishAuthority').mockRejectedValue(Error('离线，未确认'));try{await expect(perform(charId,'user',{action:'create',name:'保留输入',kind:'shared',capacity:10,shape:'star',palette:'grape'},'retry-id')).rejects.toThrow('离线');expect(await readState(charId)).toEqual(before);expect((await DB.getRawStoreData('messages')).filter(m=>m.charId===charId)).toHaveLength(0);}finally{spy.mockRestore();}});

it('keeps 99-star private preparation within its estimated context budget and stores long originals untouched',()=>{let {s,id}=create('gift','char',99);for(let i=0;i<99;i++)s=step(s,'char',{action:'write',bottleId:id,texts:['想一起去海边，捡一颗贝壳。'.repeat(15)+i],summary:'关于海边、贝壳、一起散步的心愿。'.repeat(35)}).state;expect(estimateWishTokens(dynamicContext(s))).toBeLessThanOrEqual(800);expect(dynamicContext(s)).toContain('reviewRequired');expect(s.bottles[0].stars).toHaveLength(99);expect(s.bottles[0].stars[98].text).toBe('想一起去海边，捡一颗贝壳。'.repeat(15)+98);});

it('chunks large encrypted state and keeps the old committed pointer after an interrupted write',async()=>{const values=new Map<string,any>();let failure=false;const storage={get:async(k:string)=>values.get(k),put:async(k:string,v:any)=>{if(failure&&k.endsWith(':1'))throw Error('simulated quota');expect(new TextEncoder().encode(JSON.stringify(v)).length).toBeLessThan(128*1024);values.set(k,v);},delete:async(keys:string|string[])=>{for(const k of Array.isArray(keys)?keys:[keys])values.delete(k);}};const first='a'.repeat(400000);await writeWishCipher(storage,first);expect(await readWishCipher(storage)).toBe(first);failure=true;await expect(writeWishCipher(storage,'b'.repeat(450000))).rejects.toThrow('quota');expect(await readWishCipher(storage)).toBe(first);failure=false;await writeWishCipher(storage,'c'.repeat(500000));expect(await readWishCipher(storage)).toBe('c'.repeat(500000));expect([...values.keys()].filter(k=>k.startsWith('starwish-data-'))).toHaveLength(Math.ceil(500000/(64*1024)));});

it('rejects a cross-role mirror before touching either role state',async()=>{const charId='mirror-guard';await DB.saveCharacter({id:charId,name:'隔离'} as any);const before=emptyState(charId);await DB.saveAsset(stateKey(charId),JSON.stringify(before));const wrong={...before,bottles:create().s.bottles.map(b=>({...b,charId:'other-role'}))};await expect(commitAuthorityState(wrong)).rejects.toThrow('归属');expect(await readState(charId)).toEqual(before);});

// Starwish and songwriting are loaded together in the full OS.
it('keeps starwish CSS classes disjoint from songwriting styles',async()=>{
 const {readFileSync}=await import('node:fs');
 const names=(path:string)=>new Set(Array.from(readFileSync(path,'utf8').matchAll(/\.([a-zA-Z_][\w-]*)/g),m=>m[1]));
 const own=names('apps/StarwishApp.css'),song=names('components/song/SongwritingStudio.css');
 expect([...own].filter(n=>song.has(n))).toEqual([]);
});

it('foreground and background share physical bottle knowledge while the switch still gates both',async()=>{
 const id='physical-bottle';await DB.saveCharacter({id,name:'伙伴'} as any);await perform(id,'user',{action:'settings',enabled:true});
 const state=await readState(id);const front=await wishContext(id);const cloud=await cloudWishGuide({scratch:{wishAuthority:{read:async()=>state}},readState:async()=>[]},id);
 for(const guide of [front.stable,cloud]){expect(guide).toContain('可以拿取、摆放和赠送的实物瓶子');expect(guide).toContain('来源和出现方式由你根据已有上下文自然理解和衔接');expect(guide).toContain('私密礼物送出前');}
 await perform(id,'user',{action:'settings',enabled:false});expect((await wishContext(id)).stable).toBe('');state.enabled=false;expect(await cloudWishGuide({scratch:{wishAuthority:{read:async()=>state}},readState:async()=>[]},id)).toBe('');
});

it('only the character selects read stars, names the album, preserves originals and retries without duplication',async()=>{
 const id='keepsake-a';await DB.saveCharacter({id,name:'丁程鑫'} as any);await perform(id,'user',{action:'settings',enabled:true});
 const made=await perform(id,'user',{action:'create',name:'我们的日常',kind:'shared',shape:'star',palette:'honey',capacity:99});
 await perform(id,'user',{action:'write',bottleId:made.bottleId!,texts:['珍藏的这一句','尚未拆开的一句'],colors:['#123456']});
 let state=await readState(id);const [first,unread]=state.bottles[0].stars;const original=structuredClone(first);
 await expect(perform(id,'user',{action:'collection',name:'替角色命名'})).rejects.toThrow();
 await expect(perform(id,'char',{action:'collect',bottleId:made.bottleId!,starIds:[unread.id]})).rejects.toThrow();
 await perform(id,'char',{action:'open',bottleId:made.bottleId!,starIds:[first.id]});
 await perform(id,'char',{action:'collect',bottleId:made.bottleId!,quote:'珍藏的这一句',collectionName:'🦊的收藏册'},'kept-once',1234);
 await perform(id,'char',{action:'collect',bottleId:made.bottleId!,starIds:[first.id]},'kept-once',9999);
 state=await readState(id);expect(state.charCollectionName).toBe('🦊的收藏册');expect(state.bottles[0].stars).toHaveLength(2);expect(state.bottles[0].stars[0]).toMatchObject({...original,charCollectedAt:1234});expect(stats(state.bottles[0]).opened).toBe(1);
 expect(dynamicContext(state)).toContain('🦊的收藏册');expect(dynamicContext(state)).not.toContain(first.text);expect(estimateWishTokens(dynamicContext(state))).toBeLessThan(300);
 const projected=cloudProjection(state);expect(projected.charCollectionName).toBe('🦊的收藏册');expect(projected.bottles[0].stars[0].charCollectedAt).toBe(1234);const exported=await DB.exportFullData();await DB.saveAsset(stateKey(id),JSON.stringify(emptyState(id)));await DB.importFullData(exported as any);expect(await readState(id)).toEqual(state);expect(exportActivityTextAsset({id:stateKey(id),data:JSON.stringify(state)})?.data).toBe(JSON.stringify(state));
});
it('hundreds of kept stars do not inject their bodies on every turn',()=>{
 const state=emptyState('bounded-keepsakes');state.enabled=true;const created=applyAction(state,state.charId,'user',{action:'create',name:'共同日常',kind:'shared',shape:'star',palette:'grape',capacity:999},'many',1).state;
 created.bottles[0].stars=Array.from({length:500},(_,i)=>({id:'long-'+i,author:'user' as const,text:'不可常驻全文'.repeat(500),color:'#123456',writtenAt:i,openedAt:i+1,charCollectedAt:i+2}));created.charCollectionName='🦊的收藏册';
 const context=dynamicContext(created);expect(context).not.toContain('不可常驻全文');expect(context).toContain('500');expect(estimateWishTokens(context)).toBeLessThan(300);
});

it('keeps legacy fulfillment data but rejects new marks',()=>{
 const state=emptyState('legacy-mark');state.enabled=true;const made=applyAction(state,state.charId,'user',{action:'create',name:'旧瓶子',kind:'shared',shape:'star',palette:'grape',capacity:10},'old',1).state;made.bottles[0].stars=[{id:'old-star',author:'user',text:'也可以只是日常',color:'#123456',writtenAt:1,openedAt:2,fulfilledAt:3}];
 expect(()=>applyAction(made,made.charId,'char',{action:'fulfill',bottleId:made.bottles[0].id,starIds:['old-star']},'new-mark',4)).toThrow('已停用');expect(made.bottles[0].stars[0].fulfilledAt).toBe(3);
});

it('album metadata does not consume an omitted-bottle count',()=>{
 let state=emptyState('many-bottles');state.enabled=true;state.charCollectionName='🦊的收藏册';
 for(let i=0;i<100;i++)state=applyAction(state,state.charId,'user',{action:'create',name:'较长的瓶子名称'.repeat(8)+i,kind:'shared',shape:'star',palette:'grape',capacity:99},'catalog-'+i,i+1).state;
 const context=dynamicContext(state),listed=context.split('\n').filter(line=>line.startsWith('{"id":')).length;const omitted=Number(context.match(/另有(\d+)瓶/)?.[1]);expect(omitted).toBeGreaterThan(0);expect(listed+omitted).toBe(100);expect(estimateWishTokens(context)).toBeLessThan(3100);
});

 it('char draws uniformly without replacement from unread partner stars, and retries never redraw',()=>{let {s,id}=create('shared','user',10);s=step(s,'user',{action:'write',bottleId:id,texts:['第一','第二','第三','第四']}).state;s=step(s,'char',{action:'write',bottleId:id,texts:['自己的']}).state;const draw=applyAction(s,s.charId,'char',{action:'open',bottleId:id,count:2},'random-draw',4000,()=>.99);expect(draw.result.stars?.map(x=>x.text)).toEqual(['第四','第一']);expect(draw.state.bottles[0].stars.map(x=>x.text)).toEqual(['第一','第二','第三','第四','自己的']);expect(draw.state.bottles[0].stars.filter(x=>x.openedAt)).toHaveLength(2);const retry=applyAction(draw.state,s.charId,'char',{action:'open',bottleId:id,count:2},'random-draw',5000,()=>{throw Error('must not redraw')});expect(retry.result).toEqual(draw.result);const next=applyAction(draw.state,s.charId,'char',{action:'open',bottleId:id,count:'all'},'remaining',5000,()=>.99);expect(next.result.stars?.map(x=>x.text).sort()).toEqual(['第三','第二'].sort());});
 it('open lead-in is saved before the actual card and never repeated, continuation receives original speech and opened text',async()=>{const id='ordered-open';await DB.saveCharacter({id,name:'C'} as any);await perform(id,'user',{action:'settings',enabled:true});const b=await perform(id,'user',{action:'create',name:'顺序瓶',kind:'shared',shape:'star',palette:'grape',capacity:10});await perform(id,'user',{action:'write',bottleId:b.bottleId!,texts:['真实纸条']});const action='<星愿瓶>'+JSON.stringify({action:'open',bottleId:b.bottleId,count:1})+'</星愿瓶>';const result=await resolveWishTurn('手气看命\n先拆一颗试试水\n'+action,id,'ordered',async(data,leadIn)=>{expect(leadIn).toBe('手气看命\n先拆一颗试试水');expect(data).toContain('真实纸条');const ms=(await DB.getRawStoreData('messages')).filter(m=>m.charId===id).slice(-3);expect(ms.map(m=>m.type)).toEqual(['text','text','starwish_card']);expect(ms[0].content).toBe('手气看命');expect(ms[1].content).toBe('先拆一颗试试水');return '原来你写的是这个！';});expect(result.text).toBe('原来你写的是这个！');await consumeWishActions('手气看命\n先拆一颗试试水\n'+action,id,'ordered');expect((await DB.getRawStoreData('messages')).filter(m=>m.charId===id&&m.content==='手气看命')).toHaveLength(1);});
 it('cloud receipt installs the first speech before the card once, including voice markup and no private heart',async()=>{
  const id='cloud-ordered-open';await DB.saveCharacter({id,name:'C'} as any);
  let state:WishState={...emptyState(id),enabled:true};
  const port={read:async()=>state,write:async(next:WishState)=>{state=next;}};
  const made=await applyAuthoritativeWish(port,id,'user',{action:'create',name:'顺序云瓶',kind:'shared',shape:'star',palette:'grape',capacity:10},'create',1001);
  const bottleId=made.result!.bottleId!;
  await applyAuthoritativeWish(port,id,'user',{action:'write',bottleId,texts:['真实原文']},'write',1002);
  await commitAuthorityState(state);
  const action:Action={action:'open',bottleId,count:1,leadIn:['[2026-12-03 11:34]','先闭眼抽一颗','[2026-12-03 11:34]','<语音>看运气啦</语音>','<心声>不要泄漏</心声>']};
  const opened=await applyAuthoritativeWish(port,id,'char',action,'open',1003);
  expect(opened.state.operations['char:open'].result.leadIn).toEqual(['先闭眼抽一颗','<语音>看运气啦</语音>']);
  await commitAuthorityState(opened.state);
  const retry=await applyAuthoritativeWish(port,id,'char',action,'open',1004);
  expect(retry.result).toEqual(opened.result);
  await commitAuthorityState(retry.state);
  const ms=(await DB.getRawStoreData('messages')).filter(m=>m.charId===id).slice(-3);
  expect(ms.map(m=>m.type)).toEqual(['text','text','starwish_card']);
  expect(ms[0].content).toBe('先闭眼抽一颗');
  expect(ms[1].content).toBe('<语音>看运气啦</语音>');
  expect(ms[2].content).toContain('真实原文');
  expect(JSON.stringify(ms)).not.toContain('不要泄漏');
  expect(JSON.stringify(ms)).not.toContain('[2026-12-03 11:34]');
  expect((await DB.getRawStoreData('messages')).filter(m=>m.charId===id&&m.metadata?.starwishLeadIn)).toHaveLength(2);
 });

describe('starwish character-facing opened paper history',()=>{
 it.each(['shared','gift'] as const)('projects real %s read receipts into chat and memory without rewriting old cards',async(kind)=>{
  const id='read-perspective-'+kind;await DB.saveCharacter({id,name:'C'} as any);
  await perform(id,'user',{action:'settings',enabled:true});
  const made=await perform(id,'user',{action:'create',name:'给狐狸的星星',kind,shape:'star',palette:'grape',capacity:24});
  const bottleId=made.bottleId!;
  await perform(id,'user',{action:'write',bottleId,texts:['这是第一颗，你会第几颗看到它呢？','TA和User都是原文','未拆秘密']});
  if(kind==='gift')await perform(id,'user',{action:'gift',bottleId});
  const state=await readState(id);
  await perform(id,'char',{action:'open',bottleId,starIds:state.bottles[0].stars.slice(0,2).map(s=>s.id)});
  const messages=(await DB.getRawStoreData('messages')).filter(m=>m.charId===id);
  const card=messages.find(m=>m.metadata?.wishEvent?.action==='open')!;
  const original=structuredClone(card);
  const projected=wishMessageText(card);
  expect(projected).toContain('你拆开并读完了User写下的2颗纸星星');
  expect(projected).toContain('这是第一颗，你会第几颗看到它呢？');
  expect(projected).toContain('TA和User都是原文');
  expect(projected).not.toContain('未拆秘密');
  expect(projected).toContain('瓶内共3颗，已拆2颗，未拆1颗');
  expect(projected).toContain('写于');
  expect(projected).toContain('折纸颜色：淡紫色');
  expect(projected).toContain('折纸颜色：粉紫色');
  expect(normalizeMessageContent(card,'C','用户')).toBe(projected);
  const history=ChatPrompts.buildMessageHistory(messages,100,{id,name:'C',contextLimit:100} as any,{name:'用户'} as any,[]).apiMessages;
  expect(history.filter(m=>typeof m.content==='string'&&m.content.includes('你拆开并读完了User写下的2颗纸星星'))).toHaveLength(1);
  expect(JSON.stringify(history)).not.toContain('未拆秘密');
  expect(card).toEqual(original);
  expect((await DB.getRawStoreData('messages')).find(m=>m.id===card.id)).toEqual(original);
  const ambiguous={...card,metadata:{...card.metadata,wishEvent:{...card.metadata.wishEvent,actor:undefined}}};
  expect(wishMessageText(ambiguous)).toBe(card.content);
 });
});

 describe('starwish lead-in uses shared chat segmentation',()=>{
  it('strips copied timestamps and splits ordinary text around intact voice/subtitle and translation blocks',()=>{
   const stamp='[2026-12-03 11:34]';
   const voice='<语音>第一行\n第二行</语音><字幕>第一行\n第二行</字幕>';
   const translated='<翻译><原文>Hello</原文><译文>你好</译文></翻译>';
   const raw=[stamp,'刚说好一天一颗的',stamp,'这才过了九分钟',stamp,stamp,'最后一颗啊',stamp,'明天的不许提前预支',voice,translated,'<心声>私密</心声>'].join('\n');
   const parts=prepareOpenLeadIn(raw);
   expect(parts).toEqual(['刚说好一天一颗的','这才过了九分钟','最后一颗啊','明天的不许提前预支',voice,translated]);
   expect(prepareOpenLeadIn(parts.join('\n'))).toEqual(parts);
   expect(prepareOpenLeadIn('等我\n[[RECALL:2026-12]]')).toEqual([]);
  });
  it('saves separate local text and voice bubbles before the real read card without another action',async()=>{
   const id='lead-in-bubbles';await DB.saveCharacter({id,name:'C'} as any);
   await perform(id,'user',{action:'settings',enabled:true});
   const b=await perform(id,'user',{action:'create',name:'瓶子',kind:'shared',shape:'star',palette:'grape',capacity:10});
   await perform(id,'user',{action:'write',bottleId:b.bottleId!,texts:['原文']});
   const raw='[2026-12-03 11:34]\n等我\n[2026-12-03 11:34]\n最后一颗\n<语音>我来拆啦</语音><星愿瓶>'+JSON.stringify({action:'open',bottleId:b.bottleId,count:1})+'</星愿瓶>';
   const complete=vi.fn(async()=> '看见啦');
   const result=await resolveWishTurn(raw,id,'bubble-order',complete);
   expect(complete).toHaveBeenCalledTimes(1);
   expect(result.text).toBe('看见啦');
   const rows=(await DB.getRawStoreData('messages')).filter(m=>m.charId===id).slice(-4);
   expect(rows.map(m=>m.type)).toEqual(['text','text','text','starwish_card']);
   expect(rows.slice(0,3).map(m=>m.content)).toEqual(['等我','最后一颗','<语音>我来拆啦</语音>']);
   expect(rows[3].content).toContain('原文');
  });
 });


it('starwish open with life status saves normal lead-in before card and returns status only for standard postprocessing',async()=>{
 const id='wish-status-ordered';await DB.saveCharacter({id,name:'C'} as any);await perform(id,'user',{action:'settings',enabled:true});const b=await perform(id,'user',{action:'create',name:'顺序瓶',kind:'shared',shape:'star',palette:'grape',capacity:10});await perform(id,'user',{action:'write',bottleId:b.bottleId!,texts:['真实原文','第二颗']});
 const tag='<生活状态>{"text":"拆星星中"}</生活状态>';const action='<星愿瓶>'+JSON.stringify({action:'open',bottleId:b.bottleId,count:1})+'</星愿瓶>';
 const raw='我来抽啦\n先拆一颗\n'+action+'\n'+tag;
 const continuation=vi.fn(async(data:string,leadIn:string)=>{expect(leadIn).toBe('我来抽啦\n先拆一颗');expect(data).toContain('leadIn');const rows=(await DB.getRecentMessagesByCharId(id,50)).slice(-3);expect(rows.map(m=>m.type)).toEqual(['text','text','starwish_card']);expect(rows.slice(0,2).map(m=>m.content)).toEqual(['我来抽啦','先拆一颗']);return '看完啦';});
 const result=await resolveWishTurn(raw,id,'ordered-status',continuation);expect(continuation).toHaveBeenCalledTimes(1);expect(result.text).toBe(tag+'\n看完啦');expect((await readState(id)).bottles[0].stars.filter(s=>s.openedAt)).toHaveLength(1);
 const rows=await DB.getRecentMessagesByCharId(id,50);expect(rows.filter(m=>m.metadata?.starwishLeadIn==='char:ordered-status')).toHaveLength(2);expect(rows.some(m=>m.content.includes('生活状态'))).toBe(false);
 await consumeWishActions(raw,id,'ordered-status');expect((await DB.getRecentMessagesByCharId(id,50)).filter(m=>m.metadata?.starwishLeadIn==='char:ordered-status')).toHaveLength(2);
 const fail=await consumeWishActions('不要显示\n'+tag+'<星愿瓶>'+JSON.stringify({action:'open',bottleId:'missing',count:1})+'</星愿瓶>',id,'invalid-status');expect(fail.privateAction).toBe(true);expect(fail.text).toBe('');
});

it('根据可写容量给出建瓶或写入提示，不暴露用户的私密瓶',async()=>{
 const id='wish-guide-test';
 await DB.saveCharacter({id,name:'角色'} as any);
 await perform(id,'user',{action:'settings',enabled:true});
 await perform(id,'user',{action:'create',kind:'gift',name:'我的暗号',shape:'star',palette:'night',capacity:5});
 const empty=(await wishContext(id)).dynamic;
 expect(empty).not.toContain('我的暗号');
 expect(empty).toContain('"action":"create"');
 await perform(id,'user',{action:'create',kind:'shared',name:'我们',shape:'star',palette:'night',capacity:5});
 expect((await wishContext(id)).dynamic).toContain('"action":"write"');
});


it('describes original palette and custom colors without guessing missing or malformed legacy colors',()=>{
 expect(paperColorName('#F8BDD2')).toBe('浅粉色');
 expect(paperColorName('#123456')).toBe('深蓝色');
 expect(paperColorName('#ffffff')).toBe('近白色');
 expect(paperColorName(undefined)).toBeUndefined();
 expect(paperColorName('bad')).toBeUndefined();
 const {s,id}=create();
 const written=step(s,'user',{action:'write',bottleId:id,texts:['原色纸条'],colors:['#f8bdd2']}).state;
 const changed=step(written,'user',{action:'beautify',bottleId:id,palette:'soda',colors:['#a7d6f1']}).state;
 const opened=step(changed,'char',{action:'open',bottleId:id,count:1});
 const before=structuredClone(opened.result);
 expect(JSON.parse(wishResultForModel(opened.result)).stars[0]).toMatchObject({text:'原色纸条',color:'#f8bdd2',colorName:'浅粉色'});
 expect(opened.result).toEqual(before);
 const reviewed=step(opened.state,'char',{action:'review',bottleId:id});
 expect(JSON.parse(wishResultForModel(reviewed.result)).stars[0].colorName).toBe('浅粉色');
});

describe('星愿瓶回顾衔接',()=>{
 const tag=(a:Action)=>'<星愿瓶>'+JSON.stringify(a)+'</星愿瓶>';
 async function seed(id:string){
  await DB.saveCharacter({id,name:'C'} as any);
  await perform(id,'user',{action:'settings',enabled:true});
  const bottleId=(await perform(id,'user',{action:'create',kind:'shared',name:'回忆',capacity:30,shape:'star',palette:'grape'})).bottleId!;
  await perform(id,'user',{action:'write',bottleId,texts:Array.from({length:14},(_,i)=>'旧纸条'+i+'。')});
  await perform(id,'char',{action:'open',bottleId,count:'all'});
  await perform(id,'char',{action:'write',bottleId,texts:['还没拆的秘密']});
  return bottleId;
 }
 it('整瓶不截断，沿用真实ID收藏并命名，回顾卡与回执无原文，重试不重复写',async()=>{
  const id='review-all',bottleId=await seed(id);
  const before=(await readState(id)).bottles[0].stars;
  await perform(id,'char',{action:'annotate',bottleId,starId:before[0].id,text:'已有小笺'});
  const complete=vi.fn(async(json:string)=>{
   const stars=JSON.parse(json).stars;
   expect(stars).toHaveLength(15);expect(stars[0].notes[0].text).toBe('已有小笺');
   expect(stars[0].color).toBe(before[0].color);
   return '喜欢这两颗。'+tag({action:'collect',bottleId,starIds:[stars[0].id,stars[13].id],collectionName:'留夏'});
  });
  const run=()=>resolveWishTurn(tag({action:'review',bottleId}),id,'r',complete);
  expect((await run()).text).toBe('喜欢这两颗。');expect(complete).toHaveBeenCalledTimes(1);
  await run();
  const state=await readState(id);
  expect(state.bottles[0].stars.map(s=>s.openedAt)).toEqual(before.map(s=>s.openedAt));
  expect(state.bottles[0].stars.filter(s=>s.charCollectedAt)).toHaveLength(2);
  expect(state.charCollectionName).toBe('留夏');
  expect(state.operations['char:r'].result.stars).toBeUndefined();
  const cards=(await DB.getRecentMessagesByCharId(id,100)).filter(m=>['char:r','char:r:after'].includes((m.metadata?.wishEvent as any)?.id));
  expect(cards).toHaveLength(2);expect(cards[0].content).toContain('14颗');
  expect(JSON.stringify(cards)).not.toMatch(/旧纸条|还没拆的秘密|已有小笺/);
 });
 it('分批有明确下一位置，拒绝越界、二次拆阅、多指令和虚假成功',async()=>{
  const id='review-limit',bottleId=await seed(id);
  const read=tag({action:'review',bottleId,limit:2,offset:2});
  const foreign=(await readState(id)).bottles[0].stars[0].id;
  for(const [i,bad] of [tag({action:'collect',bottleId,starIds:[foreign]}),tag({action:'open',bottleId}),read+read,'<星愿瓶>{'].entries()){
   const result=await resolveWishTurn(read,id,'r'+i,async json=>{
    const r=JSON.parse(json);expect(r.stars).toHaveLength(2);expect(r.nextOffset).toBe(4);expect(r.reviewTotal).toBe(15);
    return '成功了'+bad;
   });
   expect(result.text).toBe('');
  }
  expect((await readState(id)).bottles[0].stars.some(s=>s.charCollectedAt)).toBe(false);
 });
});

it('回顾私密赠礼不出卡、不外传，目录后可以改名，片段珍藏须唯一匹配',async()=>{
 const id='private-review';
 await DB.saveCharacter({id,name:'C'} as any);await perform(id,'user',{action:'settings',enabled:true});
 const tag=(a:Action)=>'<星愿瓶>'+JSON.stringify(a)+'</星愿瓶>';
 const bottleId=(await perform(id,'char',{action:'create',kind:'gift',name:'私密准备',capacity:9,shape:'star',palette:'night'})).bottleId!;
 await perform(id,'char',{action:'write',bottleId,texts:['礼物正文']});
 const hidden=await resolveWishTurn(tag({action:'review',bottleId}),id,'hidden',async()=> '礼物正文');
 expect(hidden.text).toBe('');expect(await DB.getRecentMessagesByCharId(id,50)).toHaveLength(0);
 const shared=(await perform(id,'user',{action:'create',kind:'shared',name:'共同',capacity:9,shape:'star',palette:'night'})).bottleId!;
 await resolveWishTurn(tag({action:'list'}),id,'rename',async()=>tag({action:'rename',bottleId:shared,name:'好梦'}));
 expect((await readState(id)).bottles[1].name).toBe('好梦');
 await perform(id,'user',{action:'write',bottleId:shared,texts:['雨中散步','雨中共伞']});
 await perform(id,'char',{action:'open',bottleId:shared,count:'all'});
 const run=(quote:string)=>resolveWishTurn(tag({action:'review',bottleId:shared}),id,quote,async()=> '收藏好了'+tag({action:'collect',bottleId:shared,quote}));
 expect((await run('雨中')).text).toBe('');
 expect((await run('散步')).text).toBe('收藏好了');
 expect((await readState(id)).bottles[1].stars.filter(s=>s.charCollectedAt)).toHaveLength(1);
});
