// Local-only browser fixture using the actual OS settings/import and startup code.
import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
const require=createRequire(import.meta.url);
const {chromium}=require(process.env.SULLY_PLAYWRIGHT_PATH||'playwright');
const JSZip=require('jszip');
const base=process.env.BACKUP_TEST_ORIGIN||'http://127.0.0.1:5198';
const browser=await chromium.launch({headless:true,executablePath:process.env.SULLY_BROWSER_PATH||undefined,args:['--no-sandbox']});
const errors=[];
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jr1sAAAAASUVORK5CYII=','base64');
const crc32=(bytes)=>{let crc=0xffffffff;for(const b of bytes){crc^=b;for(let i=0;i<8;i++)crc=crc&1?0xedb88320^(crc>>>1):crc>>>1;}return (crc^0xffffffff)>>>0;};
for(let at=8;at+12<=png.length;){const n=png.readUInt32BE(at),end=at+n+12;png.writeUInt32BE(crc32(png.subarray(at+4,end-4)),end-4);at=end;}
const good='data:image/png;base64,'+png.toString('base64');
const ctx=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
await ctx.route('**/*',route=>new URL(route.request().url()).origin===base?route.continue():route.fulfill({status:200,body:'',headers:{'access-control-allow-origin':'*'}}));
const page=await ctx.newPage();
page.on('pageerror',e=>errors.push(e.message));
await page.goto(base+'/test/fixtures/memory-backup-graph.html',{waitUntil:'domcontentloaded',timeout:120000});
await page.waitForFunction(()=>window.backupQA?.os.isDataLoaded,{},{timeout:120000});
const data=await page.evaluate(async good=>{
 const {DB}=backupQA, cs=await DB.getAllCharacters(), c=cs[0];
 if(!c)throw Error('no QA character');
 c.avatar='assets/builtin-portrait-abc123.png';await DB.saveCharacter(c);
 await DB.saveMessage({charId:c.id,role:'user',type:'text',content:'QA original text',timestamp:1700000000000});
 await DB.saveAsset('qa_old',good);
 await DB.putBlobAsset('b_retained',new Blob([Uint8Array.from(atob(good.split(',')[1]),c=>c.charCodeAt(0))],{type:'image/png'}));
 return {char: {...c,avatar:'assets/builtin-portrait-abc123.png'},messages:await DB.getRawStoreData('messages')};
},good);
const make=async(mode, {bad=false, corruptEntry=false, v3=false}={})=>{
 const zip=new JSZip();
 const assets=[{id:'qa_good',data:'assets/asset_1.png'},{id:'qa_missing',data:'assets/asset_1700000000000_3.png'},{id:'qa_broken',data:'assets/asset_2.png'},{id:'qa_static',data:'assets/builtin-background-X9.png'},{id:'qa_nonmedia',data:'precious text'}];
 const root={version:1,timestamp:1700000000000,collaborationBackupMode:mode,characters:[data.char],messages:data.messages,assets};
 if(mode==='media_only'){delete root.characters;delete root.messages;root.assets=[{id:'qa_good',data:'assets/asset_1700000000000_3.png'}];}
 if(v3){
  root.assets.push({id:'qa_v3_good',data:'blobref:b_good'},{id:'qa_v3_bad',data:'blobref:b_retained'},{id:'qa_v3_missing',data:'blobref:b_missing'});
  zip.file('blobs/b_good',png);
  zip.file('blobs/b_retained',png.subarray(0,20));
  zip.file('blobs/index.json',JSON.stringify([
   {id:'b_good',size:png.length,type:'image/png'},{id:'b_retained',size:20,type:'image/png'},{id:'b_missing',size:png.length,type:'image/png'},
  ]));
 }
 if(v3){
   const {assets,characters,messages,...metadata}=root;
   const fields={assets,characters,messages}, stores={};
   for(const [key,rows] of Object.entries(fields)){
     zip.file('stores/'+key+'.000.json',JSON.stringify(rows));
     stores[key]={parts:1,count:rows.length};
   }
   zip.file('metadata.json',JSON.stringify({...metadata,version:3}));
   zip.file('manifest.json',JSON.stringify({formatVersion:3,mode,stores}));
 }else zip.file('data.json',JSON.stringify(root));
 if(mode!=='media_only'){
  zip.file('assets/asset_1.png',png,{compression:'STORE'});
  zip.file('assets/asset_2.png',bad?png.subarray(0,20):png,{compression:'STORE'});
 }
 const bytes=await zip.generateAsync({type:'nodebuffer',compression:'STORE'});
 if(corruptEntry){const first=bytes.indexOf(png),last=bytes.lastIndexOf(png);assert.notEqual(first,last);bytes[last+20]^=1;}
 return bytes;
};
const snapshot=()=>page.evaluate(async()=>{
 const {DB,openDB}=backupQA;const all=await DB.getRawStoreData('assets'), m=await DB.getRawStoreData('messages'), cs=await DB.getAllCharacters();
 const b=await DB.getBlobAsset('b_retained'), goodb=await DB.getBlobAsset('b_good');
 return {assets:Object.fromEntries(all.filter(a=>a.id.startsWith('qa_')).map(a=>[a.id,a.data])),texts:m.map(m=>m.content),avatar:cs[0]?.avatar,retained:b&&Array.from(new Uint8Array(await b.arrayBuffer())),goodBlob:goodb&&Array.from(new Uint8Array(await goodb.arrayBuffer())),name:(await openDB()).name};
});
const invoke=async(bytes, fault)=>{
 // File chooser used by Settings; use same importSystem.
 const boot=await page.evaluate(()=>backupQA.boot);
 await page.locator('input[type=file]').setInputFiles({name:'synthetic-backup.zip',mimeType:'application/zip',buffer:bytes});
 const result=await page.evaluate(async fault=>{
  const orig=navigator.storage.estimate;
  if(fault==='quota')Object.defineProperty(navigator.storage,'estimate',{configurable:true,value:async()=>({quota:100,usage:100})});
  let file=document.querySelector('input[type=file]').files[0];
  if(fault==='source'){
   const raw=new Uint8Array(await file.arrayBuffer()), signature=Uint8Array.of(137,80,78,71,13,10,26,10);
   const index=raw.findIndex((_,i)=>signature.every((v,j)=>raw[i+j]===v));
   class SourceFile extends File {
    slice(start=0,end=this.size,type){
     const part=super.slice(start,end,type);
     // The ZIP's directory and data.json remain readable. Actual media range fails.
     if(start>0 && start<index+8 && end>=index+8 && end-start<3000)part.arrayBuffer=()=>Promise.reject(new DOMException('QA source media range unreadable','NotReadableError'));
     return part;
    }
   }
   file=new SourceFile([raw],'synthetic-backup.zip',{type:'application/zip'});
  }
  try{await backupQA.os.importSystem(file,{confirmTextScope:scope=>scope.includes("将替换角色")});return {ok:true};}
  catch(e){return {ok:false,message:e.message};}
  finally{if(fault==='quota')Object.defineProperty(navigator.storage,'estimate',{configurable:true,value:orig});}
 },fault);
 if(result.ok||result.message?.includes('原存档保留'))await page.waitForFunction(old=>window.backupQA?.boot!==old&&window.backupQA?.os.isDataLoaded,boot,{timeout:120000});
 return result;
};
try{
 // Actual current text-only exporter must not create a PNG archive and must retain builtin static references.
 const text=await page.evaluate(async()=>{
   const blob=await backupQA.os.exportSystem('text_only'); const {openBackupZip}=await import('/utils/backupZipReader.ts');const zip=await openBackupZip(blob);
   const media=Object.keys(zip.files).filter(k=>/^assets\/.*\.png$/i.test(k)||/^blobs\/(?!index\.json)/.test(k));
   await zip.close();return {media,bytes:Array.from(new Uint8Array(await blob.arrayBuffer()))};
 });
 assert.deepEqual(text.media,[]);
 assert.equal((await invoke(Buffer.from(text.bytes))).ok,true);
 assert.equal((await snapshot()).avatar,'assets/builtin-portrait-abc123.png');
 assert.equal(await page.getByRole('dialog',{name:'恢复完成'}).count(),0);
 console.log('IMAGE QA text-only real export and import preserves builtin static image, no PNG payload');
 // Old full ZIP with isolated CRC failure and missing asset.
 const full=await make('full',{corruptEntry:true});
 assert.equal((await invoke(full)).ok,true);
 const recovered=await snapshot();
 assert.equal(recovered.assets.qa_good,good);
 assert.equal(recovered.assets.qa_broken,'');
 assert.equal(recovered.assets.qa_missing,'');
 assert.equal(recovered.assets.qa_static,'assets/builtin-background-X9.png');
 assert.equal(recovered.assets.qa_nonmedia,'precious text');
 assert(recovered.texts.includes('QA original text'));
 const notice=page.getByRole('dialog',{name:'恢复完成'});
 await notice.waitFor();
 await notice.getByText('查看跳过的素材').click();
 assert.match(await notice.innerText(),/asset_2.png.*文件损坏/s);
 assert.match(await notice.innerText(),/asset_1700000000000_3.png.*文件缺失/s);
 await notice.getByRole('button',{name:'知道了'}).click();
 console.log('IMAGE QA full ZIP CRC + missing: healthy image/text intact; post-reload list and reasons');
 // Old text-only archive contains stale generated path; static reference still preserved.
 assert.equal((await invoke(await make('text_only',{bad:true}))).ok,true);
 const oldtext=await snapshot();assert.equal(oldtext.assets.qa_good,good);assert.equal(oldtext.assets.qa_broken,'');assert.equal(oldtext.assets.qa_static,'assets/builtin-background-X9.png');
 await page.getByRole('button',{name:'知道了'}).click();
 // v3 re-use original blob ID if it is available; absent token is safe, never written.
 assert.equal((await invoke(await make('full',{bad:true,v3:true}))).ok,true);
 const v3=await snapshot();assert.deepEqual(v3.retained,[...png]);assert.deepEqual(v3.goodBlob,[...png]);assert.equal(v3.assets.qa_v3_bad,'blobref:b_retained');
 await notice.waitFor();await notice.getByText('查看跳过的素材').click();
 assert.match(await notice.innerText(),/b_retained.*已保留本机同编号文件/s);
 await notice.getByRole('button',{name:'知道了'}).click();
 // Media-only corrupted supplement, quota, invalid archive and source I/O must not change old generation.
 const original=await snapshot();
 const media=await invoke(await make('media_only'));assert.equal(media.ok,true);
 const before=await snapshot();
 assert.deepEqual({...before,name:original.name},original);
 await notice.waitFor();await notice.getByText('查看跳过的素材').click();
 assert.match(await notice.innerText(),/asset_1700000000000_3.png.*文件缺失/s);
 await notice.getByRole('button',{name:'知道了'}).click();
 const quota=await invoke(full,'quota');assert.equal(quota.ok,false);assert.match(quota.message,/空间/);assert.deepEqual(await snapshot(),before);
 const malformed=await invoke(Buffer.from('PK-INVALID-ZIP'));assert.equal(malformed.ok,false);assert.deepEqual(await snapshot(),before);
 const noIndex=await JSZip.loadAsync(await make('full',{bad:true,v3:true}));noIndex.remove('blobs/index.json');
 const indexFailure=await invoke(await noIndex.generateAsync({type:'nodebuffer'}));assert.equal(indexFailure.ok,false);assert.match(indexFailure.message,/缺少 blobs\/index.json/);assert.deepEqual(await snapshot(),before);
 const source=await invoke(await make('full',{bad:true}),'source');assert.equal(source.ok,false);assert.match(source.message,/QA source media range unreadable/);assert.deepEqual(await snapshot(),before);
 assert.deepEqual(errors,[]);
 console.log('IMAGE QA actual failure messages', {media:media.message,quota:quota.message,malformed:malformed.message,index:indexFailure.message,source:source.message});
 console.log('IMAGE QA v3 identity/healthy blob, media supplement/quota/source and bad archive rollback, zero browser errors');
}finally{await browser.close();}
