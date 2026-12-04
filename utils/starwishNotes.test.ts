import {expect,it} from 'vitest';
import {applyAction,emptyState,dynamicContext,type Action,type WishState} from '../features/starwish/model';
import {DB} from './db';
import {perform,readState,stateKey,cardText} from '../features/starwish/storage';
import {consumeWishActions} from '../features/starwish/bridge';
import {applyAuthoritativeWish} from '../features/starwish/authority';
import {runCloudWish,cloudWishGuide} from '../features/starwish/cloud';
function fixture(){let state:WishState={...emptyState('note-char'),enabled:true};let i=0;const act=(actor:'char'|'user',action:Action,id=String(++i))=>{const r=applyAction(state,state.charId,actor,action,id,1000+i);state=r.state;return r.result;};const b=act('user',{action:'create',name:'原瓶',kind:'shared',capacity:10,shape:'star',palette:'grape'}).bottleId!;act('user',{action:'write',bottleId:b,texts:['原文不变']});const star=()=>state.bottles[0].stars[0];return {b,star,act,get state(){return state;}};}
it('renames bottles and independent albums, including archived albums; contexts carry names but no unopened paper',()=>{
 const f=fixture();f.act('char',{action:'rename',bottleId:f.b,name:'新瓶名'});f.act('char',{action:'rename',bottleId:f.b,name:'拾光集',target:'album'});f.act('char',{action:'collection',name:'心上那颗星'});
 expect(dynamicContext(f.state)).toContain('拾光集');expect(dynamicContext(f.state)).toContain('心上那颗星');expect(dynamicContext(f.state)).not.toContain('原文不变');
 f.act('char',{action:'archive',bottleId:f.b});expect(()=>f.act('char',{action:'rename',bottleId:f.b,name:'不能改'})).toThrow('封存');f.act('char',{action:'rename',bottleId:f.b,name:'归档册',target:'album'});expect(f.act('char',{action:'list'}).detail).toContain('归档册');expect(f.state.bottles[0].name).toBe('新瓶名');
});
it('appends signed notes after opening, preserves original and color, and retries once by receipt',()=>{
 const f=fixture(),sid=f.star().id;expect(()=>f.act('char',{action:'annotate',bottleId:f.b,starId:sid,text:'尚未读到'})).toThrow('已拆');f.act('char',{action:'open',bottleId:f.b,count:1});
 f.act('user',{action:'annotate',bottleId:f.b,starId:sid,text:'我的批注'});f.act('char',{action:'annotate',bottleId:f.b,starId:sid,text:'他的回复'},'same-note');f.act('char',{action:'annotate',bottleId:f.b,starId:sid,text:'他的回复'},'same-note');
 expect(f.star().notes?.map(n=>[n.author,n.text])).toEqual([['user','我的批注'],['char','他的回复']]);expect(f.star().text).toBe('原文不变');expect(f.star().color).toBe('#cbb3ee');
 const result=f.act('char',{action:'review',bottleId:f.b,starIds:[sid]});expect(result.stars?.[0].notes).toHaveLength(2);expect(cardText(f.act('user',{action:'share',bottleId:f.b,starIds:[sid]}))).toContain('他的回复');f.act('user',{action:'archive',bottleId:f.b});f.act('user',{action:'annotate',bottleId:f.b,starId:sid,text:'封存后再读'});expect(f.star().notes).toHaveLength(3);
});
it('rejects foreign stars, private bottles, blank or excessive notes without changing old data',()=>{
 const f=fixture();f.act('char',{action:'open',bottleId:f.b,count:1});const before=structuredClone(f.state);
 for(const action of [{action:'annotate',bottleId:f.b,starId:'foreign',text:'x'},{action:'annotate',bottleId:f.b,starId:f.star().id,text:' '},{action:'annotate',bottleId:f.b,starId:f.star().id,text:'x'.repeat(10001)},{action:'rename',bottleId:f.b,name:'x'.repeat(81)}] as Action[])expect(()=>f.act('char',action)).toThrow();expect(f.state).toEqual(before);
 const privateBottle=f.act('user',{action:'create',name:'私密',kind:'gift',shape:'star',palette:'grape',capacity:10}).bottleId!;expect(()=>f.act('char',{action:'rename',bottleId:privateBottle,name:'泄露'})).toThrow('不可见');expect(dynamicContext(f.state)).not.toContain('私密');
});
it('uses ordinary char tools and standard history/backup for the exact notes and album names',async()=>{
 const id='notes-backup';await DB.saveCharacter({id,name:'C'} as any);await perform(id,'user',{action:'settings',enabled:true});const b=(await perform(id,'user',{action:'create',name:'原瓶',kind:'shared',shape:'star',palette:'grape',capacity:10})).bottleId!;await perform(id,'user',{action:'write',bottleId:b,texts:['珍贵原文']});await perform(id,'char',{action:'open',bottleId:b,count:1});const sid=(await readState(id)).bottles[0].stars[0].id;
 const result=await consumeWishActions('<星愿瓶>'+JSON.stringify({action:'annotate',bottleId:b,starId:sid,text:'真切回复'})+'</星愿瓶>',id,'tool-note');expect(result.privateAction).toBe(false);await consumeWishActions('<星愿瓶>'+JSON.stringify({action:'rename',bottleId:b,target:'album',name:'我们的手记'})+'</星愿瓶>',id,'tool-rename');
 const saved=await readState(id),backup=await DB.exportFullData();await DB.saveAsset(stateKey(id),JSON.stringify(emptyState(id)));await DB.importFullData(backup as any);expect(await readState(id)).toEqual(saved);const messages=(await DB.getRawStoreData('messages')).filter(m=>m.charId===id&&m.metadata?.wishEvent?.action==='annotate');expect(messages).toHaveLength(1);expect(messages[0].content).toContain('真切回复');expect(messages[0].content).toContain('珍贵原文');
});
it('background and foreground share the exact reducer, with one signed note on duplicate delivery',async()=>{
 const f=fixture();f.act('char',{action:'open',bottleId:f.b,count:1});let current=f.state;
 const authority={read:async()=>current,apply:async(actor:any,action:Action,id:string,at:number)=>applyAuthoritativeWish({read:async()=>current,write:async(s)=>{current=s;}},'note-char',actor,action,id,at)};
 const emitted:any[]=[];const io={scratch:{wishAuthority:authority},readState:async()=>[],emitResult:async(p:any)=>{emitted.push(p);}};
 await runCloudWish(io,'note-char',{action:'rename',bottleId:f.b,name:'后台新册',target:'album'},'rename',2000);for(let i=0;i<2;i++)await runCloudWish(io,'note-char',{action:'annotate',bottleId:f.b,starId:f.star().id,text:'后台的小笺'},'note',2001);
 expect(current.bottles[0].stars[0].notes).toHaveLength(1);expect(await cloudWishGuide(io,'note-char')).toContain('后台新册');expect(emitted.every(e=>e.notification.show===false)).toBe(true);
});

it('blocks new cloud mutations on old Worker before issuing a write',async()=>{
 const {vi}=await import('vitest'),{ActiveMsgStore}=await import('./activeMsgStore'),{ActiveMsgClient}=await import('./activeMsgClient'),{ensureWishActionSupported}=await import('../features/starwish/cloudTransport');
 const config=vi.spyOn(ActiveMsgStore,'getGlobalConfig').mockResolvedValue({workerUrl:'https://old.invalid',userId:'u',workerBundleVersion:'2026-12-03.7'} as any),write=vi.spyOn(ActiveMsgClient,'starwishAuthority');
 try{await expect(ensureWishActionSupported({...emptyState('x'),cloudLinked:true},{action:'annotate',bottleId:'b',starId:'s',text:'note'})).rejects.toThrow('更新Worker');expect(write).not.toHaveBeenCalled();await expect(ensureWishActionSupported({...emptyState('x'),cloudLinked:true},{action:'beautify',bottleId:'b',palette:'matcha'})).resolves.toBeUndefined();}finally{config.mockRestore();write.mockRestore();}
});
