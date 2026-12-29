import { beforeEach, expect, it, vi } from 'vitest';
import { collectActorNotes, type TheaterCtx } from './theater';
import { hasActorReview, parseActorsBatch } from './prompts';
import type { VRScript } from '../../types';

const request = vi.hoisted(() => vi.fn());
vi.mock('../safeApi', () => ({ safeFetchJson: request }));
vi.mock('../db', () => ({ DB: { getRecentMessagesByCharId: async () => [] } }));
vi.mock('../chatRequestPayload', () => ({ buildChatRequestPayload: async () => ({systemPrompt:'角色', cleanedApiMessages:[]}) }));
const cast = ['小白','小灰','临演'].map((actorName,i) => ({actorName, actorId:'a'+i, roleName:'角色'+i, isNpc:i===2}));
const ctx = {characters:cast.slice(0,2).map(a=>({id:a.actorId,name:a.actorName,systemPrompt:'演员'})),userProfile:{},groups:[],emojis:[],categories:[]} as unknown as TheaterCtx;
const script = {title:'冬夜', logline:'开场',body:'雪', roles:[]} as unknown as VRScript;
const api = {baseUrl:'https://example.invalid',apiKey:'test',model:'test'};
const reply = (content:string) => ({choices:[{message:{content}}]});
beforeEach(() => request.mockReset());

it('只把有正文的意见、台词或旧版修改当作读完', () => {
    expect(hasActorReview('<意见>  </意见>')).toBe(false);
    expect(hasActorReview('<修改>改一句</修改>')).toBe(true);
    expect(Object.keys(parseActorsBatch('<演员 名="甲"><态度>配合</态度></演员>'))).toEqual([]);
});
it('批量漏人后只提交缺少的演员，保留已收的意见和顺序', async () => {
    request.mockResolvedValueOnce(reply('<演员 名="小白"><意见>增加一幕</意见></演员>'));
    const first = await collectActorNotes(script,cast,'two-call',ctx,api);
    expect(first[1].failed).toBe(true);
    expect(request).toHaveBeenCalledTimes(1);
    request.mockResolvedValueOnce(reply('<演员 名="小灰"><台词>下雪了</台词></演员>'));
    const again = await collectActorNotes(script,cast,'two-call',ctx,api,first);
    expect(request.mock.calls[1][1].body).not.toContain('小白');
    expect(request.mock.calls[1][1].body).toContain('小灰');
    expect(again[0]).toBe(first[0]);
    expect(again[1].lines).toBe('下雪了');
    expect(again[2].actorName).toBe('临演');
    await collectActorNotes(script,cast,'two-call',ctx,api,again);
    expect(request).toHaveBeenCalledTimes(2);
});
it('逐角色失败不触发自动重试，手动补读一次仅请求缺少的角色', async () => {
    request.mockResolvedValueOnce(reply('<意见>不改</意见>')).mockRejectedValueOnce(new Error('离线'));
    const first = await collectActorNotes(script,cast,'per-role',ctx,api);
    expect(request).toHaveBeenCalledTimes(2);
    expect(first[1].failed).toBe(true);
    request.mockResolvedValueOnce(reply('<意见>可以</意见>'));
    const second = await collectActorNotes(script,cast,'per-role',ctx,api,first);
    expect(request).toHaveBeenCalledTimes(3);
    expect(second[0]).toBe(first[0]);
    expect(second[1].note).toBe('可以');
});
