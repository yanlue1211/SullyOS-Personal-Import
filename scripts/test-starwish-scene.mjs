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
}}finally{await browser.close();}
