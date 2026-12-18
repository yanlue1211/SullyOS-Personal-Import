import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
import {mkdirSync,readFileSync} from 'node:fs';
const require=createRequire(import.meta.url),{chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const browser=await chromium.launch({headless:true});mkdirSync('test-results/chat-records',{recursive:true});
try{for(const width of [320,390]){const page=await browser.newPage({viewport:{width,height:844}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
await page.goto(process.env.CHAT_RECORD_TEST_URL||'http://127.0.0.1:5199/test/fixtures/chat-record-manager.html');await page.waitForFunction(()=>window.recordQA?.ready);
await page.evaluate(async()=>{const db=await window.recordQA.openDB();await new Promise((resolve,reject)=>{const tx=db.transaction(['messages','characters','groups'],'readwrite');tx.objectStore('messages').clear();tx.objectStore('characters').put({id:'record-role',name:'测试角色'});tx.objectStore('groups').put({id:'record-group',name:'测试群'});for(let i=1;i<=121;i++)tx.objectStore('messages').put({id:i,charId:'record-role',role:i%2?'user':'assistant',type:'text',timestamp:1700000000000+i*1000,content:`原始正文 ${i}`});tx.objectStore('messages').put({id:122,charId:'other',role:'user',type:'text',timestamp:1700000000000,content:'其他角色私密'});for(let i=1;i<=55;i++)tx.objectStore('messages').put({id:200+i,charId:'record-role',groupId:'record-group',role:'assistant',type:'text',timestamp:1700000000000+i*1000,content:`群聊正文 ${i}`});tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);});});
// Reopen to read the newly seeded DB rather than changing live user data.
await page.getByRole('button',{name:'私聊',exact:true}).evaluate(e=>e.click());
await page.getByRole('button',{name:'查看聊天记录',exact:true}).click();await page.waitForFunction(()=>document.querySelectorAll('article').length===50);assert.equal(await page.locator('article').count(),50);assert(!(await page.locator('article').allTextContents()).join('').includes('其他角色私密'));
await page.getByRole('button',{name:'下一页',exact:true}).click();await page.waitForFunction(()=>document.querySelector('article')?.textContent.includes('原始正文 22'));await page.getByRole('button',{name:'下一页',exact:true}).click();await page.waitForFunction(()=>document.querySelectorAll('article').length===21);assert(await page.getByRole('button',{name:'下一页',exact:true}).isDisabled());
await page.screenshot({path:`test-results/chat-records/page-${width}.png`});
await page.getByRole('button',{name:'返回管理',exact:true}).click();
const txt='[2026-02-28 12:00:00] User: 导入的第一句\n第二行\n\n[2026-02-28 12:01:00] AI: <img src="https://example.invalid/should-not-load" onerror="window.recordInjected=true">仅文本';
const upload=()=>page.locator('input[type=file]').setInputFiles({name:'历史.txt',mimeType:'text/plain',buffer:Buffer.from(txt)});
await upload();await page.getByRole('button',{name:'取消',exact:true}).click();assert.equal(await page.evaluate(()=>window.recordQA.countChatRecords({id:'record-role'})),121);
await upload();await page.getByRole('button',{name:'确认导入',exact:true}).click();await page.getByRole('status').filter({hasText:'已导入 2 条'}).waitFor();assert.equal(await page.evaluate(()=>window.recordQA.countChatRecords({id:'record-role'})),123);
await page.getByRole('button',{name:'查看聊天记录',exact:true}).click();await page.waitForFunction(()=>document.querySelector('article')?.textContent.includes('原始正文 74'));assert.equal(await page.evaluate(()=>window.recordInjected),undefined);assert.equal(await page.locator('article img').count(),0);
await page.getByRole('button',{name:'返回管理',exact:true}).click();
const [download]=await Promise.all([page.waitForEvent('download'),page.getByRole('button',{name:'导出聊天记录',exact:true}).click()]);const exported=readFileSync(await download.path(),'utf8');assert(exported.includes('第二行'));assert(!exported.includes('其他角色私密'));assert(!exported.includes('群聊正文'));
await page.evaluate(async()=>{const db=await window.recordQA.openDB(),proto=Object.getPrototypeOf(db.transaction('messages').objectStore('messages')),original=proto.add;let count=0;proto.add=function(...args){if(++count===2){proto.add=original;throw new Error('模拟磁盘写失败');}return original.apply(this,args);};});
await upload();await page.getByRole('button',{name:'确认导入',exact:true}).click();await page.getByRole('status').filter({hasText:'模拟磁盘写失败'}).waitFor();assert.equal(await page.evaluate(()=>window.recordQA.countChatRecords({id:'record-role'})),123);
await page.getByRole('button',{name:'关闭',exact:true}).click();await page.getByRole('button',{name:'群聊',exact:true}).click();await page.getByRole('button',{name:'查看聊天记录',exact:true}).click();await page.waitForFunction(()=>document.querySelectorAll('article').length===50);assert((await page.locator('article').allTextContents()).every(s=>s.includes('群聊正文')));await page.getByRole('button',{name:'下一页',exact:true}).click();await page.waitForFunction(()=>document.querySelectorAll('article').length===5);
assert.deepEqual(errors,[]);await page.close();console.log(`PASS ${width}: real IDB paging, cancel/append, text-only HTML, export privacy, atomic rollback, group isolation`);
}}finally{await browser.close();}
