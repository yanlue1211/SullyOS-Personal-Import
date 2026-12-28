// @vitest-environment jsdom
import { expect, it, vi } from 'vitest';
import { installIOSStandaloneWorkaround } from './iosStandalone';

it('recovers Android geometry without resize, preserving keyboard, draft and node identity', () => {
    vi.useFakeTimers();
    const vv = Object.assign(new EventTarget(), {height: 810, offsetTop: 0});
    Object.defineProperty(navigator, 'userAgent', {configurable:true, value:'Android Chrome'});
    vi.stubGlobal('visualViewport', vv);
    vi.stubGlobal('innerHeight', 810);
    document.body.innerHTML = '<div data-sully-surface style="transform:translateZ(0)"><textarea>草稿</textarea></div>';
    const input = document.querySelector('textarea')!;
    const height = () => document.documentElement.style.getPropertyValue('--app-height');
    installIOSStandaloneWorkaround();
    vv.height = 42;
    vv.dispatchEvent(new Event('resize'));
    expect(height()).toBe('810px');
    vi.stubGlobal('innerHeight', 0);
    vv.height = 0;
    window.dispatchEvent(new Event('resize'));
    expect(height()).toBe('810px');
    vi.stubGlobal('innerHeight', 810);
    vv.height = 450;
    document.dispatchEvent(new Event('visibilitychange'));
    expect(height()).toBe('450px');
    expect(document.body.classList.contains('ios-keyboard-open')).toBe(true);
    window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true}));
    vi.advanceTimersByTime(100);
    vv.height = 810;
    vi.advanceTimersByTime(300);
    expect(height()).toBe('810px');
    expect(document.body.classList.contains('ios-keyboard-open')).toBe(false);
    expect(document.querySelector('textarea')).toBe(input);
    expect(input.value).toBe('草稿');
    expect(input.parentElement!.style.transform).toContain('translateZ');
    vi.unstubAllGlobals();
    vi.useRealTimers();
});
