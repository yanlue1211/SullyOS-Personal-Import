import {expect, it, vi} from 'vitest';
import {arrangeRound} from './arrangeRound';
import {parseMemberDraft} from './orchestrate';
import {dispatchMemberActions} from './dispatch';
import {DB} from '../db';

const input = {
    groupName:'群',userName:'我',nameOf:(id:string)=>id, signal:new AbortController().signal,
    drafts:['a','b'].map(id=>parseMemberDraft({charId:id,name:id,letter:id.toUpperCase()},
        {skipped:false,content:id+'说话'+(id==='a'?'\n[[PRIVATE: 私聊内容]]':'')}, id==='b')),
    npcs:[],history:[],notice:vi.fn(),
};
it('编排仅传公开草稿，点名不重复，保留截断和私聊',async()=>{
    const request=vi.fn().mockResolvedValueOnce(JSON.stringify({timeline:['B1','A1',{npc:'npc_fake',content:'冒充'}],
        callbacks:[{member:'B',reason:'被问'},{member:'B',reason:'重复'}]})).mockResolvedValue('[[SKIP]]');
    const actions=await arrangeRound({...input,request});
    expect(request).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(request.mock.calls)).not.toContain('私聊内容');
    expect(actions[0]).toMatchObject({charId:'b',truncated:true});
    expect(actions.map(a=>a.charId)).toEqual(['b','a','a']);
});
it('排序失败回退，不重抽；取消后不再请求',async()=>{
    const request=vi.fn().mockRejectedValue(Error());
    const actions=await arrangeRound({...input,request});
    expect(actions.map(a=>a.charId)).toEqual(['a','a','b']);
    const controller=new AbortController();
    controller.abort();
    await expect(arrangeRound({...input,request,signal:controller.signal})).rejects.toThrow();
    expect(request).toHaveBeenCalledTimes(1);
});
it('只接收手动在场群友的公开文字',async()=>{
    const save=vi.spyOn(DB,'saveMessage').mockResolvedValue(1);
    try {
        await dispatchMemberActions(['npc_fake','npc_a','npc_old'].map(charId=>({charId,content:'早[[PRIVATE: 私聊]][[GRAB_PACKET]]'})),
            {groupId:'g',memberIds:[],characters:[],emojis:[],categories:[],userName:'我',refresh:async()=>{},addToast:()=>{},
             npcs:[{id:'npc_a'},{id:'npc_old',removedAt:1}]});
        expect(save).toHaveBeenCalledTimes(1);
        expect(save.mock.calls[0][0]).toMatchObject({charId:'npc_a',content:'早',groupId:'g'});
    } finally {save.mockRestore();}
});
