import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
const {chromium}=createRequire(import.meta.url)(process.env.SULLY_PLAYWRIGHT_PATH||'playwright');
const browser=await chromium.launch({headless:true,executablePath:process.env.SULLY_BROWSER_PATH||undefined});
const base=process.env.RESTORE_TEST_ORIGIN||'http://127.0.0.1:5193';
try{
 const context=await browser.newContext();
 const boot=async()=>{
  const page=await context.newPage();
  await page.goto(base+'/utils/restoreGeneration.ts');
  await page.evaluate(async()=>{
   Object.assign(window,{__BUILD_BRANCH__:'qa',__BUILD_COMMIT__:'test',__BUILD_TIME__:'test'});
   const g=await import('/utils/restoreGeneration.ts');
   await g.prepareRestoreStartup();
   const {DB,openDB}=await import('/utils/db.ts');
   const {openCollaborationDatabase}=await import('/features/collaboration/store.ts');
   Object.assign(window,{g,DB,openDB,openCollaborationDatabase});
  });
  return page;
 };
 let page=await boot();
 await page.evaluate(async()=>{
  localStorage.setItem('pref','old');
  await DB.saveCharacter({id:'c',name:'原角色'});
  await DB.saveAsset('kept','原值');
  await DB.putBlobAsset('img_a',new Blob(['old photo']));
  const tx=(await openCollaborationDatabase()).transaction('sessions','readwrite');
  tx.objectStore('sessions').put({id:'doc',title:'old'});
  await new Promise(ok=>tx.oncomplete=ok);
  for(let i=0;i<71;i++)await DB.saveMessage({role:'user',type:'text',charId:'c',content:'原文'+i});
 });
 const read=()=>page.evaluate(async()=>{
  const db=await openCollaborationDatabase();
  const req=db.transaction('sessions').objectStore('sessions').get('doc');
  const doc=await new Promise(ok=>req.onsuccess=()=>ok(req.result.title));
  return [(await DB.getCharacter('c')).name,await DB.getAsset('kept'),await (await DB.getBlobAsset('img_a')).text(),localStorage.getItem('pref'),doc,(await DB.getMessagesByCharId('c',true)).length];
 });
 const before=await read();
 assert.deepEqual(before,['原角色','原值','old photo','old','old',71]);
 await assert.rejects(page.evaluate(async()=>g.stageRestore(await openDB(),undefined,Number.MAX_SAFE_INTEGER)),/空间不足/);
 const other=await boot();
 await assert.rejects(page.evaluate(async()=>g.stageRestore(await openDB(),undefined,100)),/另一个/);
 await other.close();
 const stage=()=>page.evaluate(async()=>{
  window.job=await g.stageRestore(await openDB(),await openCollaborationDatabase(),100);
  await DB.saveCharacter({id:'c',name:'新角色'});
  await DB.saveAsset('kept','新值');
  await DB.putBlobAsset('img_a',new Blob(['new photo']));
  localStorage.setItem('pref','new');
  const tx=(await openCollaborationDatabase()).transaction('sessions','readwrite');
  tx.objectStore('sessions').put({id:'doc',title:'new'});
  await new Promise(ok=>tx.oncomplete=ok);
 });
 await stage();await page.evaluate(()=>job.rollback());assert.deepEqual(await read(),before);
 await stage();await page.close();page=await boot();assert.deepEqual(await read(),before);
 await stage();const after=await read();assert.deepEqual(after,['新角色','新值','new photo','new','new',71]);
 await page.evaluate(()=>job.commit());await page.close();page=await boot();assert.deepEqual(await read(),after);
 await stage();await page.close();page=await boot();assert.deepEqual(await read(),after);
 await page.evaluate(()=>DB.deleteDB());await page.close();page=await boot();
 assert.equal(await page.evaluate(async()=>!!await DB.getCharacter('c')),false);
 console.log('PASS: reset after restore, low quota, concurrent tab, rollback, interrupt, commit, reopen, second interruption; settings, messages, character, blob, collaboration');
}finally{await browser.close()}
