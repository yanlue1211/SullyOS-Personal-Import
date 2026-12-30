import {createRequire} from 'node:module';
import {mkdir} from 'node:fs/promises';
import assert from 'node:assert/strict';
const require=createRequire(import.meta.url),{chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const browser=await chromium.launch({headless:true});
const dir=process.env.ITINERARY_SCREENSHOTS||'/tmp/itinerary-preview';
await mkdir(dir,{recursive:true});
try{
 for(const width of [320,390]){
  const page=await browser.newPage({viewport:{width,height:844}}),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.goto('http://127.0.0.1:5197/test/fixtures/itinerary-personal.html');
  await page.getByRole('button',{name:'全团',exact:true}).waitFor();
  // Selected member must exclude another member's overlap.
  await page.getByRole('button',{name:'成员甲（跟随行程）',exact:true}).click();
  await page.getByText('长沙节目录制',{exact:true}).waitFor();
  assert.equal(await page.getByText('声乐合练',{exact:true}).count(),0);
  assert.equal(await page.getByText('私下约饭',{exact:true}).count(),0);
  assert.equal(await page.getByText('时间重叠',{exact:true}).count(),0);
  await page.getByText('私人日程',{exact:true}).waitFor();
  await page.getByText('时间待定',{exact:false}).first().waitFor();
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  await page.screenshot({path:dir+'/calendar-'+width+'.png'});
  await page.getByRole('button',{name:'全团',exact:true}).click();
  await page.getByText('时间重叠',{exact:true}).first().waitFor();
  await page.getByText("时间重叠",{exact:true}).first().scrollIntoViewIfNeeded();
  await page.screenshot({path:dir+'/cards-'+width+'.png'});
  await page.locator('summary').filter({hasText:'行程设置'}).click();
  await page.locator('summary').filter({hasText:'成员与独立角色'}).click();
  await page.getByLabel('成员甲行程跟随').waitFor();
  assert.equal(await page.getByLabel('成员甲行程跟随').inputValue(),'a');
  await page.getByLabel('成员甲行程跟随').scrollIntoViewIfNeeded();
  await page.screenshot({path:dir+'/settings-'+width+'.png'});
  await page.locator('nav').getByRole('button',{name:'桌面日历',exact:true}).click();
  const desktop=page.getByRole('region',{name:'时光契约桌面日历'});
  await desktop.getByRole('button',{name:'下个月',exact:true}).click();
  const match=desktop.getByRole('button',{name:/02 行程 4项/});
  await match.waitFor();await match.click();
  await desktop.getByText(/· 4项/).waitFor();
  assert.equal(await desktop.locator('[data-calendar-list] > button').count(),4);
  await page.screenshot({path:dir+'/desktop-'+width+'.png'});
  await page.locator('nav').getByRole('button',{name:'行程页',exact:true}).click();
  await page.getByText('长沙节目录制',{exact:true}).waitFor();
  await page.locator('summary').filter({hasText:'整月重排'}).click();
  await page.getByRole('button',{name:'清空当月计划',exact:true}).click();
  await page.getByRole('button',{name:'保留计划',exact:true}).click();
  await page.getByText('长沙节目录制',{exact:true}).waitFor();
  await page.getByRole('button',{name:'清空当月计划',exact:true}).click();
  await page.getByRole('button',{name:'确认清空',exact:true}).click();
  await page.getByText('暂无行程',{exact:true}).waitFor();
  assert.deepEqual(errors,[]);
  await page.close();
 }
 console.log('PASS: 320/390 real calendar UI, member follower privacy, month clearing, dashboard mixed categories/count; screenshots saved.');
}finally{await browser.close()}
