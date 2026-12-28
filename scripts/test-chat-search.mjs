import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
const require=createRequire(import.meta.url),{chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const b=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox']});
try{for(const width of [320,390]){
 const page=await b.newPage({viewport:{width,height:740},isMobile:true,hasTouch:true});
 await page.route('**/*',r=>r.request().url().startsWith('http://127.0.0.1:5199/')?r.continue():r.abort());
 page.on('pageerror',e=>console.error(e.message));
 await page.goto('http://127.0.0.1:5199/test/fixtures/chat-record-manager.html',{timeout:120000});
 await page.waitForFunction(()=>window.recordQA?.ready,undefined,{timeout:90000});
 await page.evaluate(async()=>{
  const db=await window.recordQA.openDB(),tx=db.transaction('messages','readwrite');
  for(let i=1;i<=120;i++)tx.objectStore('messages').put({id:i,charId:i%2?'record-group':'record-role',groupId:i%2?'record-group':undefined,role:'assistant',type:'text',timestamp:new Date(2026,11,27,12,0).getTime(),content:(i%2?'群聊':'私聊')+'周末去海边 '+i});
  await new Promise((ok,no)=>{tx.oncomplete=ok;tx.onabort=no});
 });
 for(const group of [false,true]){
 await page.getByRole('button',{name:group?'群聊':'私聊',exact:true}).evaluate(e=>e.click());
 await page.getByRole('button',{name:'查找聊天记录',exact:true}).click();
 const box=page.getByLabel('搜索聊天内容或日期');
 await box.fill('12月27日 周末 海边');
 const li=page.locator('section[data-chat-dialog=history-search] li');
 await li.first().waitFor({timeout:10000});
 assert.equal(await li.count(),50);
 assert.equal((await li.allTextContents()).some(t=>t.includes(group?'私聊':'群聊')),false);
 await page.getByText('加载更多',{exact:true}).click();
 await page.waitForFunction(()=>document.querySelectorAll('section[data-chat-dialog=history-search] li').length===60);
 await li.first().getByRole('button').last().click();
 assert.equal(await page.evaluate(()=>window.target),group?119:120);
 await page.getByText('返回搜索结果',{exact:true}).click();
 assert.equal(await box.inputValue(),'12月27日 周末 海边');
 assert.equal(await li.count(),60);
 assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
 console.log('passed',width,group);
 await page.getByRole('button',{name:'返回',exact:true}).first().click();
 }
 await page.close();
}}finally{await b.close()}
