import {beforeEach,expect,it,vi} from 'vitest';
const h=vi.hoisted(()=>({cancel:vi.fn(),clear:vi.fn(),settle:vi.fn()}));
vi.mock('../activeMsgClient',()=>({ActiveMsgClient:{cancelTask:h.cancel,clearClientStateValue:h.clear}}));
vi.mock('../apiCallLog',()=>({cloudApiCallLogId:(id:string)=>id,settleCloudApiCall:h.settle}));
import {cancelCloudGenJob,getCloudGenJobById,isCloudGenJobDone,putCloudGenJob} from './registry';
beforeEach(()=>{localStorage.clear();vi.clearAllMocks();h.cancel.mockResolvedValue(undefined);h.clear.mockResolvedValue(undefined);putCloudGenJob({jobId:'cancel',uuid:'u',charId:'c',charName:'角色',purpose:'dream',submittedAt:Date.now(),snapshotAt:Date.now(),status:'running',context:{},notify:true});});
it('成功取消清掉登记，迟到结果被完成底账挡住',async()=>{await cancelCloudGenJob('cancel');expect(h.cancel).toHaveBeenCalledWith('u');expect(h.clear).toHaveBeenCalledOnce();expect(getCloudGenJobById('cancel')).toBeNull();expect(isCloudGenJobDone('cancel')).toBe(true);});
it('远端取消未知保留可重试失败；重试沿原编号取消，不生成新任务',async()=>{h.cancel.mockRejectedValueOnce(Error('offline'));await expect(cancelCloudGenJob('cancel')).rejects.toThrow('offline');expect(getCloudGenJobById('cancel')).toMatchObject({status:'failed',error:{code:'cancel-unconfirmed'}});expect(isCloudGenJobDone('cancel')).toBe(true);await cancelCloudGenJob('cancel');expect(h.cancel.mock.calls).toEqual([['u'],['u']]);expect(getCloudGenJobById('cancel')).toBeNull();});
