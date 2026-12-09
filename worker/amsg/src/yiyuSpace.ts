import { constantTimeEqual, type InstantChatUpstream } from './instantChat';
import { ownedYiyuPort, readYiyuBody, type QuotaEnv } from './yiyuQuota';
import { applyQuota } from '../../../features/yiyu/quota';
import { initializeCloudSpace, readCloudSpace, cloudList, cloudItem, applyCloudAction, configureCloudSpace, cloudEvents,
  type CloudSpaceRoot, type CloudSpacePort } from '../../../features/yiyu/cloudState';
export interface YiyuSpaceArgs {userId:string;charId:string;ownerGeneration:number;command:any}
/** Caller holds the same DO lock as quota reservations. Never recursively RPC
 * to the same DO from inside this callback: applyQuota uses the same owned port. */
export async function withYiyuSpace(ctx:{blockConcurrencyWhile<T>(fn:()=>Promise<T>):Promise<T>},env:QuotaEnv,
  upstream:InstantChatUpstream,args:YiyuSpaceArgs,now=Date.now()){
  if(!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(args.userId)||!args.charId||args.charId.length>200||
     /[\x00-\x1f]/.test(args.charId)||!Number.isSafeInteger(args.ownerGeneration)||args.ownerGeneration<0)throw Error('云端空间身份无效');
  const outcome=await ctx.blockConcurrencyWhile(async()=>{try{
    const port=await ownedYiyuPort({...args,command:{operation:'inspect'}},env,upstream),c=args.command;
    if(!c||typeof c!=='object'||Array.isArray(c))throw Error('云端空间请求无效');
    if(c.operation==='initialize'){
      // First-use only. This endpoint cannot import/overwrite a nonempty local
      // or cloud space; migration has to be staged separately before activation.
      if(c.emptyLocal!==true)throw Error('非空本机空间必须先完成逐页导入，不能用空云端覆盖');
      const root=await initializeCloudSpace(port,{...c.settings,charId:args.charId,ownerGeneration:args.ownerGeneration});
      return {data:{root}};
    }
    const root=await readCloudSpace(port,args.charId,args.ownerGeneration);
    if(!root)throw Error('云端空间尚未初始化');
    if(c.operation==='read')return {data:{root}};
    if(c.operation==='list')return {data:await cloudList(port,root,c.actor==='char'?'char':'user',c.options)};
    if(c.operation==='item'){
      if(typeof c.id!=='string'||c.id.length>1000)throw Error('空间内容编号无效');
      return {data:await cloudItem(port,root,c.id,c.actor==='char'?'char':'user')};
    }
    if(c.operation==='events')return {data:await cloudEvents(port,root,c.after)};
    if(c.operation==='configure')return {data:{root:await configureCloudSpace(port,args.charId,args.ownerGeneration,c.expectedRevision,c.settings)}};
    if(c.operation!=='apply'||!['user','char'].includes(c.actor))throw Error('云端空间操作无效');
    const actions:CloudSpacePort={...port,reserveActivity:async(id,fingerprint,generation)=>{
      const quota:any=await applyQuota(port,args.ownerGeneration,{operation:'reserve',id,fingerprint,generation,kind:'activity'},now);
      if(quota.receipt.status!=='reserved')throw Error('活动额度回执已终止，不能重复执行');
      return {day:quota.day};
    }};
    const result=await applyCloudAction(actions,{charId:args.charId,ownerGeneration:args.ownerGeneration,generation:c.generation,
      actor:c.actor,id:c.id,input:c.action,at:now});
    let quotaSettled=true;
    if(result.actor==='char'&&result.quotaDay){try{
      await applyQuota(port,args.ownerGeneration,{operation:'settle',id:result.quotaId||result.op,fingerprint:result.quotaFingerprint||result.fingerprint,
        generation:result.generation,kind:'activity',status:'success',day:result.quotaDay},now);
    }catch{quotaSettled=false;}}
    // A failed post-commit usage acknowledgement must not turn a completed
    // action into a false failure. Retrying the same operation only replays it.
    return {data:{...result,quotaSettled}};
  }catch(error){return {error:error instanceof Error?error.message:'云端空间未确认'}}});
  if('error' in outcome)throw Error(outcome.error);return outcome.data;
}
export async function handleYiyuSpace(request:Request,env:QuotaEnv,json:(status:number,body:unknown)=>Response){
  if(request.method!=='POST')return json(405,{success:false,error:{message:'POST required'}});
  const token=env.AMSG_SERVER_TOKEN?.trim();
  if(!token||!await constantTimeEqual(request.headers.get('X-Client-Token')||'',token))return json(401,{success:false,error:{message:'云端一隅需要有效共享密钥'}});
  const userId=request.headers.get('X-User-Id')||'';
  if(!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(userId))return json(400,{success:false,error:{message:'用户编号无效'}});
  if(!env.INSTANT_TICK)return json(503,{success:false,error:{message:'一隅云端通道尚未就绪'}});
  try{
    const body=await readYiyuBody(request,512000);
    if(typeof body?.charId!=='string'||!body.charId||body.charId.length>200||!Number.isSafeInteger(body.ownerGeneration)||body.ownerGeneration<0)throw Error('云端空间身份无效');
    const stub=env.INSTANT_TICK.get(env.INSTANT_TICK.idFromName('yiyu-quota:'+JSON.stringify([userId,body.charId])));
    return json(200,{success:true,data:await stub.yiyuSpace({userId,charId:body.charId,ownerGeneration:body.ownerGeneration,command:body.command})});
  }catch(error){return json(409,{success:false,error:{message:error instanceof Error?error.message:'云端空间未提交'}});}
}
