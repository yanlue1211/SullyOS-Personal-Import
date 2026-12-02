import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
import {mkdirSync} from 'node:fs';
const require=createRequire(import.meta.url),{chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const browser=await chromium.launch({headless:true});
mkdirSync('test-results/chat-photo',{recursive:true});
try { for(const width of [320,390]) {
    const page=await browser.newPage({viewport:{width,height:844}}),errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    await page.goto(process.env.CHAT_PHOTO_TEST_URL||'http://127.0.0.1:5199/test/fixtures/chat-photo-send.html');
    const png=Buffer.from(await page.evaluate(()=>{const c=document.createElement('canvas');c.width=1200;c.height=800;const x=c.getContext('2d');x.fillStyle='#74a98d';x.fillRect(0,0,1200,800);return [...Uint8Array.from(atob(c.toDataURL('image/png').split(',')[1]),c=>c.charCodeAt(0))];}));
    const input=page.locator('input[type=file][accept="image/*,video/*"]'),choice=page.getByRole('dialog',{name:'发送相册图片',exact:true});
    const upload=buffer=>input.setInputFiles({name:'测试.png',mimeType:'image/png',buffer});
    await upload(png);await choice.getByRole('button',{name:'取消',exact:true}).click();assert.equal(await page.evaluate(()=>window.photoQA.sent.length),0);
    await upload(png);assert.equal(await choice.getByRole('checkbox',{name:'发送原图',exact:true}).isChecked(),false);await choice.getByRole('button',{name:'发送',exact:true}).click();
    await page.waitForFunction(()=>window.photoQA.sent.length===1);let sent=await page.evaluate(()=>window.photoQA.sent[0]);assert.equal(sent.sourceHash,sent.storedHash);assert.equal(sent.width,1200);
    await page.getByRole('button',{name:'group-a',exact:true}).click();await upload(png);await choice.getByRole('button',{name:'发送',exact:true}).click();await page.waitForFunction(()=>window.photoQA.sent.length===2);sent=await page.evaluate(()=>window.photoQA.sent[1]);assert.equal(sent.type,'image/jpeg');assert.equal(sent.width,600);assert.equal(sent.height,400);
    const large=Buffer.alloc(5*1024*1024+1);png.copy(large);
    await upload(large);await choice.getByRole('checkbox',{name:'发送原图',exact:true}).check();await choice.getByRole('button',{name:'发送',exact:true}).click();
    const warning=page.getByRole('dialog').filter({has:page.getByRole('heading',{name:'发送原图提醒',exact:true})});await warning.waitFor();
    assert(await warning.evaluate(e=>{const r=e.querySelector('h3').getBoundingClientRect();return e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));}));
    await warning.getByRole('checkbox',{name:'不再提示',exact:true}).check();await warning.getByRole('button',{name:'取消',exact:true}).click();assert.equal(await page.evaluate(()=>localStorage.getItem('chat_original_photo_notice_dismissed')),null);assert(await choice.getByRole('checkbox',{name:'发送原图',exact:true}).isChecked());
    await choice.getByRole('button',{name:'发送',exact:true}).click();await warning.getByRole('checkbox',{name:'不再提示',exact:true}).check();await page.screenshot({path:`test-results/chat-photo/warning-${width}.png`});await warning.getByRole('button',{name:'仍然发送原图',exact:true}).click();await page.waitForFunction(()=>window.photoQA.sent.length===3);sent=await page.evaluate(()=>window.photoQA.sent[2]);assert.equal(sent.size,large.length);assert.equal(sent.sourceHash,sent.storedHash);assert.equal(sent.width,1200);
    await upload(png);assert(!(await choice.getByRole('checkbox',{name:'发送原图',exact:true}).isChecked()));await choice.getByRole('checkbox',{name:'发送原图',exact:true}).check();await choice.getByRole('button',{name:'发送',exact:true}).click();await page.waitForFunction(()=>window.photoQA.sent.length===4);assert.equal(await page.getByRole('dialog').count(),0);
    await upload(png);await page.getByRole('button',{name:'private-b',exact:true}).evaluate(e=>e.click());assert.equal(await page.getByRole('dialog').count(),0);assert.equal(await page.evaluate(()=>window.photoQA.sent.length),4);
    await input.setInputFiles({name:'clip.mp4',mimeType:'video/mp4',buffer:Buffer.from('test-video')});assert.deepEqual(await page.evaluate(()=>window.photoQA.videos),['clip.mp4']);assert.equal(await page.getByRole('dialog').count(),0);
    assert.deepEqual(await page.evaluate(()=>window.photoQA.errors),[]);assert.deepEqual(errors,[]);await page.close();console.log(`PASS ${width}: cancel, private bytes, group compression, original warning stacking/cancel/opt-out, >5MB exact storage, role change and video dispatch`);
} } finally {await browser.close();}
