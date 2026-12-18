import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
import {mkdirSync} from 'node:fs';
const require=createRequire(import.meta.url),{chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
mkdirSync('test-results/starwish',{recursive:true});
const browser=await chromium.launch({headless:true});
try{for(const width of [320,390])for(const story of [false,true]){
 const page=await browser.newPage({viewport:{width,height:844}}),errors=[];let modelRequests=0;
 page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>{if(/chat\/completions|\/messages$|instant-chat/.test(r.url()))modelRequests++;});
 await page.goto('http://127.0.0.1:5199/test/fixtures/starwish-scene.html'+(story?'?story':''));
 await page.getByRole('button',{name:'拆一颗',exact:true}).waitFor();
 if(story){await page.getByLabel('星愿瓶所属角色').selectOption('scene-preview-b');await page.getByText('乙的瓶子',{exact:true}).waitFor();}
 await page.getByRole('button',{name:'拆一颗',exact:true}).click();
 await page.getByRole('status').filter({hasText:'拆开的星星'}).waitFor();
 const expected=story?'乙':'甲';assert((await page.getByRole('status').innerText()).includes(expected+'的真实纸条'));
 const data=await page.evaluate(async(story)=>{const q=window.sceneQA,rows=await q.DB.getMessagesByCharId(story?'story-theater:qa':'scene-preview-a',true);return {cards:rows.filter(m=>m.metadata?.sceneWish),prompt:story?q.buildStoryHistory(rows):[]};},story);
 assert.equal(data.cards.length,1);assert.equal(data.cards[0].metadata.sceneWishCharId,story?'scene-preview-b':'scene-preview-a');if(story)assert(data.prompt[0].content.includes('乙的真实纸条'));
 const overflow=await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth);assert.equal(overflow,false);assert.equal(modelRequests,0);assert.deepEqual(errors,[]);
 await page.screenshot({path:`test-results/starwish/scene-${story?'story':'date'}-${width}.png`});await page.close();console.log(`PASS ${width} ${story?'story':'date'}: real receipt, scoped history, no model request`);
 }
 for(const width of [320,390])for(const story of [false,true]){
 const page=await browser.newPage({viewport:{width,height:844}}),errors=[];let calls=0;page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>{if(/chat\/completions|\/messages$|instant-chat/.test(r.url()))calls++;});
 await page.goto('http://127.0.0.1:5199/test/fixtures/starwish-scene.html?auto'+(story?'&story':''));
 await page.getByRole('button',{name:'模拟本轮回复'}).click();await page.getByText('他拿起瓶子，准备拆开。',{exact:true}).waitFor();
 assert.equal(await page.getByRole('dialog').count(),0);
 await page.getByRole('button',{name:'剧情显示完毕'}).click();await page.getByRole('status').filter({hasText:story?'给乙的纸条。':'给甲的纸条。'}).waitFor();
 await page.waitForFunction(async(story)=>{const rows=await window.sceneQA.DB.getMessagesByCharId(story?'story-theater:qa':'scene-preview-a',true);return rows.some(m=>m.role==='assistant'&&m.metadata?.sceneWishHandled);},story);
 const data=await page.evaluate(async(story)=>{const q=window.sceneQA,rows=await q.DB.getMessagesByCharId(story?'story-theater:qa':'scene-preview-a',true);return rows.map(m=>({role:m.role,metadata:m.metadata}));},story);
 assert(data.find(m=>m.role==='assistant').metadata.sceneWishHandled);assert.equal(data.filter(m=>m.metadata?.sceneWish).length,1);assert.equal(calls,0);assert.deepEqual(errors,[]);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
 await page.screenshot({path:`test-results/starwish/auto-${story?'story':'date'}-${width}.png`});await page.close();console.log(`PASS auto ${width} ${story?'story':'date'}: lead-in before paper, handled receipt, no continuation`);
 }
}finally{await browser.close();}
