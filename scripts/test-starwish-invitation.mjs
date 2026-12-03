import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
import {mkdirSync} from 'node:fs';
mkdirSync('test-results/starwish',{recursive:true});
const require=createRequire(import.meta.url),{chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const browser=await chromium.launch({headless:true});
try{for(const width of [320,390]){
 const page=await browser.newPage({viewport:{width,height:844}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
 let count=0,bottleId,mode='retry';const requests=[];
 await page.route('https://wish-preview.invalid/**',async route=>{
  if(route.request().method()==='OPTIONS'){await route.fulfill({status:204,headers:{'access-control-allow-origin':'*','access-control-allow-methods':'POST,OPTIONS','access-control-allow-headers':'content-type,authorization'}});return;}
  const body=route.request().postDataJSON();requests.push(body);count++;
  if(mode==='retry'&&count===2){await route.abort('failed');return;}
  const action=mode==='incomplete'?{action:'archive',bottleId}:{action:'open',bottleId,count:mode==='quantity'?'all':1};
  const content=mode==='retry'&&count===3?'读到了这张真正的纸条。':(mode==='retry'?'先拆一颗。':'')+'<星愿瓶>'+JSON.stringify(action)+(mode==='incomplete'?'':'</星愿瓶>');
  await route.fulfill({status:200,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify({choices:[{message:{content},finish_reason:'stop'}]})});
 });
 await page.goto(process.env.STARWISH_URL||'http://127.0.0.1:5199/test/fixtures/starwish.html');await page.getByRole('button',{name:'新建一只瓶子'}).waitFor();
 bottleId=await page.evaluate(async()=>(await window.wishQA.readState('wish-preview-a')).bottles[0].id);
 await page.getByRole('button',{name:/想和你做的事.*积攒中/}).click();
 await page.getByRole('button',{name:'请丁程鑫拆星星',exact:true}).click();
 const confirm=page.getByRole('dialog').getByRole('button',{name:'邀请丁程鑫',exact:true});
 await confirm.click();await page.getByRole('dialog').locator('.swish-error').waitFor();
 const opened=()=>page.evaluate(async()=>(await window.wishQA.readState('wish-preview-a')).bottles[0].stars.filter(s=>s.openedAt).length);
 assert.equal(await opened(),1);assert.equal(count,2);await confirm.click();await page.getByRole('dialog').waitFor({state:'hidden'});
 assert.equal(count,3);assert.equal(await opened(),1);assert.ok(JSON.stringify(requests[2].messages).includes('我们一起去看看海吧'));
 assert.equal(await page.evaluate(async()=>(await window.wishQA.DB.getRawStoreData('messages')).filter(m=>m.charId==='wish-preview-a'&&m.metadata?.starwishReplyTurn).length),1);
 mode='incomplete';await page.getByRole('button',{name:'请丁程鑫折星星',exact:true}).click();await confirm.click();await page.getByRole('dialog').locator('.swish-error').waitFor();
 assert.equal(await page.evaluate(async()=>!!(await window.wishQA.readState('wish-preview-a')).bottles[0].archivedAt),false);await page.getByRole('button',{name:'再等等',exact:true}).click();
 mode='quantity';await page.getByRole('button',{name:'请丁程鑫拆星星',exact:true}).click();await confirm.click();await page.getByRole('dialog').getByText(/数量与本次邀请不符/).waitFor();assert.equal(await opened(),1);
 assert.deepEqual(errors,[]);await page.screenshot({path:`test-results/starwish/invitation-validation-${width}.png`});await page.close();console.log(`PASS ${width}: saved read resumes with one continuation; wrong kind/incomplete/quantity never mutate`);
}}finally{await browser.close();}
