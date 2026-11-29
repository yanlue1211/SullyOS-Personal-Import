// @vitest-environment jsdom
import { act, createElement, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import type { CharacterProfile } from '../types';
import DateEntryScreen from '../components/date/DateEntryScreen';
import type { DateEntryChoice } from '../components/date/DateEntryArtwork';

it('changes the selected opening without generating, then confirms the chosen path once', async () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    const confirm = vi.fn(async () => {});
    function Entry() {
        const [choice, setChoice] = useState<DateEntryChoice>('approach');
        return createElement(DateEntryScreen, {
            char: { name: '小鹿' } as CharacterProfile,
            choice, onChoice: setChoice, onConfirm: confirm,
            onBack: vi.fn(), onSettings: vi.fn(),
        });
    }
    try {
        await act(async () => root.render(createElement(Entry)));
        const direct = host.querySelector<HTMLButtonElement>('[aria-label="直接见面"]')!;
        await act(async () => direct.click());
        expect(direct.getAttribute('aria-checked')).toBe('true');
        expect(confirm).not.toHaveBeenCalled();
        const button = host.querySelector<HTMLButtonElement>('[aria-label="确认进入见面"]')!;
        await act(async () => { button.click(); button.click(); });
        expect(confirm).toHaveBeenCalledTimes(1);
        expect(confirm).toHaveBeenCalledWith('direct');
    } finally {
        await act(async () => root.unmount());
        host.remove();
        vi.unstubAllGlobals();
    }
});
