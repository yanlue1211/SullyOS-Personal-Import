import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {pathToFileURL} from 'node:url';
import {mkdirSync} from 'node:fs';
const {chromium} = await import(pathToFileURL(process.env.DIAG_PLAYWRIGHT_MODULE).href);
const server=createServer((req,res)=>{if(req.url.startsWith('/visible'))res.setHeader('Access-Control-Allow-Origin','*');res.setHeader('Content-Type','application/javascript');res.end(`setTimeout(()=>{throw new Error('intentional-browser-diagnostic')},50)`);});
await new Promise(resolve=>server.listen(5184,'127.0.0.1',resolve));
const browser=await chromium.launch({executablePath:process.env.DIAG_CHROMIUM_EXECUTABLE||undefined,args:['--no-sandbox']});
mkdirSync('test-results/stability',{recursive:true});
try{
 for(const width of [320,390]){
  const page=await browser.newPage({viewport:{width,height:844}}),errors=[];page.on('pageerror',error=>errors.push(error.message));
  await page.addInitScript(()=>{Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:()=>new Promise((_,reject)=>{window.rejectLogCopy=()=>reject(Error('denied'));})}});document.execCommand=()=>false;});
  await page.goto('http://127.0.0.1:5183/test/fixtures/personal-diagnostics.html');
  await page.getByRole('button',{name:'查看报错',exact:true}).click();
  await page.getByRole('button',{name:'复制全部',exact:true}).click();
  await page.evaluate(()=>{window.diagnosticTest.burst(20);window.rejectLogCopy();});
  const field=page.getByLabel('手动复制全部日志');await field.waitFor();
  const snapshot=await field.inputValue();assert.equal(JSON.parse(snapshot).count,2);
  await field.focus();await field.evaluate(el=>el.setSelectionRange(0,20));
  await page.evaluate(()=>window.diagnosticTest.burst(3));
  assert.equal(await field.inputValue(),snapshot);assert.equal(await field.evaluate(el=>el.selectionEnd),20);
  assert.equal(await page.evaluate(()=>window.diagnosticTest.items.find(x=>x.context?.runtime?.opaque).occurrences),23);
  await page.getByRole('button',{name:'关闭',exact:true}).click();
  assert.equal(await page.getByRole('button',{name:'查看报错',exact:true}).count(),0);
  await page.evaluate(()=>window.diagnosticTest.reset());
  // React commits reset asynchronously. Do not mistake the previous burst for the new script error.
  await page.waitForFunction(()=>window.diagnosticTest.items.length===0);
  await page.evaluate(()=>window.diagnosticTest.loadScript(false));
  await page.waitForFunction(()=>window.diagnosticTest.items.some(x=>x.context?.runtime?.opaque));
  await page.evaluate(()=>window.diagnosticTest.loadScript(true));
  await page.waitForFunction(()=>window.diagnosticTest.items.some(x=>x.context?.runtime?.filename?.endsWith('visible.js')));
  const logs=await page.evaluate(()=>window.diagnosticTest.items);
  assert.equal(logs.filter(x=>x.context.runtime.opaque).length,1);
  const visible=logs.find(x=>x.context.runtime.filename?.endsWith('visible.js'));
  assert.match(visible.detail,/intentional-browser-diagnostic/);assert.equal(visible.context.runtime.errorObject,true);
  assert.equal(errors.length,2);await page.screenshot({path:`test-results/stability/diagnostics-${width}.png`});await page.close();
  const revision=await browser.newPage({viewport:{width,height:844}});const revisionErrors=[];revision.on('pageerror',e=>revisionErrors.push(e.message));
  await revision.goto('http://127.0.0.1:5183/test/fixtures/approved-integration.html');
  await revision.getByRole('button',{name:'打开对话校准'}).click();
  const dialog=revision.getByRole('dialog',{name:'对话校准'});await dialog.waitFor();
  assert.equal(await dialog.evaluate(el=>el.classList.contains('memory-repair-root')),true);
  assert.equal(await dialog.locator('.memory-action-primary').evaluate(el=>getComputedStyle(el).minHeight),'46px');
  await dialog.getByRole('textbox').fill('回应新的问题');await dialog.getByRole('button',{name:'生成候选回复'}).click();
  await dialog.getByText('候选回复：回应新的问题').waitFor();
  await dialog.locator('summary').filter({hasText:'此刻心声'}).click();await dialog.getByText('不说出口的新想法',{exact:true}).waitFor();
  await revision.screenshot({path:`test-results/stability/revision-${width}.png`});
  const rect=await dialog.boundingBox();assert.ok(rect.x>=0&&rect.width<=width);
  assert.equal(await revision.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  await dialog.getByRole('button',{name:'采用新版'}).click();await dialog.waitFor({state:'detached'});
  assert.equal(await revision.locator('[data-current]').textContent(),'候选回复：回应新的问题');
  assert.deepEqual(revisionErrors,[]);await revision.close();
  console.log(`PASS ${width}: real cross-origin opaque/visible errors, aggregated counts, uninterrupted manual snapshot, original author surface and heart preview/accept`);
 }
 // Empty isolated profile: exercise the real OSProvider / PhoneShell boot and unlock path.
 const boot=await browser.newPage({viewport:{width:390,height:844}}),bootErrors=[];
 boot.on('pageerror',error=>bootErrors.push(error.message));
 await boot.route('**/*',route=>new URL(route.request().url()).hostname==='127.0.0.1'?route.continue():route.fulfill({status:204,body:''}));
 await boot.addInitScript(()=>localStorage.setItem('sullyos_deployment_notice_v1_accepted','1'));
 await boot.goto('http://127.0.0.1:5183/',{waitUntil:'domcontentloaded',timeout:120000});
 await boot.getByText('Tap to Unlock',{exact:true}).waitFor({timeout:120000});
 await boot.getByText('Tap to Unlock',{exact:true}).click();
 await boot.getByText('Tap to Unlock',{exact:true}).waitFor({state:'detached'});
 await boot.waitForTimeout(3000);
 assert.deepEqual(bootErrors,[]);
 await boot.screenshot({path:'test-results/stability/boot-unlock.png'});await boot.close();
 console.log('PASS real PhoneShell empty-profile boot/unlock: no unhandled page errors (not user-device or paid-model validation)');
}finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
