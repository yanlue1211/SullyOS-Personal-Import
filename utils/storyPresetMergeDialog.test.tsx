// @vitest-environment jsdom
import React, { act } from 'react';
import {createRoot} from 'react-dom/client';
import {it,expect,vi} from 'vitest';
import StoryPresetMergeDialog from '../components/date/story/StoryPresetMergeDialog';
import {BUILTIN_DAILY_SCREENING_PRESET as daily, BUILTIN_NIGHT_SCREENING_PRESET as night, duplicateStoryPreset} from './storyTheater';

it('选择日常模板后重新核对差异，点另存才生成独立副本', async () => {
    const source = duplicateStoryPreset(night);
    const before = JSON.stringify(source);
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    const save = vi.fn(async () => {});
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    try {
        await act(async () => root.render(<StoryPresetMergeDialog source={source} presets={[night,daily,source]} onSave={save} onClose={() => {}} />));
        const select = host.querySelector('select')!;
        expect(select.value).toBe(night.id);
        await act(async () => {
            select.value = daily.id;
            select.dispatchEvent(new Event('change',{bubbles:true}));
        });
        expect(save).not.toHaveBeenCalled();
        expect(host.querySelector<HTMLInputElement>('input:not([type])')!.value).toContain(daily.name);
        await act(async () => host.querySelector<HTMLButtonElement>('footer button:last-child')!.click());
        expect(save).toHaveBeenCalledOnce();
        expect(save).toHaveBeenCalledWith(expect.objectContaining({ name: expect.stringContaining(daily.name), builtIn:false, id:expect.not.stringMatching(source.id) }));
        expect(JSON.stringify(source)).toBe(before);
    } finally {
        act(() => root.unmount());
        host.remove();
        vi.unstubAllGlobals();
    }
});
