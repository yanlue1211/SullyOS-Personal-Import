import { expect,it,vi } from 'vitest';
import { localMember,snapshotMember } from './memberRecall';
import { buildMemberTimeline } from './timeline';
import { reconcileGroupWindow } from './renderWindow';
import { injectMemoryPalace } from '../memoryPalace/pipeline';
import { loadCharacterContextMessages } from '../chatContextRange';

vi.mock('../memoryPalace/pipeline',()=>({injectMemoryPalace:vi.fn()}));
vi.mock('../chatContextRange',()=>({loadCharacterContextMessages:vi.fn()}));
vi.mock('../memoryPalace/db',()=>({MemoryNodeDB:{getByCharId:async()=>[
    {charId:'a',content:'凤凰山看雪',embedded:true},
    {charId:'a',content:'凤凰山归档',embedded:true,archived:true},
    {charId:'b',content:'凤凰山看云',embedded:true},
    {charId:'a',content:'海边',embedded:true},
]}}));
vi.mock('../memoryPalace/formatter',()=>({expandAndFormat:async(hits:any[])=>hits.map(h=>h.node.content).join()}));
const c:any={id:'a',name:'甲',memoryPalaceEnabled:true,memoryPalaceInjection:'上次私聊',roomPlatesInjection:'旧'};
const row:any={id:1,charId:'b',timestamp:Date.now(),role:'assistant',type:'text',content:'凤凰山'};
const priv={...row,charId:'a',content:'只给甲'};
it('uses private window for single only and leaves live profiles untouched',async()=>{
    vi.mocked(loadCharacterContextMessages).mockResolvedValue([priv,{...priv,metadata:{hidden:true}},{...priv,groupId:'other'}]);
    const roster=[c,{...c,id:'b',name:'乙'}];
    const {member,priv:rows}=await localMember(c,{} as any,[row,{...row,type:'image'}],roster,'我',true);
    expect(rows).toEqual([priv]);
    expect(member.memoryPalaceInjection).toBe('');
    expect(c.memoryPalaceInjection).toBe('上次私聊');
    expect(injectMemoryPalace).toHaveBeenLastCalledWith(member,[{...row,content:'乙：凤凰山'}],expect.stringContaining('只给甲'),'我',{entryPoint:'chat_app',readOnly:true});
    await localMember(c,{} as any,[row],roster,'我',false);
    expect(vi.mocked(injectMemoryPalace).mock.calls.at(-1)?.[2]).toBeUndefined();
    vi.mocked(loadCharacterContextMessages).mockClear();
    await localMember(c,{social:{privateLimits:{a:0}}} as any,[row],roster,'我',true);
    expect(loadCharacterContextMessages).not.toHaveBeenCalled();
});
it('snapshot searches only current member and never falls back to cached results',async()=>{
    expect((await snapshotMember(c,[row],'我')).memoryPalaceInjection).toBe('凤凰山看雪');
    expect((await snapshotMember(c,[],'我')).memoryPalaceInjection).toBe('');
    expect((await snapshotMember({...c,memoryPalaceEnabled:false},[row],'我')).memoryPalaceInjection).toBe('');
});
it('keeps longer individual history and identifies system cards',()=>{
    const options={groupMsgs:[],privateMsgs:[{...priv,role:'system',content:'长'.repeat(99)+'尾'}],cap:1,resolveSpeaker:()=>''};
    expect(buildMemberTimeline(options)).not.toContain('尾');
    expect(buildMemberTimeline({...options,single:true})).toMatch(/系统记录.*尾/);
});
it('reuses identical IDB rows and updates metadata, edits, deletions and insertions',()=>{
    const previous=[{...row,metadata:{packet:{ids:[1]}}}, {...row,id:2}];
    expect(reconcileGroupWindow(previous,structuredClone(previous))).toBe(previous);
    const next=reconcileGroupWindow(previous,[...structuredClone(previous),{...row,id:3}]);
    expect(next[0]).toBe(previous[0]);
    next[0]=structuredClone(next[0]); next[0].metadata.packet.ids.push(2);
    expect(reconcileGroupWindow(previous,next)[0]).toBe(next[0]);
    expect(reconcileGroupWindow(previous,[{...row,id:2,content:'改'}]).map(m=>m.content)).toEqual(['改']);
});
