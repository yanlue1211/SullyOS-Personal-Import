// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { prepareStickerVisionImage } from './stickerVisionImage';

const GIF = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
const PNG = 'data:image/png;base64,iVBORw0KGgo=';
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it('sends a static PNG copy of a GIF and leaves the original source intact', async () => {
    const close = vi.fn();
    const decode = vi.fn().mockResolvedValue({ width: 10, height: 5, close });
    vi.stubGlobal('createImageBitmap', decode);
    const drawImage = vi.fn();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ drawImage } as any);
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue(PNG);
    expect(await prepareStickerVisionImage(GIF)).toBe(PNG);
    expect(decode.mock.calls[0][0].type).toBe('image/gif');
    expect(drawImage).toHaveBeenCalledWith(expect.anything(), 0, 0, 10, 5);
    expect(close).toHaveBeenCalledOnce();
});

it('falls back to no image when GIF conversion fails and leaves static PNG alone', async () => {
    vi.stubGlobal('createImageBitmap', vi.fn().mockRejectedValue(new Error('cannot decode')));
    expect(await prepareStickerVisionImage(GIF)).toBeNull();
    expect(await prepareStickerVisionImage(PNG)).toBe(PNG);
});
