import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
const require=createRequire(import.meta.url);
const {chromium}=require('playwright');
const browser=await chromium.launch({headless:true});
async function waitForStored(page, predicate, arg) {
  const deadline=Date.now()+10000;
  while(Date.now()<deadline) {
    if(await page.evaluate(predicate,arg)) return;
    await new Promise(resolve=>setTimeout(resolve,30));
  }
  throw new Error('IndexedDB did not reach expected state');
}
try {
  for(const width of [320,390]) {
    const context=await browser.newContext({viewport:{width,height:844},isMobile:true,hasTouch:true});
    const page=await context.newPage(),errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    // Real component and IndexedDB; the fixture replaces the postal service before rendering.
    await page.goto('http://127.0.0.1:5177/test/fixtures/upstream-batch1.html');
    const sends=page.getByRole('button',{name:'只寄这封',exact:true});
    const chosen=page.locator('div.mb-2').filter({has:page.getByText('只寄这一封',{exact:true})}).getByRole('button',{name:'只寄这封',exact:true});
    await chosen.waitFor();
    assert.deepEqual(await page.evaluate(async()=>{const{DB}=await import('/utils/db.ts');return(await DB.getVRLetters()).map(l=>[l.id,l.status]).sort();}),[['qa-letter-0','queued'],['qa-letter-1','queued']]);
    await chosen.click();
    await waitForStored(page,async()=>{const{DB}=await import('/utils/db.ts');return(await DB.getVRLetters()).find(l=>l.id==='qa-letter-1')?.status==='sent';});
    await chosen.waitFor({state:'detached'});
    assert.equal(await sends.count(),1);
    assert.deepEqual(await page.evaluate(()=>window.batch1QA.calls),[[{pen:'测试邮差',content:'只寄这一封'}]]);
    assert.equal(await page.evaluate(async()=>{const{DB}=await import('/utils/db.ts');return(await DB.getVRLetters()).find(l=>l.id==='qa-letter-0')?.status;}),'queued');
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    assert.deepEqual(errors,[]);
    await context.close();
  }
  const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
  const page=await context.newPage();
  await page.goto('http://127.0.0.1:5177/test/fixtures/kanata.html');
  await page.getByRole('button',{name:'角色接入',exact:true}).waitFor();
  await page.evaluate(async()=>{const{DB}=await import('/utils/db.ts');await DB.saveCharacter({id:'qa-long',name:'长间隔测试',avatar:'',systemPrompt:'测试',vrState:{enabled:true,activityMode:'scheduled',intervalMinutes:120}});});
  await page.reload();await page.getByRole('button',{name:'角色接入',exact:true}).click();
  const card=page.locator('[data-vr-character="qa-long"]');
  for(const [name,minutes] of [['24 小时',1440],['3 天',4320]]) {
    await card.getByRole('button',{name,exact:true}).click();
    await waitForStored(page,async minutes=>{const{DB}=await import('/utils/db.ts');return(await DB.getCharacter('qa-long')).vrState.intervalMinutes===minutes;},minutes);
    assert.equal(await card.getByRole('button',{name,exact:true}).getAttribute('aria-pressed'),'true');
  }
  await page.reload();await page.getByRole('button',{name:'角色接入',exact:true}).click();
  assert.equal(await card.getByRole('button',{name:'3 天',exact:true}).getAttribute('aria-pressed'),'true');
  await context.close();
  console.log('PASS: 320/390 postal selection and real saved 24h/3d schedule reload. No external postal or model requests.');
} finally {await browser.close();}
