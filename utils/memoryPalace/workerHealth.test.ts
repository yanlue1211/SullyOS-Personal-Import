// @vitest-environment jsdom
import { beforeEach,expect,it } from 'vitest';
import { recordWorkerContact,resetWorkerHealth,workerStalled,THREE_DAYS,cloudPlatesEnabled,setCloudPlates } from './workerHealth';
const config={workerUrl:'https://example.org/worker',userId:'a'};
beforeEach(()=>localStorage.clear());
it('按实际失败跨越三天才提示，成功就解除',()=>{
    recordWorkerContact(config,false,1);
    recordWorkerContact(config,false,THREE_DAYS);
    expect(workerStalled()).toBe(false);
    recordWorkerContact(config,false,THREE_DAYS+1);
    expect(workerStalled()).toBe(true);
    recordWorkerContact(config,true,THREE_DAYS+2);
    expect(workerStalled()).toBe(false);
});
it('切换服务、用户或停用都不继承旧告警',()=>{
    for(const change of [{enabled:false},{workerUrl:'https://other.test'},{userId:'b'}]) {
        recordWorkerContact(config,false,1);
        recordWorkerContact(config,false,THREE_DAYS+1);
        expect(workerStalled()).toBe(true);
        resetWorkerHealth({...config,...change});
        expect(workerStalled()).toBe(false);
    }
});
it('本机默认，连接正常和开启主动消息不会自行开启云端整理',()=>{
    recordWorkerContact({...config,enabled:true},true);
    expect(cloudPlatesEnabled()).toBe(false);
    setCloudPlates(true);expect(cloudPlatesEnabled()).toBe(true);
    setCloudPlates(false);expect(cloudPlatesEnabled()).toBe(false);
});
