import { prepareStickerPackExport } from './emojiExport';
import { beforeEach, expect, it } from 'vitest';
import JSZip from 'jszip';
import { DB } from './db';
import { getBlobForRef } from './blobRef';
import { importSticker, newPersonalGroup, openStickerFiles, prepareStickerImport, moveStickers } from './emojiLibrary';
import { ChatPrompts } from './chatPrompts';
import { buildEmojiContextStr } from './groupChat/prompts';
const gif = new Blob(['GIF89a' + 'a'.repeat(180000)], {type:'image/gif'});
beforeEach(async () => { for (const e of await DB.getEmojis()) await DB.deleteEmoji(e.name); for (const c of await DB.getEmojiCategories()) await DB.deleteEmojiCategory(c.id); });
it('keeps large originals exactly and imports duplicate names without overwriting, sharing bytes safely', async () => {
 const g = newPersonalGroup('自己的收藏'); const item={name:'完整表情包名称',group:g.name,read:async()=>gif};
 const prepared=await prepareStickerImport(item);expect(prepared.compact).toBeUndefined();expect(prepared.size).toBe(gif.size);
 expect(await importSticker(item,g,true,new Map())).toEqual({name:item.name,duplicate:false});
 expect(await importSticker(item,g,false,new Map())).toEqual({name:item.name,duplicate:true});
 expect(await importSticker({...item,read:async()=>new Blob(['GIF89a-other'],{type:'image/gif'})},g,false,new Map())).toEqual({name:item.name+' 2',duplicate:false});
 const rows=await DB.getEmojis();expect(rows).toHaveLength(2);const original=rows.find(e=>e.name===item.name)!;
 expect(await (await getBlobForRef(original.url))!.text()).toBe(await gif.text());
 await DB.saveMessage({id:9001,charId:'A',role:'user',type:'emoji',content:original.url,timestamp:1} as any);
 expect(await DB.deleteScannedEmojis([original])).toBe(1);expect(await getBlobForRef(original.url)).not.toBeNull();
});
it('rejects stale rename/deletion/move targets and preserves replacement data', async () => {
 await DB.saveEmojiCategory({id:'a',name:'A'});await DB.saveEmojiCategory({id:'b',name:'B'});
 await DB.saveEmoji('完整名称','https://example.com/old.gif','a'); const [old]=await DB.getEmojis();
 await DB.saveEmoji(old.name,'https://example.com/new.gif','a');
 await expect(DB.renameEmoji(old.name,'新名',old.url)).rejects.toThrow('变更');
 expect(await DB.deleteScannedEmojis([old])).toBe(0);expect(await moveStickers([old],'b')).toBe(0);
 expect((await DB.getEmojis())[0].url).toContain('new.gif');
 await expect(importSticker({name:'x',group:'x',url:'https://example.com/x.gif'},{id:'gone',name:'gone'},false,new Map())).rejects.toThrow('删除');
});
it('only-self folders are excluded from private, proactive and group model lists', () => {
 const cats=[{id:'own',name:'我的',personalOnly:true},{id:'a',name:'A专用',allowedCharacterIds:['A']},{id:'pub',name:'通用'}];
 const rows=cats.map(c=>({name:c.name+'完整表情',url:'https://example.com/a.gif',categoryId:c.id}));
 expect(ChatPrompts.filterVisibleEmojis(rows,cats,'A').emojis.map(e=>e.name)).toEqual(['A专用完整表情','通用完整表情']);
 expect(buildEmojiContextStr(rows,cats,['A'])).not.toContain('我的完整表情');expect(buildEmojiContextStr(rows,cats,['B'])).not.toContain('A专用完整表情');
});
it('opens both old original ZIP files and manifest packs with full names and original bytes', async () => {
 const zip=new JSZip();zip.file('猫猫/超长完整表情名称.gif',await gif.arrayBuffer());
 const opened=await openStickerFiles([new File([await zip.generateAsync({type:'arraybuffer'})],'旧表情.zip')]);
 expect(opened.items[0].name).toBe('超长完整表情名称');expect(await (await opened.items[0].read!()).text()).toBe(await gif.text());await opened.close();
});

it('a failed item leaves successful imports and old library unchanged', async () => {
 const g=newPersonalGroup('分批');
 await importSticker({name:'已成功',group:g.name,url:'https://example.com/good.gif'},g,true,new Map());
 await expect(importSticker({name:'失败',group:g.name,read:async()=>{throw new Error('read failed');}},g,false,new Map())).rejects.toThrow('read failed');
 expect((await DB.getEmojis()).map(e=>e.name)).toEqual(['已成功']);
});

it('reads an exported mixed group pack back with exact names, groups and original image bytes', async () => {
    const g=newPersonalGroup('收藏分组');await importSticker({name:'完整名称',group:g.name,read:async()=>gif},g,true,new Map());
    const row=(await DB.getEmojis())[0];
    const pack=await prepareStickerPackExport([row,{name:'外链名称',url:'https://example.test/remote.gif',categoryId:'remote'}],'分组包',[g,{id:'remote',name:'图床分组'}]);
    const opened=await openStickerFiles([new File([pack.blob],pack.fileName,{type:'application/zip'})]);
    expect(opened.items.map(e=>[e.name,e.group]).sort()).toEqual([['外链名称','图床分组'],['完整名称','收藏分组']]);
    expect(await (await opened.items.find(e=>e.name==='完整名称')!.read!()).text()).toBe(await gif.text());
    expect(opened.items.find(e=>e.name==='外链名称')!.url).toBe('https://example.test/remote.gif');await opened.close();
});
