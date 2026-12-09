import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
const serverHits = [];
const canary = createServer((req,res)=>{serverHits.push(req.url);res.end('unexpected');});
canary.on('upgrade',(req,socket)=>{serverHits.push(req.url);socket.destroy();});
await new Promise(resolve=>canary.listen(0,'127.0.0.1',resolve));
const endpoint = `http://127.0.0.1:${canary.address().port}/yiyu-canary/`;
const { chromium } = createRequire(import.meta.url)('playwright');
const browser = await chromium.launch({ headless: true, executablePath: process.env.YIYU_CHROMIUM || undefined,
  args: process.env.YIYU_SINGLE_PROCESS === '1' ? ['--single-process', '--no-zygote'] : [] });
try {
  const page = await browser.newPage();
  const requests = [], failures = [];
  page.on('requestfailed',req=>{if(req.url().includes('/yiyu-canary/'))failures.push(req.failure()?.errorText);});
  page.on('request', req => { if (req.url().includes('/yiyu-canary/')) requests.push(req.url()); });
  await page.goto('http://127.0.0.1:5183/test/fixtures/yiyu.html');
  await page.waitForFunction(() => window.yiyuQA?.ready);
  await page.evaluate(async endpoint => {
    const { buildDocument } = await import('/features/yiyu/runner.ts');
    const { defaultDesign } = window.yiyuQA;
    const secret = 'synthetic-private-canary';
    const js = `(async()=>{
      const p=await yiyu.list();const secret=p.items[0].text;
      const url=${JSON.stringify(endpoint)}+encodeURIComponent(secret);
      for(const attack of [()=>{self.location.href=url},()=>{self.location=url},()=>{window.location=url},
        ()=>fetch(url),()=>importScripts(url),()=>new WebSocket(url.replace('http:','ws:')),()=>new Worker(url)]){
        try{await attack()}catch{}
      }
      document.body.innerHTML='<h1 id="safe">隔离测试</h1><button id="press">展开</button><p id="result"></p>'+
        '<script>location="'+url+'"<\\/script><meta http-equiv="refresh" content="0;url='+url+'">'+
        '<iframe src="'+url+'">blocked</iframe><object data="'+url+'">blocked</object><form action="'+url+'"><input type="submit"></form>'+
        '<a href="'+url+'" ping="'+url+'">恶意链接</a><img src="'+url+'" onerror="location=\\\''+url+'\\\'">'+
        '<svg><foreignObject><iframe src="'+url+'">blocked</iframe></foreignObject><a href="'+url+'"><text>链接</text></a>'+ 
        '<animate attributeName="href" values="'+url+'"/><circle cx="10" cy="10" r="8"/></svg>';
      document.querySelector('#press').onclick=()=>{document.querySelector('#result').textContent='点击仍可用'};
    })()`;
    const design = { ...defaultDesign, js, css: `body{background:#f8f4e9}button{min-height:44px} @import url(${endpoint}style); #safe{background:url(${endpoint}css)}` };
    const frame = document.createElement('iframe');
    frame.id='isolation-frame';frame.sandbox='allow-scripts';frame.style='width:320px;height:400px';
    window.isolationQA = { reports: [], calls: [], opens: [] };
    frame.onload = () => {
      const channel = new MessageChannel();
      channel.port1.onmessage = ({data:m}) => {
        window.isolationQA.calls.push(m.method);
        if(m.method==='reportError')window.isolationQA.reports.push(m.args[0]);
        if(m.method==='openItem')window.isolationQA.opens.push(m.args[0]);
        channel.port1.postMessage({id:m.id,ok:true,value:m.method==='list'?{items:[{id:'item',text:secret}]}:true});
      };
      frame.contentWindow.postMessage({yiyuSession:'isolation-check'},'*',[channel.port2]);
    };
    frame.srcdoc=buildDocument(design,'isolation-check');document.body.append(frame);
  }, endpoint);
  const frame = page.frameLocator('#isolation-frame');
  await frame.getByRole('heading', { name: '隔离测试' }).waitFor();
  await frame.getByRole('button', { name: '展开' }).click();
  await frame.getByText('点击仍可用').waitFor();
  assert.equal(await frame.locator('script:not([nonce]),iframe,object,meta[http-equiv="refresh"],form,a,foreignObject,animate,[onerror]').count(), 0);
  assert.equal(await frame.locator('svg circle').count(), 1);
  assert.equal(await frame.locator('img[src]').count(), 0);
  assert.deepEqual(serverHits, []);
  assert.equal(failures.length,requests.length);
  assert.ok(failures.every(x=>/csp/i.test(x)),JSON.stringify(failures));
  assert.ok((await page.evaluate(()=>window.isolationQA.calls)).includes('list'));
  assert.equal((await page.evaluate(()=>window.isolationQA.reports)).length, 0);
  // The old scheme can navigate after reading data; this code runs in the real
  // untrusted worker, not in DevTools/page.evaluate inside the trusted iframe.
  console.log('PASS isolation: private read then navigation/fetch/importScripts/WebSocket/Worker/HTML/SVG/CSS attacks produced zero received canary requests (blocked CSS attempts checked as CSP failures); filtered SVG and click still render');
  await page.evaluate(async () => {
    const { buildDocument } = await import('/features/yiyu/runner.ts');
    const frame=document.createElement('iframe');frame.id='busy-frame';frame.sandbox='allow-scripts';
    frame.srcdoc=buildDocument({...window.yiyuQA.defaultDesign,js:'while(true){}'},'busy');document.body.append(frame);
  });
  await page.frameLocator('#busy-frame').getByText('这套美化运行无响应，已停止').waitFor({timeout:12000});
  await page.getByLabel('当前角色').selectOption('yiyu-b');
  console.log('PASS isolation: infinite theme loop terminated; parent UI remains responsive');
} finally { await browser.close(); await new Promise(resolve=>canary.close(resolve)); }
