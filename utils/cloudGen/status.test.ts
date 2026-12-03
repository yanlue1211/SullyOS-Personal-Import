import {expect,it} from 'vitest';
import {pickCloudGenPill} from '../../components/os/CloudGenIndicator';
import {cloudGenSheetCopy} from '../../components/os/CloudGenSheet';
import type {CloudGenJobRecord} from './types';
const job={jobId:'j',uuid:'u',purpose:'schedule',charId:'c',charName:'角色',status:'running',submittedAt:1,snapshotAt:1,notify:true,context:{}} as CloudGenJobRecord;
it('上传尚未结束不承诺已交后台',()=>{expect(pickCloudGenPill([job],()=>false)).toBeNull();});
it('受理不明保留可点取消的警示，不受不再提醒隐藏',()=>{expect(pickCloudGenPill([{...job,submissionUnconfirmed:true}],()=>true)).toMatchObject({kind:'running',uncertain:true,label:'后台受理未确认 · 日程'});const copy=cloudGenSheetCopy(true,false);expect(copy).toContain('请勿重复生成');expect(copy).not.toContain('退出应用');expect(copy).not.toContain('生成完毕会弹出消息通知');});
it('确认后沿原提示和通知权限说明',()=>{expect(pickCloudGenPill([{...job,acceptedAt:2}],()=>false)).toMatchObject({kind:'running',label:'云端生成 · 日程'});expect(cloudGenSheetCopy(false)).not.toContain('会弹出消息通知');});
