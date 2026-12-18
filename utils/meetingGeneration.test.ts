import {it,expect,vi} from 'vitest';
import {MeetingGeneration,MeetingStoppedError,acceptMeetingReply} from './meetingGeneration';
it('停止后即使中转迟到也不写入，重复点击不重发',async()=>{
 const g=new MeetingGeneration('见面');
 let resolve!:(v:string)=>void;
 const request=vi.fn(()=>new Promise<string>(ok=>resolve=ok));
 const save=vi.fn();
 const result=acceptMeetingReply(g,request).then(save);
 expect(g.stop('停止')).toBe(true);
 expect(g.stop('停止')).toBe(false);
 await expect(result).rejects.toBeInstanceOf(MeetingStoppedError);
 resolve('迟到');await Promise.resolve();
 expect(save).not.toHaveBeenCalled();
 expect(request).toHaveBeenCalledOnce();
});
it('退出后准备工作完成也不发请求',async()=>{
 const g=new MeetingGeneration('剧情');g.stop('退出');
 const request=vi.fn(async()=>'迟到');
 await expect(acceptMeetingReply(g,request)).rejects.toBeInstanceOf(MeetingStoppedError);
 expect(request).not.toHaveBeenCalled();
});
it('写入阶段不再中断，网关超时仍报告原始错误',async()=>{
 const g=new MeetingGeneration('重随');
 expect(await acceptMeetingReply(g,async()=>'成功')).toBe('成功');
 expect(g.stop('停止')).toBe(false);
 const error=new DOMException('timeout','AbortError');
 await expect(acceptMeetingReply(new MeetingGeneration('剧情'),async()=>{throw error})).rejects.toBe(error);
});
