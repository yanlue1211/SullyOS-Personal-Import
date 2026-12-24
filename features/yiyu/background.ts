import type {CharacterProfile,APIConfig} from '../../types';
import {getSpace,spaceIn,transact} from './storage';
import {result,type Space} from './schema';
import {resolveCharTimeZone} from '../../utils/timezone';
import {quotaDay} from './quota';
import {YIYU_JOB_KIND} from './jobProtocol';
import {charCredId,toCredentialValue} from '../../utils/amsgLlmCredentials';
import {dialogueMaxTokens} from '../../utils/characterApi';
import {cloudHash} from './cloudState';

const zoneFor=(char:CharacterProfile)=>resolveCharTimeZone(char)||Intl.DateTimeFormat().resolvedOptions().timeZone;
async function session(sp:Space,checkCron=false){
  const {ActiveMsgClient}=await import('../../utils/activeMsgClient');
  const s=await ActiveMsgClient.yiyuCloudSession(sp.charId);
  if(sp.background&&(s.sourceId!==sp.background.source||s.ownerGeneration!==sp.background.owner))
    throw Error('预约连接已变化，请恢复原 Worker 和账号再同步');
  if(checkCron){
    const cron=await ActiveMsgClient.getCronTriggerState({timeoutMs:5000});
    if(!cron?.supported||!cron.enabled)throw Error('请先启用主动消息 2.0 的 Worker 定时触发器');
  }
  return s;
}
export async function toggleBookings(char:CharacterProfile,enable:boolean){
  const {space:sp,version}=await getSpace(char.id);
  if(!sp?.enabled||!version||sp.background?.pending)throw Error('请先开放空间并处理已有预约');
  const zone=zoneFor(char);
  let background:Space['background'];
  if(enable){
    const s=await session(sp,true);
    const reply=await s.request('job',{operation:'connectBookings',previous:sp.lastBookingGeneration,zone,generation:sp.generation,
      name:version.design.name,description:version.design.description}).catch((err:unknown)=>{
      if(err instanceof Error&&err.message.includes('云端额度读写未确认'))
        throw Error('预约未开启。请在主动消息 2.0 设置中检查 Worker，更新至 2026-12-13.1 或更高版本后重试。若已更新，请核对角色云端状态。');
      throw err;
    });
    if(!reply?.ready)throw Error('Worker 未支持一隅预约');
    background={zone,source:s.sourceId,owner:s.ownerGeneration};
  }
  await transact(char.id,true,async store=>{
    const fresh=await spaceIn(store,char.id);
    if(fresh.generation!==sp.generation||fresh.background?.pending||!fresh.enabled)throw Error('空间状态已变化');
    store.put({...fresh,lastBookingGeneration:fresh.generation,background,revision:fresh.revision+1});
  });
}
export async function syncBooking(charId:string,cancel=false,expectedId?:string){
  const {space:sp}=await getSpace(charId);
  const p=sp?.background?.pending;
  if(!sp||!p||(expectedId&&p.id!==expectedId))return;
  const s=await session(sp);
  const cancelled=cancel?await s.request('job',{operation:'cancelBooking',id:p.id,generation:sp.generation}):null;
  const r=cancelled?.missing?{id:p.id,generation:sp.generation,charId,ownerGeneration:s.ownerGeneration,reservedDay:p.day,status:'cancelled'}:
    await s.request('job',{operation:'receipt',id:p.id});
  if(r.id!==p.id||r.generation!==sp.generation||r.charId!==charId||r.ownerGeneration!==sp.background?.owner||r.reservedDay!==p.day)
    throw Error('预约回执身份不符');
  if(r.status==='pending'||r.status==='running')return;
  if(!['success','failed','cancelled'].includes(r.status))throw Error('预约回执不完整');
  if(r.status==='success'&&r.operationId){
    const {receiveCreation}=await import('./activities');
    await receiveCreation(charId,sp.generation,p.id,r.finishedAt,r.creation);
  }
  await transact(charId,true,async store=>{
    const fresh=await spaceIn(store,charId);
    if(fresh.generation!==sp.generation||fresh.background?.pending?.id!==p.id)return;
    const call=await result<any>(store.get(p.call));
    if(call?.kind!=='call'||call.charId!==charId)throw Error('预约账本缺失');
    delete call.activityDay;
    if(!r.day&&!r.requestId&&r.status==='cancelled')store.delete(p.call);
    else store.put({...call,status:r.status==='success'?'success':'failed',
      usage:r.usage&&{...r.usage,cached:r.usage.cacheRead},error:r.error});
    store.put({...fresh,background:{...fresh.background,pending:undefined},revision:fresh.revision+1});
  });
}
export async function book(char:CharacterProfile,sp:Space,api:APIConfig,request:string,minutes:number,plan:string,messages:Array<{role:string;content:unknown}>){
  const bg=sp.background,charId=char.id;
  if(!bg||bg.pending||sp.charId!==charId||zoneFor(char)!==bg.zone||!request||!Number.isInteger(minutes)||minutes<5||minutes>1440||!plan.trim()||plan.length>500)
    throw Error('预约不可用，请检查已有预约、角色时区与设置');
  const value=toCredentialValue(api);
  if(!value)throw Error('请先配置可供 Worker 使用的一隅 API');
  const s=await session(sp,true);
  const {ActiveMsgClient,resolveChatMessagesForUpload}=await import('../../utils/activeMsgClient');
  const {packStateValue}=await import('../../utils/amsgFirePack');
  const raw=JSON.stringify(await resolveChatMessagesForUpload(messages));
  if(new TextEncoder().encode(raw).length>2000000)throw Error('预约上下文过大，未截断');
  const context=await packStateValue(raw);
  if(new TextEncoder().encode(context).length>400000)throw Error('预约上下文超过传输预算');
  const id=crypto.randomUUID(),due=Date.now()+minutes*60000,day=quotaDay(due,bg.zone);
  const call='booking:'+await cloudHash(JSON.stringify([charId,sp.generation,request]));
  const pending={id,due,day,call};
  await transact(charId,true,async store=>{
    const fresh=await spaceIn(store,charId);
    if(!fresh.enabled||fresh.generation!==sp.generation||fresh.background?.source!==bg.source||
      fresh.background.owner!==bg.owner||fresh.background.pending||await result(store.get(call)))throw Error('已预约或授权变化');
    const range=IDBKeyRange.only([charId,day]);
    const previous=await result<any[]>(store.index('callDay').getAll(range));
    if(previous.some(c=>c.id.startsWith('booking:')))throw Error('当天已使用后台预约');
    if(previous.filter(c=>!c.manualDecoration).length>=(fresh.dailyLlmLimit??5)||await result(store.index('activityDay').count(range))>=(fresh.dailyActivityLimit??20))throw Error('预约日额度不足');
    store.put({id:call,charId,kind:'call',day,activityDay:day,at:Date.now(),status:'reserved',model:api.model});
    store.put({...fresh,background:{...bg,pending},revision:fresh.revision+1});
  });
  const dueAt=new Date(due).toISOString();
  try{
    const registered=await s.request('job',{operation:'register',input:{id,generation:sp.generation,dueAt,plan,context,reservedDay:day,richDrawing:true}});
    if(registered?.id!==id||registered.status!=='pending')throw Error('预约未确认');
    await s.assertCurrent();
    await ActiveMsgClient.scheduleBackgroundJob({kind:YIYU_JOB_KIND,charId,charName:char.name,jobId:id,uuid:id,
      jobKey:'yiyu:'+id,jobInput:{id},dueAt,credRow:{credId:charCredId(charId,'yiyu'),value},forceCredUpload:true,
      metadata:{yiyuOwnerGeneration:bg.owner},temperature:api.temperature??0.8,maxTokens:dialogueMaxTokens(api)});
  }catch(e){
    await syncBooking(charId,true,id).catch(()=>{});
    throw e;
  }
}
