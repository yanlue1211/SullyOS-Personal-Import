// @vitest-environment jsdom
import { expect, it } from 'vitest';
import { reviewExtraction } from './extractionReview';
import type { MemoryNode } from './types';

it('uses the room card, queues reviews and cancels on native close', async () => {
    HTMLDialogElement.prototype.showModal = function () { this.open = true; };
    HTMLDialogElement.prototype.close = function () { this.open = false; this.dispatchEvent(new Event('close')); };
    const node = {room:'user_room', tags:['约定'], importance:4, mood:'开心', content:'<图书馆>'} as MemoryNode;
    const first = reviewExtraction('A', 6, [node], 1, ['时间'], '小鹿');
    const second = reviewExtraction('B', 2, [], 0, []);
    await Promise.resolve();
    expect(document.querySelectorAll('dialog')).toHaveLength(1);
    for (const item of ['小鹿的房间','约定','★★★★','开心','<图书馆>','便利贴','时间']) expect(document.body.textContent).toContain(item);
    document.querySelectorAll('button')[1].click();
    expect(await first).toBe('retry');
    await Promise.resolve();
    expect(document.body.textContent).toContain('本次未提取到新记忆');
    document.querySelector('dialog')!.close();
    expect(await second).toBe('cancel');
    expect(document.querySelector('dialog')).toBeNull();
});
