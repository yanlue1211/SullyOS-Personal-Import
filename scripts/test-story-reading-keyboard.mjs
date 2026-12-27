import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
import {mkdirSync} from 'node:fs';
const require=createRequire(import.meta.url),{chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
mkdirSync('test-results/starwish',{recursive:true});
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH});
try{
 for(const width of [320,390])for(const plain of [false,true]){
    const page=await browser.newPage({viewport:{width,height:844},isMobile:true,hasTouch:true});
    const errors=[];let requests=0;
    page.on('pageerror',e=>{errors.push(e.message);console.error('Story fixture pageerror:',e.stack||e.message);});
    page.on('request',r=>{if(/chat\/completions|instant-chat/.test(r.url()))requests++;});
    await page.goto('http://127.0.0.1:5199/test/fixtures/story-reading-keyboard.html'+(plain?'?plain':''));
    const reading=page.locator('main.story-session-reading'),composer=page.locator('footer textarea');
    await page.getByText('换一种写法',{exact:true}).waitFor().catch(async e=>{console.error({errors,body:await page.locator('body').innerText()});await page.screenshot({path:'test-results/starwish/story-wrap-failed-'+width+'-'+plain+'.png'});throw e;});
    await page.evaluate(()=>document.fonts.ready);
    await page.waitForFunction(()=>{const n=document.querySelector('main.story-session-reading');return n.scrollHeight>n.clientHeight;});
    // Compare actual character-to-line layout, independent of vertical scrolling.
    const snapshot=()=>reading.evaluate(n=>{
      const p=Array.from(n.querySelectorAll('article p')).sort((a,b)=>(b.textContent?.length||0)-(a.textContent?.length||0))[0];
      if(!p)throw Error('missing rendered story paragraph');
      const walker=document.createTreeWalker(p,NodeFilter.SHOW_TEXT);
      let textNode;const lines=[];
      const rect=p.getBoundingClientRect(),style=getComputedStyle(p);
      while((textNode=walker.nextNode())){
        for(let i=0;i<textNode.length;i++){
          const range=document.createRange();range.setStart(textNode,i);range.setEnd(textNode,i+1);
          const r=range.getBoundingClientRect();
          lines.push(Math.round(r.top-rect.top));
        }
      }
      return {width:n.clientWidth,paragraphWidth:rect.width,font:style.fontSize,lineHeight:style.lineHeight,lines,scrollbar:getComputedStyle(n,'::-webkit-scrollbar').display};
    });
    const before=await snapshot();assert(before.lines.length>100);assert.equal(before.scrollbar,'none');
    const unchanged=async label=>assert.deepEqual(await snapshot(),before,label);
    await composer.tap();await unchanged('focus before keyboard');
    await composer.fill('保留草稿');
    for(const h of [744,600,480,520,844]){
        await page.setViewportSize({width,height:h});
        await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
        await unchanged('keyboard height '+h);
    }
    await composer.evaluate(n=>n.blur());await unchanged('blur');
    await reading.evaluate(n=>{n.scrollTop=n.scrollHeight/3;});
    assert(await reading.evaluate(n=>n.scrollTop>0),'reader must remain scrollable');
    const paragraph=reading.locator('article p').first();
    await paragraph.scrollIntoViewIfNeeded();
    await paragraph.tap();await unchanged('tap story text');
    await composer.tap();await page.setViewportSize({width,height:500});
    await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
    await unchanged('second keyboard open');
    assert.equal(await composer.inputValue(),'保留草稿');
    assert.equal(requests,0);assert.deepEqual(errors,[]);
    await page.screenshot({path:'test-results/starwish/story-wrap-'+width+'-'+plain+'.png'});
    if(!plain)await reading.getByText('场景与补充',{exact:true}).last().tap();
    const summary=reading.getByText('幕后与余波',{exact:true}).last();
    await summary.scrollIntoViewIfNeeded();
    await composer.focus();
    await composer.evaluate(n=>n.addEventListener('blur',()=>document.documentElement.style.setProperty('--app-height','844px'),{once:true}));
    await summary.tap();
    assert(await summary.evaluate(n=>n.closest('details').open),'first tap after typing');
    await summary.tap();
    assert(!await summary.evaluate(n=>n.closest('details').open),'second tap closes');
    for(const label of ['更早一页','更新一页']){
        await reading.getByRole('button',{name:label}).last().tap();
        await page.waitForTimeout(400);
        assert.equal(await reading.evaluate(n=>n.scrollTop),0,label);
    }
    assert.equal(await composer.inputValue(),'保留草稿');
    assert.deepEqual(errors,[]);
    await page.close();console.log('PASS '+width+' plain='+plain+': stable character wrapping and width across focus, blur, resize and touch');
 }
 const desktop=await browser.newPage({viewport:{width:1000,height:844}});
 await desktop.goto('http://127.0.0.1:5199/test/fixtures/story-reading-keyboard.html');
 await desktop.getByText('换一种写法',{exact:true}).waitFor();
 assert.notEqual(await desktop.locator('main.story-session-reading').evaluate(n=>getComputedStyle(n,'::-webkit-scrollbar').display),'none');
 await desktop.close();
}finally{await browser.close();}
