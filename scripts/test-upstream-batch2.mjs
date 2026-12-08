import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
const require=createRequire(import.meta.url);const{chromium}=require('playwright');
const browser=await chromium.launch({headless:true});
try{
 for(const width of [320,390]){
  const context=await browser.newContext({viewport:{width,height:844},isMobile:true,hasTouch:true});
  const page=await context.newPage(),errors=[];page.on('pageerror',error=>errors.push(error.message));
  await page.goto('http://127.0.0.1:5183/test/fixtures/upstream-batch2.html?surface=gallery');
  const image=page.getByAltText('相册测试',{exact:true});await image.waitFor();
  await page.waitForFunction(()=>{const img=document.querySelector('img[alt="相册测试"]');return img?.complete&&getComputedStyle(img).opacity==='1';});
  const cover=await image.evaluate(img=>({background:getComputedStyle(img.parentElement).backgroundColor,gradients:[...img.parentElement.children].filter(el=>el.style.backgroundImage.includes('gradient')).length}));
  assert.equal(cover.background,'rgb(255, 255, 255)');assert.equal(cover.gradients,0);
  await page.goto('http://127.0.0.1:5183/test/fixtures/upstream-batch2.html');
  await page.getByText('预览 (Preview)',{exact:true}).waitFor();
  assert.equal(await page.locator('.h-64 img').count(),0,'background-only settings must not add an avatar sprite');
  const section=page.locator('details').filter({has:page.getByText('背景 (Background)',{exact:true})});
  await section.locator('summary').click();
  const reset=section.getByRole('button',{name:'恢复默认背景',exact:true});await reset.click();
  const dialog=page.getByRole('dialog').filter({has:page.getByRole('heading',{name:'恢复默认背景？',exact:true})});await dialog.waitFor();
  await dialog.getByRole('button',{name:'取消',exact:true}).click();
  assert(await reset.isVisible());
  await reset.click();await dialog.getByRole('button',{name:'恢复默认',exact:true}).click();
  await reset.waitFor({state:'detached'});
  assert.equal(await page.evaluate(async()=>{const{DB}=await import('/utils/db.ts');return(await DB.getCharacter('batch2-char')).dateBackground;}),'');
  await page.goto('http://127.0.0.1:5183/test/fixtures/upstream-batch2.html?surface=session');
  await page.waitForFunction(()=>document.querySelector('#root')?.children.length>0);
  await page.waitForTimeout(200);
  assert.equal(await page.locator('img').evaluateAll(imgs=>imgs.filter(img=>img.className.includes('max-h-full')||img.className.includes('mb-64')).length),0,'background-only session must not render fallback avatar');
  assert.deepEqual(errors,[]);await context.close();
 }
 console.log('PASS 320/390: loaded album white backing, no fallback avatar over background, reset cancel/confirm with real IndexedDB.');
}finally{await browser.close();}
