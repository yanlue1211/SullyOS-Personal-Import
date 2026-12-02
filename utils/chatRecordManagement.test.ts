import { beforeEach, expect, it, vi } from 'vitest';
import { openDB } from './db';
import { transactionDone } from '../features/workroom/schema';
import { chatRecordPreviewText, countChatRecords, exportChatRecordText, readChatRecordPage, parseChatRecordText, importChatRecordText } from './chatRecordManagement';
import { formatChatTextExport } from './chatTextExport';
beforeEach(async()=>{
 const db=await openDB(),tx=db.transaction(['messages','characters','groups'],'readwrite'),done=transactionDone(tx);
 for(const name of ['messages','characters','groups'])tx.objectStore(name).clear();
 tx.objectStore('characters').put({id:'page-role',name:'测试'});tx.objectStore('groups').put({id:'group',name:'群'});await done;
});
async function add(rows:any[]){const db=await openDB(),tx=db.transaction('messages','readwrite'),done=transactionDone(tx);for(const row of rows)tx.objectStore('messages').put(row);await done;}
const message=(id:number,patch:any={})=>({id,charId:'page-role',role:'user',type:'text',content:`正文${id}`,timestamp:1700000000000+id*1000,...patch});
it('pages fifty private records while excluding other characters and group records, without writes',async()=>{
 const rows=[...Array.from({length:121},(_,i)=>message(i+1)),message(122,{charId:'other',content:'其他角色秘密'}),message(123,{groupId:'group',content:'群聊秘密'})];await add(rows);
 expect(await countChatRecords({id:'page-role'})).toBe(121);
 const a=await readChatRecordPage({id:'page-role'}),b=await readChatRecordPage({id:'page-role'},a.messages[0].id),c=await readChatRecordPage({id:'page-role'},b.messages[0].id);
 expect(a.messages.map(m=>m.id)).toEqual(Array.from({length:50},(_,i)=>i+72));expect(b.messages[0].id).toBe(22);expect(b.messages).toHaveLength(50);expect(c.messages).toHaveLength(21);expect(c.hasMore).toBe(false);
 const db=await openDB();const actual=await new Promise<any[]>(resolve=>{const req=db.transaction('messages').objectStore('messages').getAll();req.onsuccess=()=>resolve(req.result);});expect(actual).toEqual(rows);
});
it('exports globally by timestamp across pages and preserves voice summaries, archive and visibility metadata',async()=>{
 const rows=[...Array.from({length:55},(_,i)=>message(i+1,{timestamp:1700000000000+(60-i)*1000})),message(56,{type:'audio',content:'blobref:secret',metadata:{audioDescription:'轻轻说话'}}),message(57,{content:'不要导出',metadata:{source:'call'}}),message(58,{content:'归档内容',isArchived:true})];await add(rows);
 const text=await exportChatRecordText({id:'page-role'});expect(text).toBe(formatChatTextExport(rows as any));expect(text).toContain('[真实语音] 轻轻说话');expect(text).toContain('归档内容');expect(text).not.toContain('不要导出');expect(text).not.toContain('blobref:');
 expect(chatRecordPreviewText(rows[55] as any)).toBe('[真实语音] 轻轻说话');expect(chatRecordPreviewText(message(1,{type:'image',content:'data:image/png;base64,private'}) as any)).toBe('[图片 / 附件]');
});
it('exports only the selected group while retaining read-only raw metadata',async()=>{
 await add([message(1,{groupId:'group',content:'本群'}),message(2,{groupId:'other-group',content:'别群'}),message(3,{content:'私聊'})]);
 const page=await readChatRecordPage({id:'group',group:true});expect(page.messages).toHaveLength(1);expect(page.messages[0].groupId).toBe('group');
 const text=await exportChatRecordText({id:'group',group:true});expect(text).toContain('本群');expect(text).not.toContain('别群');expect(text).not.toContain('私聊');
});
it('round trips multiline TXT, appends with new IDs and leaves original record unchanged',async()=>{
 const row=message(1,{content:'first\nsecond\n\nthird'});await add([row]);const text=formatChatTextExport([row as any]);expect(parseChatRecordText(text)[0].content).toBe(row.content);
 await importChatRecordText({id:'page-role'},text);await importChatRecordText({id:'page-role'},text);expect(await countChatRecords({id:'page-role'})).toBe(3);
 const group={id:'group',group:true};await importChatRecordText(group,text);expect(await countChatRecords(group)).toBe(1);expect(await countChatRecords({id:'page-role'})).toBe(3);
});
it('rejects invalid dates, unknown format or deleted owners without writing',async()=>{
 for(const text of ['invalid','[2026-02-31 12:00:00] User: invalid'])expect(()=>parseChatRecordText(text)).toThrow();
 await expect(importChatRecordText({id:'deleted'},'[2026-02-28 12:00:00] User: text')).rejects.toThrow(/已删除/);expect(await countChatRecords({id:'deleted'})).toBe(0);
});
it('rolls back a mid-write import failure without touching existing history',async()=>{
 await add([message(1)]);const db=await openDB(),store=db.transaction('messages').objectStore('messages'),proto=Object.getPrototypeOf(store),original=proto.add;let calls=0;
 const spy=vi.spyOn(proto,'add').mockImplementation(function(this:IDBObjectStore,...args:any[]){if(++calls===2)throw new Error('模拟磁盘写失败');return original.apply(this,args);});
 try{await expect(importChatRecordText({id:'page-role'},'[2026-02-28 12:00:00] User: a\n\n[2026-02-28 12:01:00] AI: b')).rejects.toThrow(/写失败/);}finally{spy.mockRestore();}
 expect(await countChatRecords({id:'page-role'})).toBe(1);expect((await readChatRecordPage({id:'page-role'})).messages[0].content).toBe('正文1');
});
