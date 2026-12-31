// @vitest-environment jsdom
import React, {act} from 'react';
import {createRoot} from 'react-dom/client';
import {expect, it} from 'vitest';
import {RecordingList} from '../components/song/RecordShelf';
import CoverStudio from '../components/song/CoverStudio';

it('列表分页后切换角色重置页长，翻唱记录不挂载选曲表单', async()=>{
  const host=document.createElement('div');
  const root=createRoot(host);
  const rows=Array.from({length:18},(_,id)=>({id,title:'歌曲'+id,artist:id?'小雨':'小星'}));
  const key='songwriting:cover:v1:test-list';
  const env=globalThis as typeof globalThis & {IS_REACT_ACT_ENVIRONMENT?:boolean};
  const previous=env.IS_REACT_ACT_ENVIRONMENT;
  env.IS_REACT_ACT_ENVIRONMENT=true;
  try {
    await act(async()=>root.render(
      <RecordingList rows={rows} title="原创成品" empty="空" rowKey={r=>String(r.id)} subtitle={r=>r.artist}>
        {r=><span>{r.title}</span>}
      </RecordingList>
    ));
    const count=()=>host.querySelectorAll('.sw-records article').length;
    expect(count()).toBe(15);
    await act(async()=>host.querySelector<HTMLButtonElement>('.sw-more')!.click());
    expect(count()).toBe(18);
    const select=host.querySelector('select')!;
    await act(async()=>{
      select.value='小雨';
      select.dispatchEvent(new Event('change',{bubbles:true}));
    });
    expect(count()).toBe(15);
    expect(host.querySelector('h2')?.textContent).toContain('17');
    localStorage.setItem(key,JSON.stringify({key,title:'海边',artist:'小雨',at:1}));
    await act(async()=>root.render(
      <CoverStudio initial="history" characters={[]} back={()=>{}}
        colors={{primary:'green',soft:'white',muted:'gray',bg:'white',text:'black'}}/>
    ));
    expect(count()).toBe(1);
    expect(host.querySelector('.sw-find input')).toBeTruthy();
    expect(host.querySelector('.sw-track strong')?.textContent).toBe('海边');
    expect(host.querySelector('details')?.open).toBe(false);
    expect(host.querySelector('[aria-label="翻唱角色"]')).toBeNull();
    expect(host.textContent).toContain('未收到编号');
  } finally {
    await act(async()=>root.unmount());
    localStorage.removeItem(key);
    env.IS_REACT_ACT_ENVIRONMENT=previous;
  }
});
