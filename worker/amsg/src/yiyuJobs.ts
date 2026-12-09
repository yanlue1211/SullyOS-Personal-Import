import { ownedYiyuPort, readYiyuBody, type QuotaEnv } from './yiyuQuota';
import { constantTimeEqual, type InstantChatUpstream } from './instantChat';
import { registerSpaceJob, claimSpaceJob, completeSpaceJob, cancelSpaceJob, inspectSpaceJob, listSpaceJobs, settleSpaceJob } from '../../../features/yiyu/jobs';
import { readCloudSpace, cloudList } from '../../../features/yiyu/cloudState';
export interface YiyuJobArgs {userId:string;charId:string;ownerGeneration:number;command:any}
export async function withYiyuJobs(ctx:{blockConcurrencyWhile<T>(fn:()=>Promise<T>):Promise<T>},env:QuotaEnv,upstream:InstantChatUpstream,args:YiyuJobArgs,now=Date.now()){
 if(!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(args.userId)||typeof args.charId!=='string'||!args.charId||args.charId.length>200||/[\x00-\x1f]/.test(args.charId)||!Number.isSafeInteger(args.ownerGeneration)||args.ownerGeneration<0)throw Error('空间预约身份无效');
 const result=await ctx.blockConcurrencyWhile(async()=>{try{
  const port=await ownedYiyuPort({...args,command:{operation:'inspect'}},env,upstream),scope={charId:args.charId,ownerGeneration:args.ownerGeneration},c=args.command;
  if(!c||typeof c!=='object'||Array.isArray(c))throw Error('空间预约请求无效');
  switch(c.operation){
   case 'register':return {data:await registerSpaceJob(port,scope,c.input,now)};
   case 'claim':return {data:await claimSpaceJob(port,scope,c.id,now)};
   case 'get':return {data:await inspectSpaceJob(port,scope,c.id)};
   case 'list':return {data:await listSpaceJobs(port,scope)};
   case 'cancel':return {data:await cancelSpaceJob(port,scope,c.id,now)};
   case 'complete':return {data:await completeSpaceJob(port,scope,c.id,c.action,now,c.usage)};
   case 'settle':return {data:await settleSpaceJob(port,scope,c.id,now,c.status,c.error,c.usage)};
   case 'current':{
    const root=await readCloudSpace(port,args.charId,args.ownerGeneration);if(!root)throw Error('空间尚未初始化');
    return {data:{root,contents:await cloudList(port,root,'char')}};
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
