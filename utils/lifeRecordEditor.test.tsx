// @vitest-environment jsdom
import React,{act} from 'react';
import {createRoot} from 'react-dom/client';
import {it,expect,vi} from 'vitest';
import LifeRecordEditor from '../components/lifeRecord/LifeRecordEditor';
import type {LifeRecord,BankTransaction} from '../types';
import {getLocalDateKey} from './localDate';

async function edit(item: LifeRecord|BankTransaction, change:(form:HTMLFormElement)=>void){
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
    const host=document.createElement('div');
    document.body.appendChild(host);
    const root=createRoot(host);
    const save=vi.fn().mockResolvedValue(undefined);
    const proto=HTMLDialogElement.prototype;
    const before=[proto.showModal,proto.close];
    proto.showModal=function(){this.open=true;};
    proto.close=function(){this.open=false;};
    try {
        await act(async()=>root.render(<LifeRecordEditor item={item} onSave={save} onClose={()=>{}}/>));
        const form=host.querySelector('form')!;
        change(form);
        await act(async()=>{form.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}));});
        return save.mock.calls;
    }finally{
        act(()=>root.unmount());host.remove();
        [proto.showModal,proto.close]=before;
        vi.unstubAllGlobals();
    }
}
const today=getLocalDateKey();
const record:LifeRecord={module:'med',kind:'taken',recordedBy:'user',reviewStatus:'confirmed',id:'r',date:today,timestamp:1,payload:{planId:'morning',name:'A',time:'08:00'}};
it('只更正本次打卡，改名不沿用原计划 ID',async()=>{
    const calls=await edit(record,f=>{f.querySelector<HTMLInputElement>('[name=name]')!.value='B'});
    expect(calls[0][0].payload.name).toBe('B');
    expect(calls[0][0].payload.planId).toBeUndefined();
    expect(record.payload.planId).toBe('morning');
});
it('排除周目标仍保留原项目',async()=>{
    const calls=await edit({...record,module:'exercise',kind:'session',payload:{activity:'跑步'}},f=>{f.querySelector<HTMLInputElement>('[name=count]')!.checked=false});
    expect(calls[0][0].payload).toMatchObject({activity:'跑步',countsAsWorkout:false});
});
it('无效金额和未来日期不提交', async()=>{
    expect(await edit({id:'t',category:'general',timestamp:1,dateStr:today,amount:12,note:'午餐'},f=>{f.querySelector<HTMLInputElement>('[name=amount]')!.value='-1'})).toHaveLength(0);
    expect(await edit(record,f=>{f.querySelector<HTMLInputElement>('[name=date]')!.value='2999-01-01'})).toHaveLength(0);
});

vi.mock('../context/OSContext',()=>({useOS:()=>({addToast:vi.fn(),characters:[],groups:[]})}));
vi.mock('./amsgStateSync',()=>({markAmsgStateDirtyForAll:vi.fn()}));
it('面板加载后切换药盒与锻炼，快捷打卡保留独立快照',async()=>{
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
    const {DB}=await import('./db');
    const Panel=(await import('../components/lifeRecord/LifeRecordPanel')).default;
    const host=document.createElement('div');
    document.body.appendChild(host);
    const root=createRoot(host);
    const button=(label:string)=>[...host.querySelectorAll('button')].find(b=>b.textContent?.includes(label));
    const click=async(label:string)=>act(async()=>{button(label)!.click()});
    const plan={id:'run',activity:'慢跑',duration:'20分钟'};
    try{
        await DB.saveLifeRecordSettings({id:'main',exercisePlans:[plan]});
        await act(async()=>root.render(<Panel/>));
        await vi.waitFor(()=>expect(button('药盒')).toBeTruthy());
        await click('药盒');
        expect(host.textContent).toContain('未打卡顺延');
        await click('锻炼');
        await click('盖章 · 慢跑');
        await vi.waitFor(()=>expect(button('编辑')).toBeTruthy());
        await DB.patchLifeRecordSettings({exercisePlans:[]});
        const saved=(await DB.getAllLifeRecords()).find(r=>r.payload.activity==='慢跑');
        expect(saved).toMatchObject({date:today,payload:{activity:'慢跑',duration:'20分钟'}});
        await DB.deleteLifeRecord(saved!.id);
    }finally{
        act(()=>root.unmount());host.remove();vi.unstubAllGlobals();
    }
});

it('编辑药盒计划保留同时修改的启停、顺延与原打卡，旧表单不能复活已删除计划', async () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    const { DB } = await import('./db');
    const Panel = (await import('../components/lifeRecord/LifeRecordPanel')).default;
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    const plan = { id: 'med-edit', name: '维生素D', time: '08:00', enabled: true, createdAt: Date.now() };
    const taken: LifeRecord = { id: 'med-taken', module: 'med', kind: 'taken', date: today, timestamp: Date.now(),
        payload: { planId: plan.id, name: plan.name }, recordedBy: 'user', reviewStatus: 'confirmed' };
    const button = (label: string) => [...host.querySelectorAll('button')].find(b =>
        b.getAttribute('aria-label') === label || (label === '药盒' ? b.textContent?.includes(label) : b.textContent?.trim() === label))!;
    const click = (label: string) => act(async () => button(label).click());
    const read = async () => (await DB.getAllMedPlans()).find(p => p.id === plan.id);
    try {
        await DB.saveMedPlan(plan);
        await DB.saveLifeRecord(taken);
        await act(async () => root.render(<Panel/>));
        await vi.waitFor(async () => { await act(async () => {}); expect(button('药盒')).toBeTruthy(); });
        await click('药盒');
        await click('编辑维生素D计划');
        const waitForWrite = async (expected: object) => act(async () => {
            await vi.waitFor(async () => expect(await read()).toMatchObject(expected));
        });
        await click('启用');
        await waitForWrite({ enabled: false });
        await act(async () => host.querySelector<HTMLInputElement>('[aria-label="维生素D 08:00 未打卡顺延"]')!.click());
        await waitForWrite({ carryForward: true });
        const input = host.querySelector<HTMLInputElement>('input[placeholder="药名 / 保健品"]')!;
        await act(async () => {
            Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, '维生素D3');
            input.dispatchEvent(new Event('input', { bubbles: true }));
        });
        await click('保存计划');
        await waitForWrite({ ...plan, enabled: false, carryForward: true, name: '维生素D3' });
        expect((await DB.getAllLifeRecords()).find(r => r.id === taken.id)).toEqual(taken);
        await DB.deleteMedPlan(plan.id);
        await expect(DB.updateMedPlan(plan.id, { enabled: true })).rejects.toThrow('已删除');
        expect(await read()).toBeUndefined();
    } finally {
        act(() => root.unmount());
        host.remove();
        vi.unstubAllGlobals();
        await DB.deleteMedPlan(plan.id);
        await DB.deleteLifeRecord(taken.id);
    }
});
