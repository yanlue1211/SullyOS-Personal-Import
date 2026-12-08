import{createRequire}from'node:module';import assert from'node:assert/strict';
const require=createRequire(import.meta.url);const{chromium}=require('playwright');const browser=await chromium.launch({headless:true});
try{for(const width of[320,390]){
 const context=await browser.newContext({viewport:{width,height:844},isMobile:true,hasTouch:true});const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto('http://127.0.0.1:5186/test/fixtures/upstream-batch4.html');
 const list=()=>page.locator('div.overflow-y-auto.no-scrollbar.relative.z-0');
 for(const scope of['个人世界书','全局世界书']){
  await page.getByRole('tab',{name:new RegExp(scope)}).click();
  const heading=page.getByRole('heading',{name:'书卷 20',exact:true});await heading.click();const group=heading.locator('..').locator('..');
  const edit=group.getByTitle('编辑',{exact:true});await edit.scrollIntoViewIfNeeded();const before=await list().evaluate(el=>el.scrollTop);assert(before>500);
  await edit.click();await page.getByRole('button',{name:'取消',exact:true}).click();assert(Math.abs(await list().evaluate(el=>el.scrollTop)-before)<=1);
  await edit.click();await page.getByRole('button',{name:'保存',exact:true}).click();await list().waitFor();assert(Math.abs(await list().evaluate(el=>el.scrollTop)-before)<=1);
 }
 await page.goto('http://127.0.0.1:5186/test/fixtures/upstream-batch4.html?surface=annotations');
 const older=page.getByRole('region',{name:'第10轮'}),latest=page.getByRole('region',{name:'第20轮'});
 await older.getByRole('button',{name:'展开其余 3 条批注',exact:true}).click();assert(!(await latest.innerText()).includes('批注25'));
 await older.getByRole('button',{name:'批注15 ↗原文',exact:true}).click();assert.equal(await page.locator('output').innerText(),'测试书:15');await older.getByRole('button',{name:'收起批注',exact:true}).click();assert(!(await older.innerText()).includes('批注15'));
 await page.goto('http://127.0.0.1:5186/test/fixtures/upstream-batch4.html?surface=reader');
 await page.locator('[data-seg="0"] p').first().waitFor();const ps=await page.locator('[data-seg="0"] p').evaluateAll(nodes=>nodes.filter(p=>p.style.textIndent==='2em').map(p=>p.textContent));assert.deepEqual(ps,['顶格第一段。','原有缩进第二段。','第三段。']);
 assert.deepEqual(errors,[]);await context.close();
}console.log('PASS 320/390: personal/global worldbook scroll on cancel/save, independent annotation expansion/jump and paragraph indent without changing anchors.');}finally{await browser.close();}
