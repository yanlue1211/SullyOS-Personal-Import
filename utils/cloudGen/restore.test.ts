import {beforeEach,expect,it,vi} from 'vitest';
import {restoreCloudGenerationState} from './restore';
import {stageLocalDream,writeCloudGenPending,readCloudGenPending} from './pending';
import {putCloudGenJob} from './registry';
import {dreamSimStore} from '../dreamSimStore';
import {personaSimStore} from '../personaSimStore';
import type {CharacterProfile} from '../../types';
const char={id:'c',name:'角色',dreamLogs:[],phoneState:{simLogs:[]}} as unknown as CharacterProfile;
const script={title:'未看完的梦',scenes:[]};
beforeEach(()=>{localStorage.clear();dreamSimStore.reset();personaSimStore.reset();});
it('重开恢复待看的梦，不写梦日志；同页不重复打断',()=>{writeCloudGenPending('dream','c',{jobId:'restore-1',script});restoreCloudGenerationState([char]);expect(dreamSimStore.get()).toMatchObject({status:'ready',script});expect(char.dreamLogs).toEqual([]);dreamSimStore.reset();restoreCloudGenerationState([char]);expect(dreamSimStore.get().status).toBe('idle');expect(readCloudGenPending('dream','c')).not.toBeNull();});
it('已看完并保存的梦清掉暂存，不再播放',()=>{writeCloudGenPending('dream','c',{jobId:'done',script});restoreCloudGenerationState([{...char,dreamLogs:[{id:'dream-cloud-done'}]} as CharacterProfile]);expect(readCloudGenPending('dream','c')).toBeNull();expect(dreamSimStore.get().status).toBe('idle');});
it('已删除角色不恢复；当前演出不被其他角色打断',()=>{writeCloudGenPending('dream','deleted',{jobId:'deleted',script});restoreCloudGenerationState([char]);expect(dreamSimStore.get().status).toBe('idle');dreamSimStore.set({status:'loading',charId:'active',charName:'在看'});writeCloudGenPending('dream','c',{jobId:'other',script});restoreCloudGenerationState([char]);expect(dreamSimStore.get()).toMatchObject({status:'loading',charId:'active'});});
it('运行中的人格模拟恢复等待；已归档脚本直接恢复，不再次调用模型',()=>{putCloudGenJob({jobId:'sim1',uuid:'u',purpose:'persona-sim',charId:'c',charName:'角色',submittedAt:Date.now(),snapshotAt:Date.now(),status:'running',notify:false,context:{mode:'event',theme:'雨天'}});restoreCloudGenerationState([char]);expect(personaSimStore.get()).toMatchObject({status:'loading',mode:'event',theme:'雨天'});personaSimStore.reset();restoreCloudGenerationState([{...char,phoneState:{simLogs:[{id:'sim-sim1',script}]}} as unknown as CharacterProfile]);expect(personaSimStore.get()).toMatchObject({status:'ready',logId:'sim-sim1',script});});

it('本机成梦按角色暂存，拒绝覆盖，只有同编号保存后才清理', () => {
    const local = { archetype: 'deepsleep', fragments: [] } as const;
    const a = stageLocalDream('a', '甲', { ...local, fragments: [] })!;
    const b = stageLocalDream('b', '乙', { ...local, fragments: [] })!;
    expect(a.jobId).toMatch(/^local-/);
    expect(a.jobId).not.toBe(b.jobId);
    expect(a.script.cloudGenJobId).toBe(a.jobId);
    expect(stageLocalDream('a', '甲', { ...local, fragments: [] })).toBeNull();
    restoreCloudGenerationState([{ ...char, id: 'a', dreamLogs: [{ id: 'dream-cloud-' + b.jobId }] } as CharacterProfile]);
    expect(readCloudGenPending('dream', 'a')).toEqual(a);
    restoreCloudGenerationState([{ ...char, id: 'a', dreamLogs: [{ id: 'dream-cloud-' + a.jobId }] } as CharacterProfile]);
    expect(readCloudGenPending('dream', 'a')).toBeNull();
    expect(readCloudGenPending('dream', 'b')).toEqual(b);
});

it('存储已满时不阻止内存播放', () => {
    vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => { throw Error('quota'); } });
    try {
        expect(stageLocalDream('full', '甲', { archetype: 'deepsleep', fragments: [] })).toBeNull();
    } finally {
        vi.unstubAllGlobals();
    }
});
