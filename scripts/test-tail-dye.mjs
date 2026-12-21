import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {resolve,sep} from 'node:path';
import {pathToFileURL} from 'node:url';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE?pathToFileURL(process.env.PLAYWRIGHT_MODULE).href:'playwright');
const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{channel:process.env.BROWSER_CHANNEL||'msedge'})});
const root=resolve('public'),origin='https://studio.example.invalid',errors=[];
try{
  const page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true,isMobile:true});
  page.setDefaultTimeout(12000);page.on('pageerror',err=>errors.push(err.message));
  await page.route('**/*',async route=>{
    const u=new URL(route.request().url()),p=resolve(root,'.'+decodeURIComponent(u.pathname));
    if(u.origin!==origin || !p.startsWith(root+sep))return route.abort();
    await route.fulfill({path:p}).catch(()=>route.abort());
  });
  const at=s=>page.locator(s),click=s=>at(s).evaluate(e=>e.click());
  const download=async id=>{
    const event=page.waitForEvent('download');await click(id);
    return readFile(await (await event).path());
  };
  const save=async()=>JSON.parse(await download('#save'));
  await page.goto(origin+'/like520/vector-studio/index.html?body=01#clothes');
  await at('header:not([inert])').waitFor({state:'attached',timeout:30000});
  await page.addStyleTag({path:'components/desktopPet/studioTide.css'});
  const base=await save();base.figure.clothes.headwear='cloth-266'; // 垂兔耳
  async function reopen(project){
    await at('#status').evaluate(e=>{e.textContent='';});
    await at('#open').setInputFiles({name:'synthetic.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(project))});
    await page.waitForFunction(()=>document.querySelector('#status').textContent==='已打开作品'||document.querySelector('#replace').open);
    if(await at('#replace').evaluate(e=>e.open))await click('#replace [value=open]');
    await page.waitForFunction(()=>document.querySelector('#status').textContent==='已打开作品');
  }
  const paint=async(id,hex)=>{
    await click('[data-dye-input="'+id+'"]');
    const field=at('#dyePicker input[type=text]');
    await field.focus();
    await page.setViewportSize({width:390,height:380});
    await field.fill(hex);
    await click('#dyePicker button:last-child');
    await page.setViewportSize({width:390,height:844});
    await page.waitForTimeout(100);
  };
  const slide=async value=>at('#tailSample input').evaluate((s,n)=>{
    s.value=n;s.dispatchEvent(new Event('input'));s.dispatchEvent(new Event('change'));
  },value);
  for(const id of [79,90,91,189,273,274,307]){
    await click('#workspaceModes [data-workspace-mode=library]');
    await click('[data-clothing-slot=back]');
    await click('[data-wardrobe-view=tails]');
    await click('[data-garment="cloth-'+id+'"]');
    await click('#workspaceModes [data-workspace-mode=color]');
    await at('#dualTail').waitFor({state:'visible',timeout:2500});
    await at('#dualTail').check();
    await paint('tailRootDye','1177ee');
    await paint('tailTipDye','#ee5577');
    const node='#stage [data-figure-part="cloth-'+id+':whole"]';
    const fill=()=>at(node+' > path').first().getAttribute('fill');
    await slide(0);assert.equal(await fill(),'#ee5577');
    await slide(100);assert.equal(await fill(),'#1177ee');
    await slide(75);
    const ramp=at(node+' linearGradient[id^="tail-dye"]');
    assert.equal(await ramp.locator('stop').first().getAttribute('offset'),'0.5');
    const saved=await save();
    const edit=saved.figure.edits['cloth-'+id+':whole'];
    assert.deepEqual(edit.tailDye,{enabled:true,tip:'#ee5577',balance:75});
    await reopen(saved);
    assert.equal(await ramp.count(),1);
    console.log('passed',id);
  }
  await click('#sections button:nth-child(3)');
  await click('[data-body-slot=special]');
  for(const style of ['snake','deer']){
    await click('#workspaceModes [data-workspace-mode=library]');
    await click('[data-special-body-style="'+style+'"]');
    await click('#workspaceModes [data-workspace-mode=color]');
    await at('#dualTail').check();
    await slide(35);
    const saved=await save();
    assert.equal(saved.figure.specialTailDyes[style].balance,35);
    await reopen(saved);
    const result=await page.evaluate(async raw=>{
      const runtime=await import('/like520/vector-studio/petRuntime.js');
      const host=document.createElement('div');document.body.append(host);
      const player=await runtime.mountVectorPet(host,raw);
      player.play('idle');
      const node=host.querySelector('[data-puppet] [data-special-body]');
      const result=[node?.dataset.specialBody,!!node?.querySelector('linearGradient')];
      player.dispose();host.remove();return result;
    },saved);
    assert.deepEqual(result,[style,true]);
    console.log('passed',style);
  }
  assert.deepEqual(errors,[]);
}finally{await browser.close()}
