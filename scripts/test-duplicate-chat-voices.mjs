import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
const require=createRequire(import.meta.url);
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const browser=await chromium.launch({headless:true});
try{
 const page=await browser.newPage({viewport:{width:390,height:844}});
 const errors=[],paid=[];page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>{if(/chat\/completions|text-to-speech/.test(r.url()))paid.push(r.url());});
 await page.goto('http://127.0.0.1:5197/test/fixtures/duplicate-chat-voices.html');
 await page.getByRole('button',{name:'扫描重复语音',exact:true}).waitFor();
 await page.evaluate(async()=>{
   const {DB}=await import('/utils/db.ts');
   const blob=new Blob(['same'.repeat(250000)],{type:'audio/wav'});
   for(const id of [1,2,3])await DB.saveAssetRaw(`voice_msg_${id}`,{originalText:`字幕${id}`,spokenText:`口播${id}`,favorite:id===3,blob,recording:{blob,cues:[{text:`字幕${id}`,start:id,end:id+1}],duration:id+1}});
 });
 const inline=()=>page.evaluate(async()=>{const {DB}=await import('/utils/db.ts');return !(await DB.getAssetRaw('voice_msg_2')).audioKey;});
 assert.equal(await page.getByRole('button',{name:'确认合并重复语音',exact:true}).count(),0);
 await page.getByRole('button',{name:'扫描重复语音',exact:true}).click();
 await page.getByRole('button',{name:'确认合并重复语音',exact:true}).waitFor();
 assert(await inline(),'scan never rewrites bytes');
 await page.reload();
 assert.equal(await page.getByRole('button',{name:'确认合并重复语音',exact:true}).count(),0);
 assert(await inline(),'leaving scan keeps old data');
 await page.getByRole('button',{name:'扫描重复语音',exact:true}).click();
 await page.getByRole('button',{name:'确认合并重复语音',exact:true}).click();
 await page.getByText(/已合并 1 份重复录音/).waitFor();
 assert.equal(await inline(),false);
 const voices=await page.evaluate(async()=>{const {DB}=await import('/utils/db.ts');return Promise.all([1,2,3].map(async id=>{const raw=await DB.getAssetRaw(`voice_msg_${id}`),v=await DB.getMessageVoice(id);return {id,key:raw.audioKey||null,favorite:!!raw.favorite,text:v.originalText,cues:v.recording.cues,size:v.blob.size,content:(await v.blob.text())==='same'.repeat(250000)};}));});
 assert.equal(voices[0].key,voices[1].key);assert(voices[0].key);assert.equal(voices[2].key,null);assert(voices[2].favorite);
 for(const v of voices){assert.equal(v.text,`字幕${v.id}`);assert.equal(v.cues[0].text,`字幕${v.id}`);assert.equal(v.cues[0].start,v.id);assert.equal(v.size,1000000);assert(v.content);}
 for(const width of [390,320]){await page.setViewportSize({width,height:740});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);}
 assert.deepEqual(errors,[]);assert.deepEqual(paid,[]);
 console.log('PASS: read-only scan, leave without merging, explicit merge, distinct subtitles, favorites, exact bytes at 320/390');
}finally{await browser.close();}
