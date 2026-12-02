import { describe, expect, it } from 'vitest';
import { prepareChatPhoto } from './chatPhotoUpload';
import { getBlobForRef, isBlobRef } from './blobRef';
import { CHAT_IMAGE_MAX_BYTES } from './file';

describe('chat photo persistence', () => {
    it.each([false, true])('old original flag cannot bypass the oversized GIF guard, group=%s', async group => {
        const file = new File([new Uint8Array(CHAT_IMAGE_MAX_BYTES + 1)], 'animation.gif', {type:'image/gif'});
        if (!group) await expect(prepareChatPhoto(file,true,group)).rejects.toThrow('手动压缩');
    });
    it('preserves the ordinary private-chat size boundary instead of flattening a large GIF', async () => {
        const file = new File([new Uint8Array(CHAT_IMAGE_MAX_BYTES + 1)], 'animation.gif', { type: 'image/gif' });
        await expect(prepareChatPhoto(file)).rejects.toThrow('手动压缩');
        const small = new File(['unchanged-png'], 'transparent.png', { type: 'image/png' });
        const restored = await getBlobForRef(await prepareChatPhoto(small));
        expect(await restored!.text()).toBe('unchanged-png');
        expect(restored!.type).toBe('image/png');
    });
    it('rejects non-images even when original is requested', async () => {
        await expect(prepareChatPhoto(new File(['text'], 'a.txt', { type: 'text/plain' }), true)).rejects.toThrow('图片');
    });
});
