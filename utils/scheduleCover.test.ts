import {it,expect} from 'vitest';
import {DB,openDB} from './db';
import {prepareScheduleWrite} from './scheduleCover';
import type {DailySchedule} from '../types';
const schedule=(charId:string,date:string,coverImage?:string):DailySchedule=>({id:charId+'_'+date,charId,date,coverImage,slots:[],generatedAt:1});
it('新日程沿用同一头图令牌，排除前缀相同的其他角色，删除后不复活',async()=>{
 const id='schedule-a';
 await DB.saveDailySchedule(schedule(id,'2026-12-11','data:image/png;base64,iVBORw0KGgo='));
 const ref=await DB.getScheduleCoverImage(id);
 expect(ref).toMatch(/^blobref:/);
 await DB.saveDailySchedule(schedule(id+'_z','2026-12-13','other'));
 await DB.saveDailySchedule(schedule(id,'2026-12-12'));
 expect((await DB.getDailySchedule(id,'2026-12-12'))?.coverImage).toBe(ref);
 await DB.saveDailySchedule(schedule(id,'2026-12-13',''));
 await DB.saveDailySchedule(schedule(id,'2026-12-14'));
 expect(await DB.getScheduleCoverImage(id)).toBeNull();
 expect((await DB.getDailySchedule(id,'2026-12-14'))?.coverImage).toBe('');
});
it('准备后再换图，合并事务以最新封面为准',async()=>{
 const db=await openDB(),id='late-cover';
 await DB.saveDailySchedule(schedule(id,'2026-12-11','old'));
 const put=await prepareScheduleWrite(db,schedule(id,'2026-12-12'));
 await DB.saveDailySchedule(schedule(id,'2026-12-11','new'));
 const tx=db.transaction('daily_schedule','readwrite');
 put(tx.objectStore('daily_schedule'));
 await new Promise((ok,no)=>{tx.oncomplete=ok;tx.onabort=no;});
 expect((await DB.getDailySchedule(id,'2026-12-12'))?.coverImage).toBe('new');
});
