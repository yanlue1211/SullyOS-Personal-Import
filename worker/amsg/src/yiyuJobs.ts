import { ownedYiyuPort, readYiyuBody, type QuotaEnv } from './yiyuQuota';
import { constantTimeEqual, type InstantChatUpstream } from './instantChat';
import { registerSpaceJob, claimSpaceJob, completeSpaceJob, cancelSpaceJob, inspectSpaceJob, listSpaceJobs, settleSpaceJob } from '../../../features/yiyu/jobs';
import {applyQuota,QUOTA_CONFIG,DEFAULT_BUDGET_LIMITS} from '../../../features/yiyu/quota';
import {cloudHash,initializeCloudSpace,configureCloudSpace,readCloudSpace, cloudList } from '../../../features/yiyu/cloudState';
export interface YiyuJobArgs {userId:string;charId:string;ownerGeneration:number;command:any}
export async function withYiyuJobs(ctx:{blockConcurrencyWhile<T>(fn:()=>Promise<T>):Promise<T>},env:QuotaEnv,upstream:InstantChatUpstream,args:YiyuJobArgs,now=Date.now()){
 if(!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(args.userId)||typeof args.charId!=='string'||!args.charId||args.charId.length>200||/[\x00-\x1f]/.test(args.charId)||!Number.isSafeInteger(args.ownerGeneration)||args.ownerGeneration<0)throw Error('空间预约身份无效');
 const result=await ctx.blockConcurrencyWhile(async()=>{try{
  const port=await ownedYiyuPort({...args,command:{operation:'inspect'}},env,upstream),scope={charId:args.charId,ownerGeneration:args.ownerGeneration},c=args.command;
  if(!c||typeof c!=='object'||Array.isArray(c))throw Error('空间预约请求无效');
  switch(c.operation){
   case 'connectBookings':{
    const root=await readCloudSpace(port,args.charId,args.ownerGeneration);
    const settings={generation:c.generation,name:c.name,description:c.description,enabled:true,displayLimit:20,pinLimit:2};
    if(root&&root.generation!==c.generation&&root.generation!==c.previous)throw Error('云端已有另一代空间，请先核对连接');
    const cfg=await port.get(QUOTA_CONFIG) as any;
    if(cfg&&cfg.generation!==c.generation&&cfg.generation!==c.previous)throw Error('已有另一代额度，不能覆盖');
    const config={generation:c.generation,enabled:true,tzId:c.zone,limits:{...DEFAULT_BUDGET_LIMITS,activity:1,llm:1}};
    if(!root)await initializeCloudSpace(port,{...scope,...settings});
    else await configureCloudSpace(port,args.charId,args.ownerGeneration,root.revision,settings);
    await applyQuota(port,args.ownerGeneration,{operation:'configure',expectedRevision:cfg?.revision||0,config},now);
    return {data:{ready:true}};
   }
   case 'receipt':{
    const job=await inspectSpaceJob(port,scope,c.id);
    const op=job.operationId?await port.get('space-operation:'+await cloudHash(job.operationId)) as any:undefined;
    if(job.operationId&&(!op||op.op!==job.operationId||op.generation!==job.generation||op.action?.action!=='leave'))throw Error('预约作品缺失');
    const {context,fingerprint,...receipt}=job;
    if(op?.outcome?.skippedDuplicates){
      const created=new Set(op.outcome.items.map((item:any)=>item.id));
      const items=op.action.items.filter((_:unknown,n:number)=>created.has('item:'+op.op+':'+n));
      if(items.length!==created.size||items.length+op.outcome.skippedDuplicates!==op.action.items.length)throw Error('预约作品数量不符');
      // A successful call with no creation uses the existing no-work receipt.
      if(!items.length)return {data:{...receipt,operationId:undefined}};
      return {data:{...receipt,creation:{action:'leave',items}}};
    }
    return {data:{...receipt,creation:op?.action}};
   }
   case 'cancelBooking':{
    if(typeof c.id!=='string'||!/^[a-f0-9-]{36}$/i.test(c.id))throw Error('预约编号无效');
    if(await port.get('space-job:'+c.id))return {data:await cancelSpaceJob(port,scope,c.id,now)};
    await port.put('cancel-before-register:'+c.id,true);
    return {data:{missing:true}};
   }
   case 'register':
    if(await port.get('cancel-before-register:'+c.input.id))throw Error('本次预约已撤回');
    return {data:await registerSpaceJob(port,scope,c.input,now)};
   case 'claim':return {data:await claimSpaceJob(port,scope,c.id,now)};
   case 'get':return {data:await inspectSpaceJob(port,scope,c.id)};
   case 'list':return {data:await listSpaceJobs(port,scope)};
   case 'cancel':return {data:await cancelSpaceJob(port,scope,c.id,now)};
   case 'complete':return {data:await completeSpaceJob(port,scope,c.id,c.action,now,c.usage)};
   case 'settle':return {data:await settleSpaceJob(port,scope,c.id,now,c.status,c.error,c.usage)};
   case 'current':{
    const root=await readCloudSpace(port,args.charId,args.ownerGeneration);if(!root)throw Error('空间尚未初始化');
    return {data:{root,contents:c.bookingOnly?{items:[]}:await cloudList(port,root,'char')}};
   }
   default:throw Error('不支持的空间预约操作');
  }
 }catch(e){return {error:e instanceof Error?e.message:'空间预约未确认'}}});
 if('error' in result)throw Error(result.error);return result.data;
}
export function yiyuJobAuthority(env:QuotaEnv,userId:string,charId:string,ownerGeneration:number){
 if(!env.INSTANT_TICK)throw Error('空间预约DO不可用');
 const stub=env.INSTANT_TICK.get(env.INSTANT_TICK.idFromName('yiyu-quota:'+JSON.stringify([userId,charId])));
 return (command:any):Promise<any>=>stub.yiyuJob({userId,charId,ownerGeneration,command});
}
export async function handleYiyuJobs(request:Request,env:QuotaEnv,json:(status:number,body:unknown)=>Response){
 if(request.method!=='POST')return json(405,{success:false,error:{message:'POST required'}});
 const token=env.AMSG_SERVER_TOKEN?.trim();
 if(!token||!await constantTimeEqual(request.headers.get('X-Client-Token')||'',token))return json(401,{success:false,error:{message:'空间预约需要有效共享密钥'}});
 const userId=request.headers.get('X-User-Id')||'';
 if(!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(userId))return json(400,{success:false,error:{message:'用户编号无效'}});
 try{
  const body=await readYiyuBody(request,512000);
  if(typeof body?.charId!=='string'||!body.charId||body.charId.length>200||!Number.isSafeInteger(body.ownerGeneration)||body.ownerGeneration<0)throw Error('空间预约身份无效');
  return json(200,{success:true,data:await yiyuJobAuthority(env,userId,body.charId,body.ownerGeneration)(body.command)});
 }catch(e){return json(409,{success:false,error:{message:e instanceof Error?e.message:'空间预约未确认'}});}
}
