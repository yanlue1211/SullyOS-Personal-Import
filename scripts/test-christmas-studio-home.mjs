import {strict as assert} from 'node:assert';
import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE?pathToFileURL(process.env.PLAYWRIGHT_MODULE).href:'playwright');
const browser=await chromium.launch({headless:true,args:['--enable-unsafe-swiftshader'],...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{channel:process.env.BROWSER_CHANNEL||'msedge'})});
const base=process.env.CHRISTMAS_TEST_URL||'http://127.0.0.1:5186';
const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:1});
const page=await context.newPage(), errors=[];
page.on('pageerror',error=>errors.push(error.message));
page.setDefaultTimeout(60000);
try{
 const outfits=JSON.parse(await readFile('public/like520/vector-studio/wardrobeLooks.json','utf8')).filter(o=>o.name.startsWith('圣诞 · '));
 assert.equal(outfits.length,4);
 await page.goto(base+'/like520/vector-studio/index.html',{waitUntil:'domcontentloaded'});
 await page.locator('header:not([inert])').waitFor({state:'attached'});
 await page.locator('#topTabs button').filter({hasText:/^衣服$/}).or(page.getByRole('button',{name:'衣服',exact:true})).first().evaluate(e=>e.click());
 if(await page.locator('[data-clothing-slot="looks"]').count())await page.locator('[data-clothing-slot="looks"]').evaluate(e=>e.click());
 for(const outfit of outfits){
  await page.getByRole('button',{name:'套用'+outfit.name,exact:true}).evaluate(e=>e.click());
  await page.locator('#stage [data-figure-part]').first().waitFor({state:'attached'});
  const mounted=await page.locator('#stage [data-figure-part]').evaluateAll(items=>items.map(i=>i.dataset.figurePart.split(':')[0]));
  for(const id of Object.values(outfit.clothes).flat())assert.ok(mounted.includes(id),outfit.name+' '+id);
 }
 await page.goto(base+'/test/fixtures/home-activity-room.html',{waitUntil:'domcontentloaded'});
 await page.waitForFunction(()=>window.__homeEditor);
 const home=()=>page.evaluate(()=>window.__homeEditor.getState());
 const before=await home(), requestUrls=[];
 page.on('request',r=>{if(/christmas_.*\.glb/.test(r.url()))requestUrls.push(r.url())});
 await page.locator('.h3-home-map [data-action="activity-room"][data-value="christmas"]').click();
 await page.getByRole('button',{name:'取消',exact:true}).click();
 assert.deepEqual(await home(),before);assert.equal(requestUrls.length,0);
 await page.locator('.h3-home-map [data-action="activity-room"][data-value="christmas"]').click();
 await page.getByRole('button',{name:'确定',exact:true}).click();
 await page.waitForFunction(n=>window.__homeEditor.getState().rooms.length===n+1,before.rooms.length,{timeout:90000});
 const after=await home(), annex=after.rooms.at(-1);
 assert.equal(annex.activityRoom,'christmas');
 assert.deepEqual(after.rooms.slice(0,before.rooms.length),before.rooms);
 assert.ok(annex.items.some(i=>i.assetId==='christmas_tree'));
 assert.ok(requestUrls.some(url=>url.includes('christmas_tree.glb')));
 await page.locator('.h3-loading').waitFor({state:'hidden',timeout:90000});
 await page.reload({waitUntil:'domcontentloaded'});
 await page.waitForFunction(()=>window.__homeEditor);
 assert.deepEqual((await home()).rooms.at(-1),annex);
 assert.deepEqual(errors,[]);
 console.log('PASS: on 390px, each of four desktop-pet outfits wore all pieces; Christmas annex cancel/add/download/reload preserved existing rooms; no page errors');
}finally{await browser.close();}
