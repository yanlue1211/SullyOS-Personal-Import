import {createRequire} from 'node:module';import assert from 'node:assert/strict';
const require=createRequire(import.meta.url),{chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const browser=await chromium.launch({headless:true});
try{
 const context=await browser.newContext({viewport:{width:390,height:844}});let starts=0;
 await context.route('https://v2.qr.weibo.cn/**',r=>r.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"/>'}));
 await context.route('https://proxy.test/weibo',r=>{const b=r.request().postDataJSON(),origin=new URL(r.request().headers().referer||'http://127.0.0.1:5197').origin;const session={version:2,origin,kind:b.action==='start'?'qr':'account',expires:Date.now()+86400000,uid:b.action==='start'?undefined:'123456',qrid:b.action==='start'?'fixture-qr':undefined,cookies:[{name:'SUB',value:'fixture-only',domain:'weibo.com',path:'/',hostOnly:false}]};if(b.action==='start'){starts++;return r.fulfill({json:{session,phase:'waiting',image:'https://v2.qr.weibo.cn/fixture.png'}});}if(b.action==='poll')return r.fulfill({json:{session,phase:'connected',uid:'123456',expires:session.expires}});return r.fulfill({json:{session:{...b.session,kind:'account'},profile:{uid:'123456',name:'测试',description:''}}});});
 const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto('http://127.0.0.1:5197/test/fixtures/call-weibo-fixes.html');
 const line=page.locator('[data-call-line]');await line.getByText('我在听，你接着说。',{exact:false}).waitFor();
 assert((await line.textContent()).includes('把手机拿近了一点。'));
 assert.equal(await line.locator('.sully-call-narration').count(),2);
 assert.equal(await page.evaluate(()=>window.callFixQA.parsed.voiceText),'我在听，你接着说。');assert.equal(await page.evaluate(()=>window.callFixQA.parsed.voiceIsVisible),true);
 assert(await page.evaluate(()=>{const Gate=window.callFixQA.ContinuousCallGate,g=new Gate();for(let i=0;i<200;i++)g.update(.003,40);if(g.hasSpeech)return false;for(let i=0;i<6;i++)g.update(.008,40);return g.hasSpeech;}));
 await page.getByLabel(/我了解登录凭据/).check();await page.getByRole('button',{name:'扫码连接微博',exact:false}).click();
 await page.getByText('微博已连接',{exact:true}).waitFor();assert.equal(starts,1);
 await page.evaluate(()=>sessionStorage.clear());await page.reload();await page.getByText('微博已连接',{exact:true}).waitFor();assert.equal(starts,1);
 const another=await context.newPage();await another.goto('http://127.0.0.1:5197/test/fixtures/call-weibo-fixes.html');await another.getByText('微博已连接',{exact:true}).waitFor();assert.equal(starts,1);
 for(const width of [390,320]){await page.setViewportSize({width,height:844});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);}
 await page.getByRole('button',{name:'断开连接',exact:true}).click();await another.getByRole('button',{name:'扫码连接微博',exact:false}).waitFor();
 assert.equal(await page.evaluate(()=>localStorage.getItem('sully:weibo-session:remembered:v2')),null);
 assert.deepEqual(errors,[]);console.log('PASS: real call renderer keeps dialogue/narration; breath gate; Weibo QR once, reload/new tab and disconnect at 320/390');
}finally{await browser.close();}
