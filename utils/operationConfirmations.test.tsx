// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import Editor from '../apps/pixelHome/PixelRoomEditor';
import { PixelLayoutDB } from '../apps/pixelHome/pixelHomeDb';
import Log from '../components/settings/ApiCallLogModal';
import { DB } from './db';

vi.mock('./analytics', () => ({ trackEvent: vi.fn() }));
vi.mock('../apps/pixelHome/pixelHomeDb', () => ({ PixelLayoutDB: { save: vi.fn() } }));
let root: ReturnType<typeof createRoot>;
let host: HTMLDivElement;
beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
});
afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});
const click = async (label: string) => {
    const button = [...document.querySelectorAll('button')].find(b => b.textContent?.trim() === label);
    expect(button, label).toBeTruthy();
    await act(async () => button!.click());
};
it('清空调用记录前可取消', async () => {
    vi.spyOn(DB, 'getApiCallLog').mockResolvedValue([{id:'one',timestamp:Date.now(),model:'test',ok:true}]);
    vi.spyOn(DB, 'getApiRequestCapture').mockResolvedValue(null);
    const clear = vi.spyOn(DB, 'clearApiCallLog').mockResolvedValue(undefined);
    await act(async () => root.render(<Log isOpen onClose={()=>{}}/>));
    await click('清空');
    await click('取消');
    expect(clear).not.toHaveBeenCalled();
    await click('清空');
    await click('确认清空');
    expect(clear).toHaveBeenCalledTimes(1);
});
it('清空房间保留默认槽，取消时不写入', async () => {
    const layout = {wallColor:'',floorColor:'',furniture:[
        {slotId:'slot',assetId:'a',isDefault:true,x:1,y:2},
        {slotId:'extra',assetId:'b',isDefault:false,x:4,y:5},
    ]} as any;
    await act(async () => root.render(<Editor roomId="living_room" layout={layout} charId="c" charName="蓝" userName="我" assets={[]} onUpdate={()=>{}} onOpenLibrary={()=>{}}/>));
    await click('编辑');
    await click('清空');
    expect(document.body.textContent).toContain('2 件家具');
    await click('取消');
    expect(PixelLayoutDB.save).not.toHaveBeenCalled();
    await click('清空');
    await click('确认清空');
    await vi.waitFor(()=>expect(PixelLayoutDB.save).toHaveBeenCalledWith(expect.objectContaining({
        furniture:[expect.objectContaining({slotId:'slot',assetId:null})]
    })), {timeout:2500});
});
