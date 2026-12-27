import { expect, it } from 'vitest';
import { DB, openDB } from './db';
import { createV2ArrayFieldWriter } from './backupFormat';
import { luckinToolsToOpenAI, buildLuckinChatSystemBlock } from './luckinToolBridge';
import { clearLuckinLocations, fillLuckinLocation, findLuckinStoreLocation, redactLuckinResult, setLuckinSessionLocation, withoutLuckinLocation } from './luckinLocation';

const point = { longitude: 113.123456, latitude: 23.654321 };
const store = { longitude: 113.07, latitude: 23.50, deptName: '门店', deptId: 83 };
const card = { type:'luckin_card', role:'assistant', charId:'luckin', content:'queryShopList', timestamp:123,
    metadata:{luckinLoc:point, luckinToolArgs:point, luckinToolRawText:JSON.stringify(point), luckinToolResult:[{...store,distance:1.3921},point]} };
it('redacts results, backup and history while preserving public store data and the original row',async()=>{
    const rows:string[] = [];
    const writer=createV2ArrayFieldWriter({file:(_path:string,s:string)=>rows.push(s)} as any,'messages');
    await writer.append([card]); await writer.finish();
    expect(rows.join('')).toContain('门店');
    expect(rows.join('')).not.toMatch(/123456|654321|1\.3921|luckinLoc|RawText/);
    expect(card.metadata.luckinLoc).toEqual(point);
    expect(findLuckinStoreLocation(83,[card])).toEqual({longitude:113.07,latitude:23.5});
    expect(withoutLuckinLocation({type:'text',metadata:point}).metadata).toBe(point);
});
it('only fills location on outgoing tool calls and removes it from schema and model responses',()=>{
    setLuckinSessionLocation(point);
    const args = fillLuckinLocation('queryShopList',{deptName:'门店'})!;
    expect(args).toMatchObject(point);
    expect(JSON.stringify(redactLuckinResult({error:JSON.stringify(args),data:point},args))).not.toMatch(/123456|654321/);
    const schema=luckinToolsToOpenAI([{name:'queryShopList',inputSchema:{type:'object',properties:point,required:Object.keys(point)}} as any]);
    expect(JSON.stringify(schema)).not.toMatch(/longitude|latitude/);
    expect(buildLuckinChatSystemBlock({active:true,cityName:'广州',...point},[card] as any,'用户')).not.toMatch(/123456|654321/);
    setLuckinSessionLocation(null);
    expect(fillLuckinLocation('createOrder',{})).toBeNull();
});
it('old rows remain intact until explicit clearing and new cards never store coordinates',async()=>{
    const db=await openDB();
    await new Promise<void>((resolve,reject)=>{
        const tx=db.transaction('messages','readwrite');
        tx.objectStore('messages').add(card);
        tx.oncomplete=()=>resolve();tx.onabort=()=>reject(tx.error);
    });
    await DB.saveMessage(card as any);
    const before=await DB.getLuckinCards('luckin');
    expect(before[0].metadata).toHaveProperty('luckinLoc');
    expect(before[1].metadata).not.toHaveProperty('luckinLoc');
    expect(await clearLuckinLocations(db)).toBe(1);
    expect(await clearLuckinLocations(db)).toBe(0);
    const after=await DB.getLuckinCards('luckin');
    expect(after).toHaveLength(2);
    expect(JSON.stringify(after)).not.toMatch(/123456|654321/);
});
