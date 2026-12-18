import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const browser = await chromium.launch({headless:true});
try {
 const page = await browser.newPage({viewport:{width:390,height:844}});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto('http://127.0.0.1:5177/test/fixtures/group-chat-input.html');
 await page.getByText('群聊列表',{exact:true}).waitFor();
 await page.evaluate(async()=>{
   const {DB}=await import('/utils/db.ts');
   await DB.saveGroup({id:'date-qa',name:'日期回归群',members:[],createdAt:1});
   for (const [i,ts] of [new Date(2025,11,31,23,59).getTime(),new Date(2026,0,1,0,1).getTime()].entries())
     await DB.saveMessage({charId:'user',groupId:'date-qa',role:'user',type:'text',content:`跨年消息${i}`,timestamp:ts});
   localStorage.setItem('os_theme',JSON.stringify({...JSON.parse(localStorage.getItem('os_theme')||'{}'),chatShowTimestamp:'always',chatTimestampPosition:'below'}));
 });
 await page.reload();await page.getByText('日期回归群',{exact:true}).click();
 await page.getByText('跨年消息1',{exact:true}).waitFor();
 const dates=await page.locator('.sully-chat-day-divider time').evaluateAll(nodes=>nodes.map(n=>n.getAttribute('datetime')));
 assert.deepEqual(dates,['2025-12-31','2026-01-01']);
 for(const width of [390,320]){
   await page.setViewportSize({width,height:740});
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
   assert.equal(await page.locator('.sully-chat-day-divider time').count(),2);
 }
 assert.deepEqual(errors,[]);
 console.log('PASS: real group history keeps two original dates across midnight at 320/390');
}finally{await browser.close();}
