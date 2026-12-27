// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import CharacterApiPanel from '../components/character/CharacterApiPanel';
import { useApiProbe } from '../hooks/useApiProbe';
import { fetchLlm } from './anthropicApi';
vi.mock('../context/OSContext', () => ({ useOS: () => ({
    apiConfig: { baseUrl: 'https://main.test/v1', apiKey: 'main-only', model: 'main' },
    availableModels: [], apiPresets: []
}) }));
vi.mock('./anthropicApi', () => ({ fetchLlm: vi.fn() }));
let root: ReturnType<typeof createRoot>;
let host: HTMLDivElement;
beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.resetAllMocks();
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
});
afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
});
const click = async (label: string) => {
    const el = [...host.querySelectorAll('button')].find(b=>b.textContent?.trim()===label);
    expect(el,label).toBeTruthy();
    await act(async()=>el!.click());
};
it('同配置重复请求、切换预设再切回、卸载都使旧结果失效', async () => {
    let begin!: ReturnType<typeof useApiProbe>;
    function Draft({token}:{token:string}) {
        begin = useApiProbe('https://test.invalid',token,'openai','demo',false);
        return null;
    }
    const show = (token:string)=>act(async()=>root.render(<Draft token={token}/>));
    await show('a');
    const first=begin(), second=begin();
    expect(first.signal.aborted).toBe(true);
    expect(second.current()).toBe(true);
    await show('b');
    await show('a');
    expect(second.current()).toBe(false);
    const last=begin();
    await act(async()=>root.render(null));
    expect(last.signal.aborted).toBe(true);
});
it.each(['','  key-a  '])('角色测试与拉模型只使用当前配置的凭据 %s',async apiKey=>{
    const save=vi.fn();
    const character={id:'c',name:'蓝',dialogueApi:{baseUrl:'https://own.test/v1',apiKey,model:'demo'}} as any;
    await act(async()=>root.render(<CharacterApiPanel character={character} onChange={save}/>));
    await click('修改独立 API');
    vi.mocked(fetchLlm).mockResolvedValueOnce(Response.json({choices:[{message:{content:'ok'}}]}))
        .mockResolvedValueOnce(Response.json({data:[{id:'demo'}]}));
    await click('测试连接');
    await click('刷新模型列表');
    expect(fetchLlm).toHaveBeenCalledTimes(2);
    for(const [url,init] of vi.mocked(fetchLlm).mock.calls){
        expect(String(url)).toMatch(/^https:\/\/own\.test\/v1\//);
        expect(new Headers(init?.headers).get('authorization')).toBe(apiKey?'Bearer key-a':null);
    }
    expect(save).not.toHaveBeenCalled();
});
