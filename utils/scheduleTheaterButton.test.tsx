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

vi.mock('../context/OSContext', () => ({ useOS: () => ({ theme: { hue: 210 } }) }));
vi.mock('../components/schedule/ScheduleAppearanceButton', () => ({ default: () => null, ScheduleCustomCssStyle: () => null }));
it('长按菜单跟随原活动，移除前一个时段后删除仍指向原活动，重排整天后关闭菜单', async () => {
    const { ScheduleCardView } = await import('../components/schedule/ScheduleCard');
    const slots = [{ startTime: '08:00', activity: '散步' }, { startTime: '09:00', activity: '看书' }];
    const onDelete = vi.fn();
    const render = (start: number, generatedAt = 1) => act(() => root.render(<ScheduleCardView
        theme={{ hue: 210 } as any} character={null} onEdit={vi.fn()} onDelete={onDelete}
        schedule={{ id: 'c_day', date: '2026-12-29', charId: 'c', generatedAt, slots: slots.slice(start) }}
    />));
    const open = () => act(() => {
        host.querySelectorAll('.sully-schedule-item')[1].dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 }));
        vi.advanceTimersByTime(600);
    });
    const remove = () => [...host.querySelectorAll('button')].find(b => b.textContent?.trim() === '删除');
    render(0);
    open();
    render(1);
    act(() => remove()!.click());
    expect(onDelete).toHaveBeenCalledWith(0);
    render(0);
    open();
    expect(remove()).toBeTruthy();
    render(0, 2);
    expect(remove()).toBeUndefined();
});

it('观看结束点重演先确认，取消不生成，确认只请求一次', async () => {
    const { default: Player } = await import('../components/schedule/TheaterPlayer');
    const replay = vi.fn();
    const oldScroll = Element.prototype.scrollTo;
    Element.prototype.scrollTo = vi.fn();
    try {
        act(() => root.render(<Player character={{ id: 'c', name: '小明' } as any}
            slot={{ startTime: '08:00', activity: '看书' }} lines={[{ text: '翻过一页。' }]}
            isGenerating={false} onReplay={replay} onClose={vi.fn()} />));
        const click = (label: string) => act(() => [...host.querySelectorAll('button')].find(b => b.textContent?.includes(label))!.click());
        click('跳过本拍');
        click('跳到结尾');
        click('换一段重演');
        click('取消');
        expect(replay).not.toHaveBeenCalled();
        click('换一段重演');
        click('确认重演');
        expect(replay).toHaveBeenCalledOnce();
    } finally { Element.prototype.scrollTo = oldScroll; }
});
