import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
import {setTimeout as delay} from 'node:timers/promises';

// The pinned Playwright waitForFunction sees the Promise from an async
// predicate as truthy before its IndexedDB read resolves. Await each read.
async function waitForStoredState(page, description, predicate){
 const deadline=performance.now()+15000;
 do{
  if(await page.evaluate(predicate))return;
  await delay(75);
 }while(performance.now()<deadline);
 throw Error('Timed out waiting for '+description);
}
const {chromium}=createRequire(import.meta.url)('playwright');
const browser=await chromium.launch({headless:true});
try{
 for(const width of [320,390]){
  const context=await browser.newContext({viewport:{width,height:844}});
  const page=await context.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto('http://127.0.0.1:5183/test/fixtures/worldbook-cowork.html');
  await page.waitForFunction(()=>window.qaBooks?.ready);
  await page.evaluate(async()=>{
   const {DB}=window.qaBooks;
   const {toMountedWorldbook}=await import('/utils/worldbook.ts');
   const keep={id:'keep',title:'同名有效条目',category:'正常书',content:'KEEP_PAYLOAD',constant:true,createdAt:1,updatedAt:1};
   const local={...keep,id:'embedded',category:'角色卡自带',content:'EMBEDDED_PAYLOAD'};
   const detached={...keep,id:'detached-old',category:'历史旧版残留',content:'DETACHED_PAYLOAD'};
   await DB.saveWorldbook(keep);
   await DB.saveCharacter({id:'qa-book-char',name:'测试角色',avatar:'',systemPrompt:'角色',memories:[],timeAwarenessEnabled:false,mountedWorldbooks:[keep,local,detached].map(toMountedWorldbook)});
  });
  await page.reload();await page.waitForFunction(()=>window.qaBooks?.ready);
  const entries=Object.fromEntries(Array.from({length:19},(_,i)=>[i,{uid:i,comment:`旧版${i}`,content:`OLD_CONTENT_${i}`,constant:true,disable:false}]));
  await page.locator('input[type=file]').setInputFiles({name:'旧版测试.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({format:'sullyos-worldbook',version:1,worldbook:{entries}}))});
  await page.getByRole('tab',{name:/全局世界书/}).click();
  await waitForStoredState(page,'all 19 imported entries',async()=>
   (await window.qaBooks.DB.getAllWorldbooks()).filter(b=>b.category==='旧版测试').length===19);
  const imported=page.getByRole('heading',{name:'旧版测试',exact:true}).locator('../..');
  await imported.getByText('19 条',{exact:true}).first().waitFor();
  await imported.getByRole('switch',{name:'启用世界书 旧版测试',exact:true}).click();
  await waitForStoredState(page,'all 19 persisted character mounts',async()=>
   ((await window.qaBooks.DB.getCharacter('qa-book-char')).mountedWorldbooks||[]).filter(b=>b.category==='旧版测试').length===19);
  const heading=page.getByRole('heading',{name:'旧版测试',exact:true});
  // Import opens the package. Reload to test normal collapsed-to-expanded interaction.
  await page.reload();await page.waitForFunction(()=>window.qaBooks?.ready);
  await page.getByRole('tab',{name:/全局世界书/}).click();await heading.click();
  // Keep old task snapshots outside the tab, then send them back after deletion.
  const stale=await page.evaluate(()=>window.qaBooks.DB.getCharacter('qa-book-char'));
  const oldLibrary=await page.evaluate(()=>window.qaBooks.DB.getAllWorldbooks());
  await imported.getByRole('button',{name:'删除整本',exact:true}).click();
  const confirmation=page.getByRole('dialog').filter({has:page.getByRole('heading',{name:'批量删除确认',exact:true})});
  await confirmation.getByRole('button',{name:'删除 19 条',exact:true}).click();
  await waitForStoredState(page,'the imported book to be deleted',async()=>
   !(await window.qaBooks.DB.getAllWorldbooks()).some(b=>b.category==='旧版测试'));
  await page.evaluate(async({stale,oldLibrary})=>{
   const {DB}=window.qaBooks;const {reconcileWorldbookMounts}=await import('/utils/worldbookScope.ts');
   await DB.saveCharacter({...stale,description:'旧任务完成'});
   const clean=await DB.getCharacter(stale.id);
   await DB.saveCharacter(reconcileWorldbookMounts({...clean,description:'最新任务完成'},oldLibrary));
  },{stale,oldLibrary});
  const check=async()=>page.evaluate(async()=>{
   const {DB}=window.qaBooks;const char=await DB.getCharacter('qa-book-char');
   const {ContextBuilder}=await import('/utils/context.ts');
   const result=await ContextBuilder.buildCharacterContext({scene:'chat.private',char,user:{name:'U'},history:[]});
   return {ids:char.mountedWorldbooks.map(b=>b.id),description:char.description,text:JSON.stringify(result.messages)};
  });
  let result=await check();assert.deepEqual(result.ids,['keep','embedded','detached-old']);assert.equal(result.description,'最新任务完成');assert(!result.text.includes('OLD_CONTENT_'));assert(result.text.includes('KEEP_PAYLOAD'));assert(result.text.includes('EMBEDDED_PAYLOAD'));
  // Cross-tab stale writer uses a real second connection and a stale React/library snapshot.
  const other=await context.newPage();await other.goto('http://127.0.0.1:5183/test/fixtures/worldbook-cowork.html');await other.waitForFunction(()=>window.qaBooks?.ready);
  await other.evaluate(async stale=>{await window.qaBooks.DB.saveCharacter({...stale,description:'跨窗口任务完成'});},stale);await other.close();
  await page.reload();await page.waitForFunction(()=>window.qaBooks?.ready);result=await check();assert.deepEqual(result.ids,['keep','embedded','detached-old']);assert(!result.text.includes('OLD_CONTENT_'));
  // Review historical orphan book by name; removing it must preserve embedded card content.
  await page.getByText('角色独立世界书 · 2 本',{exact:true}).click();
  const legacy=page.getByText('历史旧版残留 · 1 条',{exact:true}).locator('..');
  await legacy.getByRole('button',{name:'删除这些挂载',exact:true}).click();await page.getByRole('button',{name:'确认删除',exact:true}).click();
  await waitForStoredState(page,'the orphan mount to be deleted',async()=>
   !(await window.qaBooks.DB.getCharacter('qa-book-char')).mountedWorldbooks.some(b=>b.id==='detached-old'));
  result=await check();assert.deepEqual(result.ids,['keep','embedded']);assert(result.text.includes('EMBEDDED_PAYLOAD'));
  // Native transaction orderings: concurrent save and delete, both orders.
  await page.evaluate(async()=>{
   const {DB}=window.qaBooks;
   for(const deleteFirst of [true,false]){
    const book={id:`race-${deleteFirst}`,title:'race',category:'race',content:'RACE',constant:true,createdAt:1,updatedAt:1};await DB.saveWorldbook(book);
    const char={id:`race-char-${deleteFirst}`,name:'race',avatar:'',systemPrompt:'race',mountedWorldbooks:[book]};await DB.saveCharacter(char);
    const write=()=>DB.saveCharacter({...char,description:'saved'}),remove=()=>DB.mutateWorldbooks([book.id],null);
    await Promise.all(deleteFirst?[remove(),write()]:[write(),remove()]);
    const saved=await DB.getCharacter(char.id);if(saved.mountedWorldbooks.length||saved.description!=='saved')throw new Error('race protection failed');
   }
  });
  assert.deepEqual(errors,[]);console.log(`PASS ${width}px native IndexedDB import/whole-delete/stale callback/cross-tab/reload/orphan cleanup/concurrency`);
  await context.close();
 }
}finally{await browser.close();}
