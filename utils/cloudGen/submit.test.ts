import {beforeEach,expect,it,vi} from 'vitest';
const h=vi.hoisted(()=>({ready:vi.fn(),switches:vi.fn(),probe:vi.fn(),cron:vi.fn(),schedule:vi.fn(),log:vi.fn(),settle:vi.fn()}));
vi.mock('../amsg2ToolBridge',()=>({isAmsg2GlobalReady:h.ready}));
vi.mock('./settings',()=>({getCloudGenFeatureSwitches:h.switches}));
vi.mock('../apiCallLog',()=>({cloudApiCallLogId:(id:string)=>id,recordCloudApiCall:h.log,settleCloudApiCall:h.settle}));
vi.mock('../activeMsgClient',()=>({ActiveMsgClient:{probeCloudGenSupportDetailed:h.probe,getCronTriggerState:h.cron,scheduleBackgroundJob:h.schedule},resolveChatMessagesForUpload:async(m:unknown)=>m,mayHaveCreatedBackgroundJob:(e:any)=>e?.uncertain===true}));
import {trySubmitCloudGeneration} from './submit';
import {listCloudGenJobs} from './registry';
const input=()=>({purpose:'schedule' as const,char:{id:'c',name:'角色'},api:{baseUrl:'https://example.com/v1',apiKey:'test',model:'test'},messages:[{role:'user',content:'原始提示词'}],params:{temperature:.85,max_tokens:8000},context:{date:'2026-12-03'},apiMeta:{appName:'日程系统'}});
beforeEach(()=>{localStorage.clear();vi.clearAllMocks();h.ready.mockResolvedValue(true);h.switches.mockResolvedValue({enabled:true,notify:true});h.probe.mockResolvedValue('supported');h.cron.mockResolvedValue({supported:true,enabled:true});h.schedule.mockImplementation(async args=>({uuid:args.uuid}));});
it('登记后提交原提示词、专用凭据，成功才记录受理时间',async()=>{
 h.schedule.mockImplementation(async args=>{expect(listCloudGenJobs()).toHaveLength(1);expect(args).toMatchObject({kind:'cloud-gen',forceCredUpload:true,temperature:.85,maxTokens:8000});expect(JSON.stringify(args.jobInput)).toContain('原始提示词');return{uuid:args.uuid};});
 expect(await trySubmitCloudGeneration(input())).toMatchObject({route:'cloud'});
 expect(listCloudGenJobs()[0].acceptedAt).toBeTypeOf('number');
});
it.each(['unknown','unsupported'])('未确认支持%s不创建后台任务',async support=>{h.probe.mockResolvedValue(support);expect(await trySubmitCloudGeneration(input())).toMatchObject({route:'local'});expect(h.schedule).not.toHaveBeenCalled();});
it('cron暂停不提交',async()=>{h.cron.mockResolvedValue({supported:true,enabled:false});expect(await trySubmitCloudGeneration(input())).toMatchObject({route:'local'});expect(h.schedule).not.toHaveBeenCalled();});
it('云端明确拒绝向上报错，清登记且不静默本地重试',async()=>{h.schedule.mockRejectedValue(Error('403'));await expect(trySubmitCloudGeneration(input())).rejects.toThrow('403');expect(listCloudGenJobs()).toEqual([]);expect(h.settle).toHaveBeenCalledWith(expect.objectContaining({ok:false}));});
it('受理答复丢失保留原任务，下一次不再提交',async()=>{h.schedule.mockRejectedValue(Object.assign(Error('timeout'),{uncertain:true}));const first=await trySubmitCloudGeneration(input());expect(first).toMatchObject({route:'cloud'});expect(listCloudGenJobs()[0].acceptedAt).toBeUndefined();expect(listCloudGenJobs()[0].submissionUnconfirmed).toBe(true);expect(await trySubmitCloudGeneration(input())).toMatchObject({route:'busy',jobId:(first as any).jobId});expect(h.schedule).toHaveBeenCalledOnce();});
it('并发点击只提交一次',async()=>{const outcomes=await Promise.all([trySubmitCloudGeneration(input()),trySubmitCloudGeneration(input())]);expect(outcomes.map(r=>r.route).sort()).toEqual(['busy','cloud']);expect(h.schedule).toHaveBeenCalledOnce();});
it('功能关闭不触碰云端',async()=>{h.switches.mockResolvedValue({enabled:false});expect(await trySubmitCloudGeneration(input())).toMatchObject({route:'local'});expect(h.probe).not.toHaveBeenCalled();});


it.each([
    'http://localhost:11434/v1', 'http://127.0.0.1:1234/v1', 'http://[::1]:8000',
    'http://192.168.1.8:8000/v1', 'http://nas.local/v1', 'http://172.16.1.4/v1', 'http://10.1.2.3',
])('局域网或本机模型 %s 不探测 Worker、不提交凭据或登记任务', async baseUrl => {
    const request = input();
    request.api.baseUrl = baseUrl;
    expect(await trySubmitCloudGeneration(request)).toEqual({ route: 'local', reason: 'api-unreachable' });
    expect(h.probe).not.toHaveBeenCalled();
    expect(h.cron).not.toHaveBeenCalled();
    expect(h.schedule).not.toHaveBeenCalled();
    expect(h.log).not.toHaveBeenCalled();
    expect(listCloudGenJobs()).toEqual([]);
});

it('已受理任务切到本机模型后保持等待，不能并行生成第二份', async () => {
    const first = await trySubmitCloudGeneration(input());
    expect(first.route).toBe('cloud');
    const request = input();
    request.api.baseUrl = 'http://localhost:1234';
    expect(await trySubmitCloudGeneration(request)).toMatchObject({ route: 'busy' });
    expect(h.schedule).toHaveBeenCalledOnce();
});
