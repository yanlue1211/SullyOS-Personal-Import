import {readCloudGenPending} from './pending';
import {CloudGenerationPending} from './types';
import {cloudApiCallLogId,recordCloudApiCall,settleCloudApiCall} from '../apiCallLog';
import {CLOUD_GEN_KIND,CLOUD_GEN_NAMESPACE,CLOUD_GEN_PURPOSE_META_KEY,buildCloudGenJobInput,cloudGenJobKey} from '../amsgCloudGenJob';
import { isWorkerReachableUrl } from '../amsgToolPack';
import {buildCharGenCredRow} from '../amsgLlmCredentials';
import {clampClaudeTemperature,modelRejectsSamplingParams,stripSamplingParams} from '../samplingParamCompat';
import {getCloudGenJob,getCloudGenJobById,putCloudGenJob,markCloudGenJobDone,removeCloudGenJob,updateCloudGenJob,sweepStaleCloudGenJobs} from './registry';
import {getCloudGenFeatureSwitches} from './settings';
import {type CloudGenSubmitInput,type CloudGenSubmitOutcome,type CloudGenLocalReason,CLOUD_GEN_PURPOSE_META} from './types';

export const buildCloudGenRequestParams=(model:string,params:CloudGenSubmitInput['params'])=>{
    const body:Record<string,any>={...params,model};clampClaudeTemperature(body);if(modelRejectsSamplingParams(model))stripSamplingParams(body);
    const {model:_model,messages:_messages,stream:_stream,temperature,max_tokens,...extra}=body;
    return{...(typeof temperature==='number'?{temperature}:{}),...(typeof max_tokens==='number'&&max_tokens>0?{maxTokens:max_tokens}:{}),...(Object.keys(extra).length?{extraBody:extra}:{})};
};
const submitting=new Map<string,string>();
export async function trySubmitCloudGeneration(input:CloudGenSubmitInput):Promise<CloudGenSubmitOutcome>{
    const {char,purpose}=input,key=char.id+'#'+purpose;
    const pending=purpose==='dream'?readCloudGenPending<{jobId:string}>('dream',char.id):null;
    if(pending)throw new CloudGenerationPending(pending.jobId);
    const inFlight=submitting.get(key);if(inFlight)return{route:'busy',jobId:inFlight};
    const jobId=crypto.randomUUID(),uuid=crypto.randomUUID();submitting.set(key,jobId);
    const local=(reason:CloudGenLocalReason):CloudGenSubmitOutcome=>({route:'local',reason});
    try{
        const existing=getCloudGenJob(char.id,purpose);if(existing?.status==='running')return{route:'busy',jobId:existing.jobId};
        const credRow=buildCharGenCredRow(char.id,purpose,input.api);if(!credRow)return local('no-credentials');
        if(!await(await import('../amsg2ToolBridge')).isAmsg2GlobalReady())return local('amsg2-off');
        const switches=await getCloudGenFeatureSwitches(purpose);if(!switches.enabled)return local('feature-off');
        // 用最终模型地址判断。保留已有任务的 busy 分支，避免本地重复执行。
        if (!isWorkerReachableUrl(credRow.value.apiUrl)) return local('api-unreachable');
        if(!input.messages.length||!input.messages.every(m=>['system','user','assistant'].includes(m.role)&&typeof m.content==='string'))return local('unsupported-content');
        const {ActiveMsgClient,mayHaveCreatedBackgroundJob,resolveChatMessagesForUpload}=await import('../activeMsgClient');
        const support=await ActiveMsgClient.probeCloudGenSupportDetailed(purpose);if(support!=='supported')return local(support==='unknown'?'worker-unreachable':'worker-unsupported');
        // Keep SDK3's durable background queue; do not change its task enum or database schema.
        // A paused/unknown cron cannot promise completion, so no cloud job is submitted then.
        const cron=await ActiveMsgClient.getCronTriggerState({timeoutMs:5000});if(!cron?.supported||cron.enabled!==true)return local('feature-off');
        await sweepStaleCloudGenJobs();
        const previous=getCloudGenJob(char.id,purpose);if(previous?.status==='running')return{route:'busy',jobId:previous.jobId};
        const request=buildCloudGenRequestParams(input.api.model,input.params);if(request.extraBody)return local('unsupported-content');
        const messages=await resolveChatMessagesForUpload(input.messages) as Array<{role:'system'|'user'|'assistant';content:string}>;
        const now=Date.now(),notify=switches.notify?(input.notifyCopy??{title:char.name,body:`${CLOUD_GEN_PURPOSE_META[purpose].label}生成好了`}):null;
        putCloudGenJob({jobId,uuid,purpose,charId:char.id,charName:char.name,submittedAt:now,snapshotAt:input.snapshotAt??now,status:'running',notify:!!notify,context:input.context});
        // No durable registration means no paid cloud submission.
        if(!getCloudGenJobById(jobId))throw new Error('本机生成任务登记失败，请检查存储后重试');
        const logId=cloudApiCallLogId(jobId);recordCloudApiCall({id:logId,route:'cloud-generation',baseUrl:input.api.baseUrl,model:input.api.model,messages,meta:input.apiMeta});
        try{
            const result=await ActiveMsgClient.scheduleBackgroundJob({kind:CLOUD_GEN_KIND,charId:char.id,charName:char.name,namespace:CLOUD_GEN_NAMESPACE,uuid,
                jobKey:cloudGenJobKey(jobId),jobId,jobInput:buildCloudGenJobInput({jobId,purpose,charId:char.id,charName:char.name,messages,notify}),credRow,
                forceCredUpload:true,metadata:{[CLOUD_GEN_PURPOSE_META_KEY]:purpose},...request});
            if(!result?.uuid)throw new Error('后台未返回任务编号');
            updateCloudGenJob(jobId,{uuid:result.uuid,acceptedAt:Date.now()});
            return{route:'cloud',jobId};
        }catch(error){
            if(mayHaveCreatedBackgroundJob(error)){updateCloudGenJob(jobId,{submissionUnconfirmed:true});return{route:'cloud',jobId};} // never generate a second paid copy
            removeCloudGenJob(jobId);markCloudGenJobDone(jobId);settleCloudApiCall({id:logId,ok:false});
            throw error; // explicit cloud failure never switches API or silently retries locally
        }
    }finally{submitting.delete(key);}
}
