import {expect,it} from 'vitest';
import {dateSessionOverrides,resolveDateSessionCharacter,dateSessionDefaultPatch} from './dateSessionOverrides';
import {buildCloudArrivalOpeningGuide} from './datePrompts';
import type {CharacterProfile} from '../types';
const base={id:'c',name:'角色',dateStyleConfig:{extra:'长期补充最新版本',minReplyChars:999,style:'plain'},apiConfig:{model:'dialogue-only'}} as CharacterProfile;
it('旧暂离补充不覆盖角色最新补充，体验字段仍生效，旧背景覆盖不再压住角色设置',()=>{
 const session={dateStyleConfig:{extra:'过期临时补充',tone:'daily_warm' as const},dateBackground:'scene-background'};
 const result=resolveDateSessionCharacter(base,session);
 expect(result.dateStyleConfig).toEqual({...base.dateStyleConfig,tone:'daily_warm'});
 expect(result.dateBackground).toBe(base.dateBackground);
 expect(result.apiConfig).toBe(base.apiConfig);
 expect(session.dateStyleConfig.extra).toBe('过期临时补充');
 expect(dateSessionOverrides({dateStyleConfig:{extra:'obsolete'}})).toEqual({});
});
it('保存本场默认保留最新长期补充，明确清空后不会从旧快照复活',()=>{
 const options={dateStyleConfig:{extra:'旧补充',tone:'daily_warm' as const}};
 expect(dateSessionDefaultPatch(base,options)).toEqual({dateStyleConfig:{...base.dateStyleConfig,tone:'daily_warm'}});
 const cleared={...base,dateStyleConfig:{...base.dateStyleConfig,extra:''}};
 expect(resolveDateSessionCharacter(cleared,options).dateStyleConfig?.extra).toBe('');
 expect(dateSessionDefaultPatch(cleared,options).dateStyleConfig?.extra).toBe('');
});
it('后台来访指南读取角色长期补充，仍独立于每轮字数与行动建议',()=>{
 const effective=resolveDateSessionCharacter(base,{dateStyleConfig:{extra:'过期临时补充',actionChoicesEnabled:true}});
 const guide=buildCloudArrivalOpeningGuide(effective,{name:'用户'} as any);
 expect(guide).toContain('长期补充最新版本');
 expect(guide).not.toContain('过期临时补充');
 expect(guide).not.toContain('999');
 expect(guide).not.toContain('ACTIONS');
 expect(guide).toContain('120–220');
});
