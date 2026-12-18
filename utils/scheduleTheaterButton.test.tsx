// @vitest-environment jsdom
import React,{act} from 'react';
import {createRoot} from 'react-dom/client';
import {beforeEach,afterEach,it,expect,vi} from 'vitest';
import ScheduleTheaterButton from '../components/schedule/ScheduleTheaterButton';
let host:HTMLDivElement,root:ReturnType<typeof createRoot>;
beforeEach(()=>{vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);vi.useFakeTimers();host=document.createElement('div');document.body.append(host);root=createRoot(host);});
afterEach(()=>{act(()=>root.unmount());host.remove();vi.useRealTimers();vi.unstubAllGlobals();});
it('never generates a future slot and cleans up the hint timer',()=>{
 const play=vi.fn(),parent=vi.fn();act(()=>root.render(<div onClick={parent}><ScheduleTheaterButton slot={{startTime:'23:00',activity:'休息'}} future onPlay={play}/></div>));
 expect(host.querySelector('button')!.getAttribute('aria-disabled')).toBe('true');act(()=>host.querySelector('button')!.click());expect(play).not.toHaveBeenCalled();expect(parent).not.toHaveBeenCalled();expect(host.querySelector('[role=status]')?.textContent).toBe('还没到这个时间哦');
 act(()=>vi.advanceTimersByTime(1800));expect(host.querySelector('[role=status]')).toBeNull();act(()=>host.querySelector('button')!.click());expect(vi.getTimerCount()).toBe(1);act(()=>root.render(null));expect(vi.getTimerCount()).toBe(0);
});
it('only shows replay for actual lines and isolates pointer/click from the parent',()=>{
 const play=vi.fn(),press=vi.fn(),parent=vi.fn();const render=(lines:any[])=>act(()=>root.render(<div onPointerDown={parent}><ScheduleTheaterButton slot={{startTime:'10:00',activity:'排练',theater:{lines} as any}} future={false} onPlay={play} onPress={press}/></div>));
 render([]);expect(host.querySelector('button')!.title).toBe('窥视这一刻');render([{text:'旧台词'}]);expect(host.querySelector('button')!.title).toBe('重看小剧场');expect(host.querySelector('button')!.textContent).toBe('↻');
 act(()=>host.querySelector('button')!.dispatchEvent(new MouseEvent('pointerdown',{bubbles:true})));expect(press).toHaveBeenCalledOnce();expect(parent).not.toHaveBeenCalled();act(()=>host.querySelector('button')!.click());expect(play).toHaveBeenCalledOnce();
});
