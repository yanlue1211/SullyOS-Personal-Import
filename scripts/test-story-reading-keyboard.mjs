import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
import {mkdirSync} from 'node:fs';
const require=createRequire(import.meta.url),{chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
mkdirSync('test-results/starwish',{recursive:true});
const browser=await chromium.launch({headless:true});
try{
 for(const width of [320,390]){
    const page=await browser.newPage({viewport:{width,height:844},isMobile:true,hasTouch:true});
    const errors=[];let requests=0;
    page.on('pageerror',e=>errors.push(e.message));
    page.on('request',r=>{if(/chat\/completions|instant-chat/.test(r.url()))requests++;});
    await page.goto('http://127.0.0.1:5199/test/fixtures/story-reading-keyboard.html');
    const reading=page.locator('main.story-page-scroll'),composer=page.locator('footer textarea');
    await page.getByText('换一种写法',{exact:true}).waitFor();
    await page.waitForFunction(()=>{const n=document.querySelector('main.story-page-scroll');return n.scrollHeight-n.scrollTop-n.clientHeight<2;});
    const snapshot=()=>reading.evaluate(n=>({top:n.scrollTop,height:n.clientHeight,bottom:n.scrollHeight-n.clientHeight,header:document.querySelector('header').getBoundingClientRect().top,outer:window.scrollY,footer:document.querySelector('footer').getBoundingClientRect().bottom}));
    const before=await snapshot();assert(before.top>200);
    // Simulate shell height updates during an IME transition, with real focus.
    await composer.tap();await composer.fill('保留我的草稿');
    for(const h of [744,600,480,520,844]){
        await page.setViewportSize({width,height:h});
        await page.waitForFunction(h=>Math.abs(document.querySelector('footer').getBoundingClientRect().bottom-h)<2,h);
        await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
        const now=await snapshot();
        assert(Math.abs(now.top-Math.min(before.top,now.bottom))<=2,JSON.stringify({before,now,h}));
        assert.equal(now.outer,0);assert(Math.abs(now.header-before.header)<=1);
    }
    await composer.evaluate(n=>n.blur());
    await reading.evaluate(n=>n.scrollTop=350);
    await page.waitForFunction(()=>Math.abs(document.querySelector('main.story-page-scroll').scrollTop-350)<=1);
    await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
    await composer.tap();await page.setViewportSize({width,height:500});
    await page.waitForFunction(()=>Math.abs(document.querySelector('footer').getBoundingClientRect().bottom-500)<2);
    await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
    assert(Math.abs((await snapshot()).top-350)<=2);
    await reading.evaluate(n=>n.scrollTop=500);
    await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
    await composer.evaluate(n=>n.blur());await page.setViewportSize({width,height:844});
    await page.waitForFunction(()=>Math.abs(document.querySelector('footer').getBoundingClientRect().bottom-844)<2);
    await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
    assert(Math.abs((await snapshot()).top-500)<=2);
    assert.equal(await composer.inputValue(),'保留我的草稿');
    assert.equal(requests,0);assert.deepEqual(errors,[]);
    await page.screenshot({path:'test-results/starwish/story-keyboard-'+width+'.png'});
    await page.close();console.log('PASS '+width+': real story session, repeated focus/viewport resize, reading position and draft retained');
 }
}finally{await browser.close();}
