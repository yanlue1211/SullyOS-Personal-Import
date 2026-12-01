import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
const {chromium}=await import(pathToFileURL(process.env.DIAG_PLAYWRIGHT_MODULE).href);
const browser=await chromium.launch({executablePath:process.env.DIAG_CHROMIUM_EXECUTABLE||undefined,args:['--no-sandbox']});
try{
 for(const width of [320,390]){
  const page=await browser.newPage({viewport:{width,height:844},isMobile:true,hasTouch:true});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.addInitScript(()=>{Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async()=>{throw Error('clipboard blocked')}}});document.execCommand=()=>false;});
  await page.goto('http://127.0.0.1:5183/test/fixtures/personal-diagnostics.html');
  await page.getByRole('button',{name:'查看报错',exact:true}).click();
  await page.getByText('音迹身份验证失败（×2）',{exact:true}).waitFor();
  await page.getByText('请检查音频设置里的Key。',{exact:true}).waitFor();
  await page.getByRole('button',{name:'复制全部',exact:true}).click();
  const raw=await page.getByLabel('手动复制全部日志').inputValue();
  assert.equal(JSON.parse(raw).count,2);assert.ok(JSON.parse(raw).build);assert.ok(!raw.includes('abcdefghijklmnopqrstuvwxyz'));
  await page.getByRole('button',{name:'关闭',exact:true}).click();
  assert.equal(await page.getByRole('button',{name:'查看报错',exact:true}).count(),0);
  await page.evaluate(()=>window.diagnosticTest.add());
  await page.getByRole('button',{name:'查看报错',exact:true}).waitFor();
  await page.evaluate(()=>window.diagnosticTest.passive());
  await page.getByRole('button',{name:'查看报错',exact:true}).waitFor({state:'detached'});
  assert.equal(await page.getByRole('button',{name:'查看报错',exact:true}).count(),0);
  await page.getByText(/本次运行错误记录（/).click();
  const settingsRaw=await page.getByLabel('本次运行错误记录',{exact:true}).inputValue();
  assert.equal(JSON.parse(settingsRaw).count,1);assert.ok(!settingsRaw.includes('abcdefghijklmnopqrstuvwxyz'));
  await page.getByRole('button',{name:'打开长报错',exact:true}).click();
  await page.getByRole('button',{name:'复制',exact:true}).click();
  await page.getByText('自动复制受限，请长按下方详情框手动全选复制。',{exact:true}).waitFor();
  const details=await page.locator('pre').last().innerText();
  assert.ok(details.includes('版本:'));assert.ok(!details.includes('abcdefghijklmnopqrstuvwxyz'));
  await page.getByRole('button',{name:'关闭',exact:true}).click();
  assert.match(await page.getByTestId('chat-error').innerText(),/SYSTEM ERROR/);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  assert.deepEqual(errors,[]);await page.close();
 }
 console.log('Personal diagnostics 320/390px: original UI, grouped counts, dismiss/new/passive alerts, complete redacted export, clipboard failure/manual fallback and preserved chat error passed.');
}finally{await browser.close();}
