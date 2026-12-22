// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { it, expect, vi } from 'vitest';
import ChatTimeSwitch from '../components/settings/ChatTimeSwitch';

it('默认开启，取消或切换角色不写入，确认才关闭，重开不弹窗', () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    const host = document.createElement('div');
    document.body.append(host);
    const app = createRoot(host);
    const onChange = vi.fn();
    const render = (key: string, enabled?: boolean) =>
        act(() => app.render(React.createElement(ChatTimeSwitch, { key, enabled, onChange })));
    const toggle = () => act(() => host.querySelector('button')!.click());
    const dialog = () => document.querySelector('[role="dialog"]');
    const click = (label: string) => act(() => [...dialog()!.querySelectorAll('button')].find(b => b.textContent === label)!.click());
    try {
        render('a');
        toggle();
        expect(dialog()?.textContent).toContain('主动消息');
        click('取消');
        expect(dialog()).toBeNull();
        toggle();
        render('b', true);
        expect(dialog()).toBeNull();
        expect(onChange).not.toHaveBeenCalled();
        toggle();
        click('确认关闭');
        expect(dialog()).toBeNull();
        render('b', false);
        toggle();
        expect(dialog()).toBeNull();
        expect(onChange.mock.calls).toEqual([[false], [true]]);
    } finally {
        act(() => app.unmount());
        host.remove();
        vi.unstubAllGlobals();
    }
});
