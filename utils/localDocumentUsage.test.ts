import {it,expect} from 'vitest';
import {localDocumentUsage} from './localDocumentUsage';

it('只汇总原文长度，兼容旧键、损坏 JSON 与非 BMP 字符',()=>{
    const entries=[['chat_draft_private-actor','秘密🌿'],['os_api_config','{bad'],['other-private-key','']];
    const usage=localDocumentUsage({length:3,key:i=>entries[i][0],getItem:k=>entries.find(([key])=>key===k)![1]});
    expect(usage.count).toBe(3);
    expect(usage.bytes).toBe(entries.flat().join('').length*2);
    expect(usage.rows.map(r=>r.label)).toContain('聊天草稿与翻译');
    expect(JSON.stringify(usage)).not.toMatch(/秘密|private|bad|os_api_config/);
});
it('读不到完整列表时不展示部分统计',()=>{
    expect(()=>localDocumentUsage({length:1,key:()=>null,getItem:()=>null})).toThrow();
    expect(()=>localDocumentUsage({length:1,key:()=>'k',getItem:()=>null})).toThrow();
    expect(localDocumentUsage({length:0,key:()=>null,getItem:()=>null}).bytes).toBe(0);
});
