import React from 'react';
import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ChristmasMomentPopup } from '../components/os/ChristmasMomentPopup';
import { MIRRORED_KEYS } from './lsMirror';
import { CHRISTMAS_MOMENT_LAUNCH_KEY, isChristmasMomentLaunchWindow, isChristmasMomentPending } from './christmasMomentLaunch';
describe('圣诞限定时光首登弹窗（12.24–12.25）', () => {
    beforeEach(() => {
        localStorage.clear();
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.stubGlobal('HTMLDialogElement', class {
            showModal() {}
        });
    });

    afterEach(() => {
        vi.useRealTimers();
        vi.unstubAllGlobals();
        localStorage.clear();
    });

    it('仅在设备本地日期 2026-12-24 至 2026-12-25 生效，过时不补弹', () => {
        expect(isChristmasMomentLaunchWindow('2026-12-23')).toBe(false);
        expect(isChristmasMomentLaunchWindow('2026-12-24')).toBe(true);
        expect(isChristmasMomentLaunchWindow('2026-12-25')).toBe(true);
        expect(isChristmasMomentLaunchWindow('2026-12-26')).toBe(false);
    });

    it('只在活动期间待展示、记入本机可恢复已读状态', () => {
        expect(MIRRORED_KEYS).toContain(CHRISTMAS_MOMENT_LAUNCH_KEY);
        vi.setSystemTime(new Date(2026, 11, 23, 23, 59));
        expect(isChristmasMomentPending()).toBe(false);
        vi.setSystemTime(new Date(2026, 11, 24, 0, 1));
        expect(isChristmasMomentPending()).toBe(true);
        localStorage.setItem(CHRISTMAS_MOMENT_LAUNCH_KEY, '1');
        expect(isChristmasMomentPending()).toBe(false);
        vi.setSystemTime(new Date(2026, 11, 26, 0, 0));
        localStorage.removeItem(CHRISTMAS_MOMENT_LAUNCH_KEY);
        expect(isChristmasMomentPending()).toBe(false);
    });
    it('渲染平安夜/圣诞夜文案与赴约入口，不默认猜测或写死任何角色名', () => {
        const eve = renderToStaticMarkup(
            React.createElement(ChristmasMomentPopup, {
                onDone: () => {},
                onVisit: () => {},
                dateKey: '2026-12-24',
                preview: true,
            }),
        );
        expect(eve).toContain('圣诞前夕，好像有人在找你');
        expect(eve).toContain('2026 · 12 · 24');
        expect(eve).toContain('去赴约');
        expect(eve).not.toContain('Sully');
        expect(eve).not.toContain('xmas-moment-handwritten');

        const day = renderToStaticMarkup(
            React.createElement(ChristmasMomentPopup, {
                onDone: () => {},
                onVisit: () => {},
                dateKey: '2026-12-25',
                preview: true,
            }),
        );
        expect(day).toContain('圣诞夜，好像有人在找你');
        expect(day).toContain('2026 · 12 · 25');
        expect(day).not.toContain('Sully');
    });
});

// Event audio is deliberately unavailable in this personal release, including hidden preload paths.
it('完整视觉入口不新增音频获取或合成', async () => {
    const paths = [
        '../components/events/christmas/fifth/FifthSession.tsx',
        '../components/events/christmas/fifth/sound.ts',
        '../components/events/christmas/ChristmasSoundscape.tsx',
    ];
    for (const path of paths) {
        const source = readFileSync(new URL(path, import.meta.url), 'utf8');
        expect(source).not.toMatch(/new Audio\(|createOscillator\(|AudioContext|\.mp3|\.wav/);
    }
});
