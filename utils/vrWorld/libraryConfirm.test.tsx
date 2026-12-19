// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { LibraryView } from '../../apps/vrWorld/VRLibrary';

it('requires independent confirmations for categories and books', async () => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    const host = document.body.appendChild(document.createElement('div'));
    const root = createRoot(host);
    const onEdit = vi.fn(async () => {}), onDelete = vi.fn(async () => {});
    const click = async (label: string, dialog = false) => {
        const area = dialog ? document.querySelector('[role=dialog]')! : host;
        await act(async () => { Array.from(area.querySelectorAll('button')).find(b => b.textContent === label)!.click(); });
    };
    try {
        await act(async () => { root.render(<LibraryView novels={[{ id:'book', title:'故事', totalChars:10 } as any]}
            categories={[{ id:'cat', name:'小说' } as any]} characters={[]} onEdit={onEdit} onDelete={onDelete}
            onAdd={vi.fn()} onOpen={vi.fn()} onPreference={vi.fn()} />); });
        await click('分类');
        await click('移除分类');
        await click('取消', true);
        expect(onEdit).not.toHaveBeenCalled();
        await click('移除分类');
        await click('移除分类', true);
        expect(onEdit).toHaveBeenCalledWith({ kind:'remove', id:'cat' });
        await click('整理');
        await click('下架');
        await click('取消', true);
        expect(onDelete).not.toHaveBeenCalled();
        await click('下架');
        await click('下架', true);
        expect(onDelete).toHaveBeenCalledWith('book');
        expect(onDelete).toHaveBeenCalledTimes(1);
    } finally {
        await act(async () => root.unmount());
        host.remove();
    }
});
