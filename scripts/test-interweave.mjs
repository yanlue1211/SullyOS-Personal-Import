import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
const {chromium}=createRequire(import.meta.url)('playwright');
const browser=await chromium.launch({headless:true});
try{for(const width of [320,390]){
 const context=await browser.newContext({viewport:{width,height:844},isMobile:true,hasTouch:true});const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto('http://127.0.0.1:5183/test/fixtures/interweave.html');await page.waitForFunction(()=>window.weaveQA?.ready);
 await page.getByRole('button',{name:/测试关系网/}).click();await page.getByLabel('人物关系图谱').waitFor();
 assert.equal(await page.locator('.iw-node').count(),7);assert.equal(await page.locator('.iw-edge').count(),21);await page.screenshot({path:`/tmp/interweave-graph-${width}.png`,fullPage:true});
 for(const label of ['双向视角','CP 图谱','粉圈图谱','人物关系']){await page.getByRole('button',{name:label,exact:true}).click();}
 await page.getByRole('button',{name:'粉圈图谱',exact:true}).click();assert.equal(await page.locator('.iw-edge').count(),0);
 await page.getByRole('button',{name:'人物关系',exact:true}).click();
 await page.locator('.iw-node').first().tap();await page.getByRole('button',{name:'人物档案 ›'}).click();
 assert.equal(await page.locator('input[type=checkbox]:checked').count(),2);
 await page.getByLabel('返回').click();await page.getByRole('button',{name:'关系资料',exact:true}).click();
 const first=page.locator('details.iw-card').first();await first.locator('summary').click();const textarea=first.locator('textarea').nth(2);await textarea.fill('手机连续编辑\n段落完整');const beforeWidth=await textarea.evaluate(e=>e.clientWidth);await page.setViewportSize({width,height:570});assert.equal(await textarea.evaluate(e=>e.clientWidth),beforeWidth);await page.setViewportSize({width,height:844});assert.equal(await textarea.evaluate(e=>e.clientWidth),beforeWidth);await page.getByRole('button',{name:'批量保存',exact:true}).click();
 await page.waitForFunction(async()=>JSON.stringify(await window.weaveQA.readState()).includes('手机连续编辑'));
 await page.reload();await page.waitForFunction(()=>window.weaveQA?.ready);assert((await page.evaluate(()=>window.weaveQA.readState())).networks[0].pairs.some(p=>Object.values(p.fields).includes('手机连续编辑\n段落完整')));
 await page.getByRole('button',{name:/测试关系网/}).click();await page.getByRole('button',{name:'管理',exact:true}).click();await page.getByRole('button',{name:'星夜',exact:true}).click();await page.getByRole('button',{name:'批量保存',exact:true}).click();assert.equal((await page.evaluate(()=>window.weaveQA.readState())).networks[0].theme,'night');
 assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));assert.deepEqual(errors,[]);console.log(`PASS ${width}px: seven nodes, 21 pairs, four views, multiple Char bindings, long edits/save/reload, themes, no horizontal overflow`);
 await page.screenshot({path:`/tmp/interweave-${width}.png`,fullPage:true});await context.close();
}}finally{await browser.close();}
