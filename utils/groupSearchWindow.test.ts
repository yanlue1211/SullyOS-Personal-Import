import {it,expect} from 'vitest';
import {openDB} from './db';
import {groupSearchWindow} from './groupSearchWindow';
it('仅查看当前群的前后文，排除秘密和同成员私聊，边缘可继续',async()=>{
 const db=await openDB(),tx=db.transaction('messages','readwrite');
 for(let id=1;id<=200;id++) tx.objectStore('messages').put({id,charId:'a',groupId:id%2===0?'g':id%3?'other':undefined,type:id===98?'secret_note':'text',content:'test',timestamp:id});
 await new Promise<void>((ok,fail)=>{tx.oncomplete=()=>ok();tx.onabort=()=>fail(tx.error);});
 const p=await groupSearchWindow('g',100,2);
 expect(p.rows.map(m=>m.id)).toEqual([94,96,100,102,104]);
 expect(p.older&&p.newer).toBe(true);
 expect((await groupSearchWindow('g',2)).older).toBe(false);
 expect((await groupSearchWindow('g',200)).newer).toBe(false);
 expect((await groupSearchWindow('g',99)).rows.some(m=>m.id===99)).toBe(false);
});
