import { afterEach, expect, it, vi } from 'vitest';
import { DB } from '../db';
import * as api from '../safeApi';
import { MemoryNodeDB } from './db';
import * as ui from './extractionReview';
import { getReliableMemoryPalaceHighWaterMark as progress } from './highWaterMark';
import { processNewMessages } from './pipeline';
import * as related from './relatedMemories';

let seq = 0;
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });
const reply = (content: string, finish_reason = 'stop') => ({ choices: [{message:{content},finish_reason}] });
const valid = '[{"room":"living_room","content":"一起去了海边","importance":5,"tags":["海边"]}]';
async function setup(count = 10) {
    const id = 'review-' + seq++;
    const config = { baseUrl:'https://test.invalid/v1', model:'test', apiKey:'test', dimensions:2 };
    await DB.saveCharacter({id, name:'C', memoryPalaceEnabled:true} as any);
    const add = (i: number) => DB.saveMessage({charId:id, role:'user',type:'text',content:'第'+i+'句', timestamp:1000+i} as any);
    for (let i=0; i<count; i++) await add(i);
    const last = (await DB.getMessagesByCharId(id,true)).at(-1)!.id;
    vi.spyOn(related,'fetchRelatedMemoriesForExtraction').mockResolvedValue([]);
    const review = vi.spyOn(ui,'reviewExtraction').mockResolvedValue('accept');
    const request = vi.spyOn(api,'safeFetchJson').mockResolvedValue(reply('[]'));
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ data:[{index:0, embedding:[1,0]}] })));
    const run = (force=true) => processNewMessages([],id,'C',config,config,'U',force,undefined,{drainBuffer:true,requireAllBatches:true});
    return { id, last, add, review, request, run };
}
it('empty review rechecks only the original rows, locks concurrent calls and commits once',async()=>{
    const {id,last,add,review,request,run} = await setup();
    review.mockImplementationOnce(async()=>{
        expect(await progress(id)).toBe(0);
        expect((await run())?.skipReason).toBe('lock');
        await add(999);
        return 'retry';
    });
    await run();
    expect(review).toHaveBeenCalledTimes(2);
    expect(request).toHaveBeenCalledTimes(2);
    expect(request.mock.calls[0][1].body).toEqual(request.mock.calls[1][1].body);
    expect(await progress(id)).toBe(last);
});
it.each(['','[{}]','[{"room":"living_room","content":" "}]',valid.slice(0,-1),'bad []'])('malformed %s never reaches review', async raw=>{
    const { id,review,request,run } = await setup();
    request.mockResolvedValue(reply(raw));
    expect((await run())?.batches[0].ok).toBe(false);
    expect(review).not.toHaveBeenCalled();
    expect(await progress(id)).toBe(0);
});
it('a later timeout prevents all writes, automatic runs wait 30 minutes and manual retries bypass the delay',async()=>{
    const {id,review,request,run,last} = await setup(251);
    request.mockResolvedValueOnce(reply(valid)).mockRejectedValueOnce(Error('timeout'));
    await run(false);
    expect(review).not.toHaveBeenCalled();
    expect(await MemoryNodeDB.getByCharId(id)).toHaveLength(0);
    expect(await progress(id)).toBe(0);
    expect((await run(false))?.skipReason).toBe('cooldown');
    const now = Date.now();
    const clock = vi.spyOn(Date,'now').mockReturnValue(now + 1800001);
    expect(ui.extractionDeferred(id)).toBe(false);
    clock.mockRestore();
    await run();
    expect(await progress(id)).toBe(last);
    expect(ui.extractionDeferred(id)).toBe(false);
});
it('cancel leaves candidates unwritten, explicit approval saves them once', async()=>{
    const {id,last,request,review,run} = await setup();
    request.mockResolvedValue(reply(valid));
    review.mockResolvedValueOnce('cancel');
    await run();
    expect(await progress(id)).toBe(0);
    expect(await MemoryNodeDB.getByCharId(id)).toHaveLength(0);
    expect((await run())?.stored).toBe(1);
    await run();
    expect(await progress(id)).toBe(last);
    expect(await MemoryNodeDB.getByCharId(id)).toHaveLength(1);
});
it('stale review cannot commit even after embedding', async()=>{
    const {id,request,review,run} = await setup();
    request.mockResolvedValue(reply(valid));
    review.mockImplementationOnce(async()=>{
        const [row] = await DB.getMessagesByCharId(id,true);
        await DB.updateMessage(row.id,'改过');
        return 'accept';
    });
    await run();
    expect(await progress(id)).toBe(0);
    expect(await MemoryNodeDB.getByCharId(id)).toHaveLength(0);
});
