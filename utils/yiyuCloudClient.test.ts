import { beforeEach, expect, it, vi } from 'vitest';
const h=vi.hoisted(()=>({config:{userId:'00000000-0000-4000-8000-000000000001',workerUrl:'https://worker.invalid',serverToken:'fixture-secret',enabled:true}}));
vi.mock('./activeMsgStore',()=>({ActiveMsgStore:{ensureUserId:async()=>h.config.userId,getGlobalConfig:async()=>({...h.config})}}));
import { ActiveMsgClient } from './activeMsgClient';
import { rememberCloudOwnerGeneration, invalidateCloudOwnerWrites } from './amsgCloudOwnerGeneration';
beforeEach(()=>{localStorage.clear();h.config={userId:'00000000-0000-4000-8000-000000000001',workerUrl:'https://worker.invalid',serverToken:'fixture-secret',enabled:true};vi.restoreAllMocks();});
it('space, job and quota use one frozen connection and actual saved owner generation without an extra handshake',async()=>{
 rememberCloudOwnerGeneration(h.config,{type:'character',id:'a'},3);
 const fetch=vi.spyOn(globalThis,'fetch').mockResolvedValue(Response.json({success:true,data:{confirmed:true}}));
 const session=await ActiveMsgClient.yiyuCloudSession('a');expect(session.ownerGeneration).toBe(3);expect(session.sourceId).toMatch(/^[a-f0-9]{64}$/);
 expect(await session.request('job',{operation:'list'})).toEqual({confirmed:true});expect(fetch).toHaveBeenCalledTimes(1);
 const [url,options]=fetch.mock.calls[0];expect(String(url)).toBe('https://worker.invalid/yiyu-job');expect(new Headers(options?.headers).get('X-Client-Token')).toBe('fixture-secret');
 expect(JSON.parse(String(options?.body))).toEqual({charId:'a',ownerGeneration:3,command:{operation:'list'}});
});
it('unsupported or failed server responses reject once, without a local or main API fallback',async()=>{
 const fetch=vi.spyOn(globalThis,'fetch').mockResolvedValue(Response.json({success:false,error:{message:'旧Worker没有接口'}},{status:404}));
 const session=await ActiveMsgClient.yiyuCloudSession('a');await expect(session.request('quota',{operation:'inspect'})).rejects.toThrow('旧Worker');expect(fetch).toHaveBeenCalledTimes(1);
});
it('connection changes, owner retirement, or disabling during a request reject its stale result',async()=>{
 const fetch=vi.spyOn(globalThis,'fetch').mockImplementation(async()=>{h.config.userId='00000000-0000-4000-8000-000000000002';return Response.json({success:true,data:{}});});
 const session=await ActiveMsgClient.yiyuCloudSession('a');await expect(session.request('space',{operation:'events',after:0})).rejects.toThrow('连接或角色代次');
 fetch.mockResolvedValue(Response.json({success:true,data:{}}));const retired=await ActiveMsgClient.yiyuCloudSession('a');invalidateCloudOwnerWrites({type:'character',id:'a'});
 await expect(retired.request('space',{operation:'read'})).rejects.toThrow('使用状态');
 const disabled=await ActiveMsgClient.yiyuCloudSession('a');h.config.enabled=false;await expect(disabled.request('space',{operation:'read'})).rejects.toThrow('连接或角色代次');
});
