// Local-only synthetic browser fixture. Start pnpm dev --host 127.0.0.1 --port 5198.
// MEMORY_BACKUP_ROWS=1600000 to test the reported scale. No user data or remote API.
import {createRequire} from 'node:module';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import assert from 'node:assert/strict';
const {chromium}=createRequire(import.meta.url)(process.env.SULLY_PLAYWRIGHT_PATH||'playwright');
const browser=await chromium.launch({headless:true,executablePath:process.env.SULLY_BROWSER_PATH||undefined});
const base=process.env.BACKUP_TEST_ORIGIN||'http://127.0.0.1:5198';
const count=Number(process.env.MEMORY_BACKUP_ROWS||12000);
const output=mkdtempSync(join(tmpdir(),'memory-graph-qa-'));
const reports=[],errors=[];
const open=async()=>{
 const ctx=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,acceptDownloads:true});
 await ctx.route('**/*',route=>new URL(route.request().url()).origin===base?route.continue():route.fulfill({status:200,body:'',headers:{'access-control-allow-origin':'*'}}));
 const page=await ctx.newPage();page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.text().startsWith('GRAPH QA '))console.log(m.text())});
 await page.goto(base+'/test/fixtures/memory-backup-graph.html',{waitUntil:'domcontentloaded',timeout:120000});
 await page.waitForFunction(()=>window.backupQA?.os.isDataLoaded,{},{timeout:120000});
 return {ctx,page};
};
const verify=(page,n)=>page.evaluate(async n=>{
 const {DB,openDB}=backupQA, db=await openDB();
 let seen=0;
 const {openBackupReadSnapshot}=await import('/utils/backupReadSnapshot.ts');
 const s=openBackupReadSnapshot(db,['memory_links']);
 try {await s.scan('memory_links',row=>{
  const i=seen++;
  if(row.id!=='l'+String(i).padStart(8,'0')||row.sourceId!=='n'+(i%2000)||row.targetId!=='n'+((i+1)%2000)||row.type!=='emotional'||row.strength!==0.2789476291284245||row.extra.i!==i)throw Error('wrong relation '+i);
 });}finally{await s.close();}
 if(seen!==n)throw Error('relation count '+seen+' vs '+n);
 const nodes=await DB.getRawStoreData('memory_nodes'),vs=await DB.getRawStoreData('memory_vectors');
 if(nodes.length!==2000||!nodes.every(x=>x.content==='合成记忆'+Number(x.id.slice(1))&&x.extra.origin==='personal QA'))throw Error('node mismatch '+nodes.length);
 if(vs.length!==2||vs.some(v=>String(Array.from(new Uint32Array(v.vector.buffer,v.vector.byteOffset,v.vector.byteLength/4)))!=='2143289345,2147483648,1065353216'))throw Error('vector bits mismatch');
 if(await DB.getAsset('qa_graph_personal')!=='original personal data')throw Error('personal asset lost');
 if(!(await DB.getRawStoreData('messages')).some(m=>m.content==='合成私聊正文'))throw Error('message lost');
 return {relations:seen,nodes:nodes.length,vectors:vs.length,storage:(await navigator.storage.estimate()).usage};
},n);
try{
 const {page,ctx}=await open();
 const seed=await page.evaluate(async n=>{
  const start=performance.now(),{DB,openDB,os}=backupQA,db=await openDB();
  const charId=os.characters[0]?.id||(await DB.getAllCharacters())[0]?.id;
  if(!charId)throw Error('missing synthetic character');
  await DB.saveAsset('qa_graph_personal','original personal data');
  await DB.saveMessage({charId,role:'user',type:'text',content:'合成私聊正文',timestamp:1700000000000});
  const finish=tx=>new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error);});
  let t=db.transaction(['memory_nodes','memory_vectors'],'readwrite');
  t.objectStore('memory_nodes').clear();t.objectStore('memory_vectors').clear();
  for(let i=0;i<2000;i++)t.objectStore('memory_nodes').put({id:'n'+i,charId,room:'livingroom',content:'合成记忆'+i,mood:'happy',createdAt:1700000000000+i,importance:4,tags:['合成'],extra:{origin:'personal QA'}});
  for(let i=0;i<2;i++)t.objectStore('memory_vectors').put({memoryId:'n'+i,charId,dimensions:3,model:'synthetic-test',vector:new Uint8Array(new Uint32Array([0x7fc00001,0x80000000,0x3f800000]).buffer)});
  await finish(t);
  for(let i=0;i<n;i+=8192){
   t=db.transaction('memory_links','readwrite');const store=t.objectStore('memory_links');
   if(i===0)store.clear();
   for(let j=i;j<Math.min(n,i+8192);j++)store.put({id:'l'+String(j).padStart(8,'0'),sourceId:'n'+(j%2000),targetId:'n'+((j+1)%2000),type:'emotional',strength:0.2789476291284245,extra:{i:j}});
   await finish(t);
   if(i% (8192*20)===0)console.log('GRAPH QA seeded '+Math.min(n,i+8192));
  }
  return {ms:performance.now()-start,usage:(await navigator.storage.estimate()).usage};
 },count);
 console.log('GRAPH QA seed '+JSON.stringify(seed));
 const backup=await page.evaluate(async ()=>{
  const t=performance.now();const blob=await backupQA.os.exportSystem('full');
  const exportMs=performance.now()-t;
  const {openBackupZip}=await import('/utils/backupZipReader.ts');const z=await openBackupZip(blob);
  let manifest;try{manifest=JSON.parse(await z.file('manifest.json').async('string'));}finally{await z.close();}
  window.graphZip=blob;
  return {exportMs,bytes:blob.size,parts:manifest.stores.memoryLinks.parts,count:manifest.stores.memoryLinks.count,jsHeap:performance.memory?.usedJSHeapSize};
 });
 assert.equal(backup.count,count);assert.equal(backup.parts,Math.ceil(count/8192));
 console.log('GRAPH QA export '+JSON.stringify(backup));
 const event=page.waitForEvent('download');
 await page.evaluate(()=>{const a=document.createElement('a');a.href=URL.createObjectURL(graphZip);a.download='graph-synthetic.zip';a.click();});
 const download=await event;const path=join(output,'graph.zip');await download.saveAs(path);
 const boot=await page.evaluate(()=>backupQA.boot);
 await page.locator('input[type=file]').setInputFiles(path);
 const restore=await page.evaluate(async ()=>{
  const t=performance.now();
  await backupQA.os.importSystem(document.querySelector('input[type=file]').files[0]);
  return {ms:performance.now()-t,usage:(await navigator.storage.estimate()).usage,jsHeap:performance.memory?.usedJSHeapSize};
 });
 console.log('GRAPH QA restore '+JSON.stringify(restore));
 await page.waitForFunction(boot=>window.backupQA?.boot!==boot&&window.backupQA?.os.isDataLoaded,boot,{timeout:180000});
 const checked=await verify(page,count);
 console.log('GRAPH QA verified '+JSON.stringify(checked));
 const databases=await page.evaluate(async()=> (await indexedDB.databases()).map(x=>x.name).filter(x=>x.startsWith('AetherOS_Data')));
 assert.equal(databases.length,1,databases);
 reports.push({seed,backup,restore,checked,databases:databases.map(n=>n.includes('__restore_')?'published generation':'original')});
 // An interrupted restore with explicit replacement must not discard current data.
 await page.evaluate(async()=>{
  const g=await import('/utils/restoreGeneration.ts');
  const original=await backupQA.openDB(),before=original.name;
  const job=await g.stageRestore(original,undefined,100,g.replacedGraphStores({memoryLinks:[],memoryVectors:[],memoryNodes:[]},false));
  const staged=await backupQA.openDB();
  if(staged.name===before)throw Error('not staged');
  const req=staged.transaction('memory_links').objectStore('memory_links').count();
  const c=await new Promise((res,rej)=>{req.onsuccess=()=>res(req.result);req.onerror=()=>rej(req.error)});
  if(c!==0)throw Error('redundant copy');
  await job.rollback();
 });
 await page.waitForTimeout(50);
 const rollback=await verify(page,count);
 assert.equal(rollback.relations,count);
 // Native IndexedDB differential restore and legacy 500-row pages on the
 // smaller CI case; the production Settings path above always stages atomically.
 if(count<=120000){
  await page.locator('input[type=file]').setInputFiles(path);
  const differential=await page.evaluate(async()=>{
   const {DB,openDB}=backupQA,db=await openDB();
   const tx=db.transaction('memory_links','readwrite'),store=tx.objectStore('memory_links');
   store.delete('l00000012');let changed=store.get('l00000015');
   changed.onsuccess=()=>store.put({...changed.result,strength:.01});
   store.put({id:'outside',sourceId:'n0',targetId:'n1',type:'emotional',strength:.1});
   await new Promise((res,rej)=>{tx.oncomplete=res;tx.onabort=()=>rej(tx.error)});
   const {openBackupZip}=await import('/utils/backupZipReader.ts');
   const {openLegacyBackup,writeV2Backup}=await import('/utils/backupFormat.ts');
   const zip=await openBackupZip(document.querySelector('input[type=file]').files[0]);
   let start=performance.now();
   try {await DB.importFullData(await openLegacyBackup(zip));}finally{await zip.close();}
   return {ms:performance.now()-start};
  });
  const after=await verify(page,count);
  console.log('GRAPH QA direct differential '+JSON.stringify({differential,after}));
  const legacy=await page.evaluate(async()=>{
   const {DB}=backupQA;
   const {createBackupArchive}=await import('/utils/backupArchive.ts');
   const {openBackupZip}=await import('/utils/backupZipReader.ts');
   const {openLegacyBackup,writeV2Backup}=await import('/utils/backupFormat.ts');
   const rows=Array.from({length:1503},(_,i)=>({id:'l'+String(i).padStart(8,'0'),sourceId:'n'+(i%2000),targetId:'n'+((i+1)%2000),type:'emotional',strength:0.2789476291284245,extra:{i}}));
   const archive=createBackupArchive();
   await writeV2Backup(archive,{memoryLinks:rows},{limits:{maxLen:4*1024*1024,maxItems:500,hardMaxLen:256*1024*1024}});
   const file=await archive.generateBlob(),zip=await openBackupZip(file);
   try {await DB.importFullData(await openLegacyBackup(zip));}finally{await zip.close();}
   return {rows:(await DB.getRawStoreData('memory_links')).length,bytes:file.size};
  });
  assert.equal(legacy.rows,1503);
  const legacyChecked=await verify(page,1503);
  console.log('GRAPH QA legacy '+JSON.stringify({legacy,legacyChecked}));
 }
 await ctx.close();
 assert.deepEqual(errors,[]);
 console.log(JSON.stringify({reports,rollback,errors}));
}finally{await browser.close();rmSync(output,{recursive:true,force:true});}
