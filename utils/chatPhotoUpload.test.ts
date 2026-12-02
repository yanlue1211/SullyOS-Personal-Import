import { describe, expect, it } from 'vitest';
import { prepareChatPhoto } from './chatPhotoUpload';
import { getBlobForRef, isBlobRef } from './blobRef';
import { CHAT_IMAGE_MAX_BYTES } from './file';

describe('chat photo persistence', () => {
    it.each([false, true])('stores an explicit large original byte for byte, group=%s', async group => {
        const bytes = new Uint8Array(CHAT_IMAGE_MAX_BYTES + 1);
        bytes.set([71, 73, 70, 56, 57, 97]); bytes[bytes.length - 1] = 93;
        const file = new File([bytes], 'animation.gif', { type: 'image/gif' });
        const token = await prepareChatPhoto(file, true, group);
        expect(isBlobRef(token)).toBe(true);
        const restored = await getBlobForRef(token);
        expect(restored?.type).toBe(file.type);
        expect(Buffer.from(await restored!.arrayBuffer()).equals(Buffer.from(bytes))).toBe(true);
        expect(await prepareChatPhoto(file, true, group)).toBe(token);
    });
    it('preserves the ordinary private-chat size boundary instead of flattening a large GIF', async () => {
        const file = new File([new Uint8Array(CHAT_IMAGE_MAX_BYTES)], 'animation.gif', { type: 'image/gif' });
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
