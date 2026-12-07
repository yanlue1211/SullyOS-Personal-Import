import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
import {setTimeout as delay} from 'node:timers/promises';
// Playwright 1.56 waitForFunction tests the Promise itself for truthiness.
// Await the actual IndexedDB read result on every iteration instead.
async function waitForPersisted(page, predicate, arg){
 const deadline=Date.now()+10000;
 do { if(await page.evaluate(predicate,arg)===true)return; await delay(30); } while(Date.now()<deadline);
 assert.fail('Expected IndexedDB value did not persist: '+predicate.toString());
}
const {chromium}=createRequire(import.meta.url)('playwright');
const browser=await chromium.launch({headless:true});
try{for(const width of [320,390,320,390,320,390]){
 const context=await browser.newContext({viewport:{width,height:844},isMobile:true,hasTouch:true});const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto('http://127.0.0.1:5183/test/fixtures/interweave.html');await page.waitForFunction(()=>window.weaveQA?.ready);
 await page.getByRole('button',{name:/测试关系网/}).click();await page.getByLabel('人物关系图谱').waitFor();
 assert.equal(await page.locator('.iw-node').count(),7);assert.equal(await page.locator('.iw-edge').count(),21);
 const initialRevision=await page.evaluate(async()=>(await window.weaveQA.readState()).revision);
 await page.locator('.iw-node').first().tap();await page.getByRole('button',{name:'双向视角',exact:true}).click();assert.equal(await page.getByText('A ⇄ B',{exact:true}).count(),0);assert.equal(await page.locator('.iw-relations .iw-relation').count(),6);
 await page.locator('.iw-edge').first().focus();assert.equal(await page.locator('.iw-edge').first().evaluate(e=>getComputedStyle(e).outlineStyle),'none');
 await page.getByRole('button',{name:'CP 图谱',exact:true}).click();const relations=page.locator('.iw-relations');assert.equal(await relations.locator('textarea:visible').count(),1);assert(await relations.getByLabel('CP 名称与别名').count());
 assert.equal((await page.evaluate(()=>window.weaveQA.readState())).revision,initialRevision);await relations.getByRole('button',{name:'权限与更多设置 ›'}).first().click();assert.equal(await page.locator('.iw-fields textarea:visible').count(),1);await page.getByLabel('返回').click();assert(await page.getByLabel('人物关系图谱').count());assert.equal(await page.locator('.iw-relations .iw-relation').count(),6);assert.equal(await page.locator('.iw-node image').count(),7);await page.screenshot({path:`/tmp/interweave-graph-${width}.png`,fullPage:true});
 await page.getByRole('button',{name:'粉圈图谱',exact:true}).click();assert.equal(await page.locator('.iw-edge').count(),0);assert(await page.getByText('尚未填写粉圈关系').count());
 await page.getByRole('button',{name:'人物关系',exact:true}).click();await page.getByRole('button',{name:'人物档案 ›'}).click();assert.equal(await page.locator('input[type=checkbox]:checked').count(),2);await page.getByLabel('默认头像来源').selectOption('weave-ui-7');await page.getByLabel('返回').click();
 await page.getByRole('button',{name:'资料',exact:true}).click();assert.equal(await page.getByLabel('按人物筛选').inputValue(),'person0');assert.equal(await page.locator('.iw-relation').count(),6);
 const first=page.locator('.iw-relation').first(),textarea=first.getByLabel('人物0 对 人物1 的态度');await textarea.fill('手机连续编辑\n段落完整');const beforeWidth=await textarea.evaluate(e=>e.clientWidth);await page.setViewportSize({width,height:570});assert.equal(await textarea.evaluate(e=>e.clientWidth),beforeWidth);await page.setViewportSize({width,height:844});assert.equal(await textarea.evaluate(e=>e.clientWidth),beforeWidth);
 await textarea.blur();await waitForPersisted(page,async()=> (await window.weaveQA.readState()).networks[0].pairs.some(p=>p.a==='person0'&&p.b==='person1'&&p.fields.aToB==='手机连续编辑\n段落完整'));
 const cpName=first.getByLabel('添加字段');assert.equal(await cpName.locator('option').filter({hasText:'CP 名称'}).count(),0);
 await page.getByLabel('资料类别').selectOption('1');const cp=page.locator('.iw-relation').first().getByLabel('CP 名称与别名');const beforeCP=await page.evaluate(async()=>(await window.weaveQA.readState()).revision);await cp.fill('自动保存CP');await waitForPersisted(page,async prior=>{const s=await window.weaveQA.readState();return s.revision>prior&&s.networks[0].pairs.some(p=>p.a==='person0'&&p.b==='person1'&&p.fields.cpNames==='自动保存CP');},beforeCP);
 const committed=await page.evaluate(()=>window.weaveQA.readState());assert.equal(committed.networks[0].pairs.find(p=>p.a==='person0'&&p.b==='person1')?.fields.cpNames,'自动保存CP');assert(committed.revision>beforeCP);
 await page.reload();await page.waitForFunction(()=>window.weaveQA?.ready);const restored=await page.evaluate(()=>window.weaveQA.readState());const restoredPair=restored.networks[0].pairs.find(p=>p.a==='person0'&&p.b==='person1');assert.equal(restoredPair?.fields.aToB,'手机连续编辑\n段落完整');assert.equal(restoredPair?.fields.cpNames,'自动保存CP');assert.equal(restored.people[0].charIds[0],'weave-ui-7');assert(restored.revision>=committed.revision);assert(restored.revision>initialRevision);
 await page.getByRole('button',{name:/测试关系网/}).click();await page.getByLabel('关系网菜单').click();await page.getByRole('button',{name:'关系网设置',exact:true}).click();await page.getByRole('button',{name:'星夜',exact:true}).click();await waitForPersisted(page,async()=>(await window.weaveQA.readState()).networks[0].theme==='night');
 assert.equal(await page.getByRole('button',{name:'批量保存',exact:true}).count(),0);assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));assert.deepEqual(errors,[]);console.log(`PASS ${width}px: graph focus, no A/B labels, scoped person/category editor, inherited avatars, autosave/reload, long text and keyboard width, themes`);
 await page.screenshot({path:`/tmp/interweave-${width}.png`,fullPage:true});await context.close();
}}finally{await browser.close();}
