// @vitest-environment jsdom
import React,{act,createElement as h} from 'react';
import {createRoot, type Root} from 'react-dom/client';
import {beforeEach,afterEach,it,expect,vi} from 'vitest';
import {FIFTH_TRACKS,useFifthMusic} from './FifthMusic';

const instances: FakeAudio[] = [];
class FakeAudio extends EventTarget {
    src = '';
    paused = true;
    volume = 1;
    preload = '';
    currentTime = 0;
    constructor(){super();instances.push(this);}
    play=vi.fn(async()=>{this.paused=false;});
    pause=vi.fn(()=>{this.paused=true;});
    removeAttribute=vi.fn(()=>{this.src='';});
    load=vi.fn();
}
let host: HTMLDivElement,root: Root,hidden=false;
function Scene({id,front=true,black=false}:{id?:string;front?:boolean;black?:boolean}){
    const music=useFifthMusic(id,front, !black);
    return h('button',{'aria-label':id,onPointerDown:music.unlock,onClick:music.toggleMute},music.muted?'♪ 关':'♪ 开');
}
function render(id?:string,front=true,black=false,replay=false) {
    act(()=>root.render(h(React.Fragment,null,h(Scene,{id,front,black}),replay&&h(Scene,{id:'replay'}))));
}
async function settle(){await act(async()=>{await Promise.resolve();await Promise.resolve();});}
const track=(a:FakeAudio)=>a.src.split('/').pop();
const click=(label:string)=>act(()=>host.querySelector<HTMLButtonElement>('[aria-label="'+label+'"]')!.click());
beforeEach(()=>{
    instances.length=0;hidden=false;
    vi.stubGlobal('Audio',FakeAudio);
    vi.spyOn(document,'hidden','get').mockImplementation(()=>hidden);
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
    host=document.createElement('div');document.body.append(host);root=createRoot(host);
});
afterEach(()=>{
    act(()=>root.unmount());host.remove();vi.restoreAllMocks();vi.unstubAllGlobals();
});
it('plays the four existing files once per randomized round; no boundary repeat or duplicate audio',async()=>{
    render('trip');await settle();
    const a=instances[0];const heard=[track(a)];
    for(let i=0;i<7;i++){act(()=>a.dispatchEvent(new Event('ended')));await settle();heard.push(track(a));}
    expect(new Set(heard.slice(0,4))).toEqual(new Set(FIFTH_TRACKS));
    expect(new Set(heard.slice(4,8))).toEqual(new Set(FIFTH_TRACKS));
    expect(heard[3]).not.toBe(heard[4]);expect(instances).toHaveLength(1);
    expect(a.src).toMatch(/^https:\/\/raw.githubusercontent.com\/yanlue1211\/yan\/main\//);
});
it('preserves track through scene changes, black幕, hide, foreground return and mute',async()=>{
    render('trip');await settle();const a=instances[0];const src=a.src;a.currentTime=32;
    expect(a.paused).toBe(false);
    render('trip');await settle();expect(instances).toHaveLength(1);expect(a.currentTime).toBe(32);
    render('trip',true,true);expect(a.paused).toBe(true);
    render('trip');await settle();expect(a.paused).toBe(false);
    hidden=true;act(()=>document.dispatchEvent(new Event('visibilitychange')));expect(a.paused).toBe(true);
    hidden=false;act(()=>document.dispatchEvent(new Event('visibilitychange')));await settle();expect(a.paused).toBe(false);
    render('trip',false);expect(a.paused).toBe(true);render('trip');await settle();expect(a.paused).toBe(false);
    click('trip');expect(a.paused).toBe(true);expect(host.textContent).toBe('♪ 关');
    click('trip');await settle();expect(a.paused).toBe(false);expect(a.src).toBe(src);
    render(undefined,false);expect(a.paused).toBe(true);expect(a.src).toBe('');expect(a.load).toHaveBeenCalled();
});
it('chat replay displaces active session including when silent, restores previous on exit',async()=>{
    render('trip');await settle();const a=instances[0];
    render('trip',true,false,true);await settle();const b=instances[1];
    expect(a.paused).toBe(true);expect(b.paused).toBe(false);
    click('replay');expect(a.paused).toBe(true);expect(b.paused).toBe(true);
    render('trip');await settle();expect(a.paused).toBe(false);expect(b.src).toBe('');
});
it('only retries equivalent personal repository URLs and stops after all tracks fail',async()=>{
    render('trip');await settle();const a=instances[0],name=track(a);
    act(()=>a.dispatchEvent(new Event('error')));await settle();
    expect(track(a)).toBe(name);expect(a.src).toContain('cdn.jsdelivr.net/gh/yanlue1211/yan@main/');
    for(let i=0;i<15;i++){act(()=>a.dispatchEvent(new Event('error')));await settle();}
    expect(a.paused).toBe(true);const calls=a.play.mock.calls.length;
    act(()=>a.dispatchEvent(new Event('error')));await settle();expect(a.play).toHaveBeenCalledTimes(calls);
});
it('retries blocked autoplay on user gesture without changing song',async()=>{
    render('trip');await settle();const a=instances[0],src=a.src;
    act(()=>{hidden=true;document.dispatchEvent(new Event('visibilitychange'));});expect(a.paused).toBe(true);
    a.play.mockRejectedValueOnce(new Error('autoplay'));
    act(()=>{hidden=false;document.dispatchEvent(new Event('visibilitychange'));});await settle();expect(a.paused).toBe(true);
    act(()=>host.querySelector('button')!.dispatchEvent(new Event('pointerdown',{bubbles:true})));await settle();
    expect(a.paused).toBe(false);expect(a.src).toBe(src);
});
