// @vitest-environment jsdom
import {beforeEach,expect,it,vi} from 'vitest';
const h=vi.hoisted(()=>({char:vi.fn(),existing:vi.fn(),date:vi.fn(),land:vi.fn()}));
vi.mock('../db',()=>({DB:{getCharacter:h.char}}));
vi.mock('../dailySchedule',()=>({getDailyScheduleForChar:h.existing}));
vi.mock('../scheduleTime',()=>({getScheduleDateKey:h.date}));
vi.mock('../scheduleGenerator',()=>({isScheduleFeatureOn:(c:any)=>c.scheduleFeatureEnabled!==false,landDailyScheduleResponse:h.land}));
import {lander} from './landers/schedule';
const record=()=>({jobId:'j',uuid:'u',charId:'c',charName:'角色',purpose:'schedule' as const,status:'running' as const,submittedAt:100,snapshotAt:100,notify:false,context:{date:'2026-12-03',requestedAt:100,force:false}});
const info={jobId:'j',charId:'c',purpose:'schedule' as const};
const response={choices:[{message:{role:'assistant' as const,content:'{}'},finish_reason:'stop'}]};
beforeEach(()=>{vi.clearAllMocks();h.char.mockResolvedValue({id:'c'});h.existing.mockResolvedValue(null);h.date.mockReturnValue('2026-12-03');h.land.mockResolvedValue({charId:'c',date:'2026-12-03',slots:[]});});
it('成功落库后广播精确角色与日程',async()=>{const listener=vi.fn();window.addEventListener('cloud-schedule-landed',listener);try{expect(await lander.land(response,record(),info)).toBe('landed');expect(listener.mock.calls[0][0].detail).toMatchObject({charId:'c',schedule:{date:'2026-12-03'}});}finally{window.removeEventListener('cloud-schedule-landed',listener);}});
it.each(['deleted','disabled','next-day','newer'])('失效日程%s不覆盖当前存档',async kind=>{if(kind==='deleted')h.char.mockResolvedValue(null);if(kind==='disabled')h.char.mockResolvedValue({id:'c',scheduleFeatureEnabled:false});if(kind==='next-day')h.date.mockReturnValue('2026-12-04');if(kind==='newer')h.existing.mockResolvedValue({generatedAt:200});expect(await lander.land(response,record(),info)).toBe('discarded');expect(h.land).not.toHaveBeenCalled();});
it('格式不合格按失败收尾而非成功',async()=>{h.land.mockResolvedValue(null);expect(await lander.land(response,record(),info)).toMatchObject({failed:{code:'invalid-output'}});});
it('手动重排仍不能盖掉提交之后生成的新日程',async()=>{h.existing.mockResolvedValue({generatedAt:200});const r=record();r.context.force=true;expect(await lander.land(response,r,info)).toBe('discarded');expect(h.land).not.toHaveBeenCalled();});
