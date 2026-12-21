import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { DB } from '../db';
import { deleteBlobRef, getBlobForRef } from '../blobRef';
import { createFishingMarketState, readFishingMarketState } from './fishingMarket';
import { validateChristmas } from './kanataChristmas';
import { saveChristmasPhoto } from './kanataChristmasPhoto';
import { FISHING_MARKET_STORAGE_KEY } from './fishingMarket';
import { patchSARClubState } from './sarClub';
import { collectSARLocalBackup, getSARChristmasPhotoRef, restoreSARLocalBackup, sarTextBackup } from './sarBackup';

const picture = (text: string) => new Blob([text], { type: 'image/png' });
const ready = (seed = 34) => ({
    ...createFishingMarketState(seed),
    kanataChristmas: { version: 1, completed: ['caian', 'aiven'], costumes: { user: 'santa-cape' } },
});

beforeEach(async () => {
    localStorage.clear();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 11, 25, 17));
    patchSARClubState({ npcPreference: 'show' });
    localStorage.setItem(FISHING_MARKET_STORAGE_KEY, JSON.stringify(ready()));
});
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

it('supports old receipts but rejects inline photos, URLs and malformed image references', () => {
    const saved = { version: 1, completed: ['aiven', 'caian'] } as const;
    const state = { ...saved, completed: [...saved.completed] };
    expect(() => validateChristmas(state)).not.toThrow();
    for (const photo of ['', 'data:image/png;base64,AAAA', 'https://invalid.example/', 'blobref:', 'blobref:b_abc/def', 'blobref:pool_xyz']) {
        expect(() => validateChristmas({ ...state, photo })).toThrow();
    }
    expect(() => validateChristmas({ ...state, completed: ['caian'], photo: 'blobref:b_123' })).toThrow();
});

it('keeps one immutable print on simultaneous and repeated shots, and protects it from orphan collection', async () => {
    const before = new Set(await DB.listBlobAssetIds());
    const [first, second] = await Promise.all(['first', 'second'].map(key => saveChristmasPhoto(picture(key))));
    expect(first).toBe(second);
    expect(await saveChristmasPhoto(picture('another'))).toBe(first);
    const saved = readFishingMarketState().kanataChristmas;
    expect(saved).toEqual({ ...ready().kanataChristmas, photo: first });
    const id = first.slice('blobref:'.length);
    await deleteBlobRef(first);
    expect(['first', 'second']).toContain(await (await getBlobForRef(first))?.text());
    expect((await DB.listBlobAssetIds()).filter(id => !before.has(id))).toEqual([id]);
});

it('requires both gifts and an active local Christmas day before creating a blob', async () => {
    const put = vi.spyOn(DB, 'putBlobAsset');
    localStorage.setItem(FISHING_MARKET_STORAGE_KEY, JSON.stringify({ ...ready(), kanataChristmas: { version: 1, completed: ['aiven'] } }));
    await expect(saveChristmasPhoto(picture('one'))).rejects.toThrow('两份');
    localStorage.setItem(FISHING_MARKET_STORAGE_KEY, JSON.stringify(ready()));
    await expect(saveChristmasPhoto(picture(''))).rejects.toThrow('重新拍摄');
    vi.setSystemTime(new Date(2026, 11, 26));
    await expect(saveChristmasPhoto(picture('late'))).rejects.toThrow('已关闭');
    expect(put).not.toHaveBeenCalled();
});

it.each(['midnight', 'hidden', 'restored', 'incomplete'] as const)('rechecks %s after image creation and cleans up a rejected shot', async change => {
    const put = DB.putBlobAsset;
    const before = await DB.listBlobAssetIds();
    vi.spyOn(DB, 'putBlobAsset').mockImplementationOnce(async (id, blob) => {
        await put(id, blob);
        if (change === 'midnight') vi.setSystemTime(new Date(2026, 11, 26));
        if (change === 'hidden') patchSARClubState({ npcPreference: 'hide' });
        if (change === 'restored') localStorage.setItem(FISHING_MARKET_STORAGE_KEY, JSON.stringify(ready(52)));
        if (change === 'incomplete') localStorage.setItem(FISHING_MARKET_STORAGE_KEY, JSON.stringify(createFishingMarketState(34)));
    });
    await expect(saveChristmasPhoto(picture(change))).rejects.toThrow();
    expect(readFishingMarketState().kanataChristmas?.photo).toBeUndefined();
    expect(await DB.listBlobAssetIds()).toEqual(before);
});

it('keeps the photo identity through text backup and restores it with a media supplement', async () => {
    const ref = await saveChristmasPhoto(picture('keepsake'));
    const full = collectSARLocalBackup();
    const text = sarTextBackup(full);
    expect(getSARChristmasPhotoRef()).toBe(ref);
    expect(text).toEqual(full);
    localStorage.removeItem(FISHING_MARKET_STORAGE_KEY);
    expect(getSARChristmasPhotoRef()).toBeUndefined();
    restoreSARLocalBackup(JSON.parse(JSON.stringify(text)), { replaceMissing: true });
    expect(getSARChristmasPhotoRef()).toBe(ref);
    expect(await (await getBlobForRef(ref))?.text()).toBe('keepsake');
});
