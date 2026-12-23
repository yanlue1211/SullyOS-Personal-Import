import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {resolve,sep} from 'node:path';
import {pathToFileURL} from 'node:url';

const {chromium}=await import(process.env.PLAYWRIGHT_MODULE?pathToFileURL(process.env.PLAYWRIGHT_MODULE).href:'playwright');
const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{channel:process.env.BROWSER_CHANNEL||'msedge'})});
const origin='https://studio.example.invalid',root=resolve('public');
try{
  for(const width of [390,320]){
    const mobile=true;
    const page=await browser.newPage({viewport:mobile?{width,height:844}:{width:1280,height:880},hasTouch:mobile,isMobile:mobile});
    const errors=[];
    page.setDefaultTimeout(8000);
    page.on('pageerror',error=>{errors.push(error.message);console.error(error);});
    await page.route('**/*',async route=>{
      const url=new URL(route.request().url()),path=resolve(root,'.'+decodeURIComponent(url.pathname));
      if(url.origin!==origin || !path.startsWith(root+sep))return route.abort();
      await route.fulfill({path}).catch(()=>route.abort());
    });
    const open=async(suffix='?body=01#clothes')=>{
      await page.goto(origin+'/like520/vector-studio/index.html'+suffix);
      await page.locator('header:not([inert])').waitFor({timeout:30000,state:'attached'});
      if(mobile)await page.addStyleTag({path:'components/desktopPet/studioTide.css'});
    };
    const click=locator=>mobile?locator.tap():locator.click();
    const workspace=async name=>{
      if(mobile)await click(page.locator('#workspaceModes [data-workspace-mode="'+name+'"]'));
    };
    const save=async()=>{
      const download=page.waitForEvent('download');
      await page.locator('#save').evaluate(button=>button.click());
      return JSON.parse(await readFile(await (await download).path(),'utf8'));
    };

    await open('');
    await click(page.locator('#styles [data-style="fronthair_centerpart2"]'));
    await workspace('color');
    const el=id=>page.locator('#'+id);
    const type=async(id,value)=>{
      const code=el(id+'Code');
      await code.fill(value);await code.press('Enter');
    };
    await click(el('mobileGradientToggle'));
    await el('gradientScope').selectOption('all');
    await el('dualDye').check();
    await type('rootDye','123456');
    await type('tipDye','#aabbcc');
    await click(page.locator('#dualColors .dye-swap'));
    assert.equal((await save()).hairColor,'#aabbcc');
    await click(el('undo'));
    assert.equal((await save()).hairColor,'#123456');
    await el('gradientScope').selectOption('group');
    await el('followWholeDye').uncheck();
    await type('groupTipDye','ab1245');
    await el('gradientScope').selectOption('picked');
    await el('pieceDyeOn').check();
    await type('pieceTipDye','00aaff');
    await type('pieceTipDye','invalid');
    assert.equal(await el('pieceTipDye').inputValue(),'#00aaff');
    const slider=page.locator('#pieceDyeSample input');
    await slider.focus();
    await slider.press('ArrowRight');
    assert.equal(await slider.inputValue(),'51');
    await click(page.locator('#pieceDyeColors .dye-swap'));
    assert.equal(await el('pieceRootDye').inputValue(),'#00aaff');
    await click(el('undo'));
    assert.equal(await el('pieceTipDye').inputValue(),'#00aaff');
    const draft=await save();
    assert.equal(draft.hairGroupDyes.fronthair.tip,'#ab1245');
    const slots=draft.edits[draft.selected.fronthair];
    assert.equal(Object.values(slots).filter(p=>p.pieceDye?.tip==='#00aaff').length,1);
    // Use painted SVG coordinates, not a synthetic click on the picker.
    await click(el('pieceRootDyePick'));
    await el('pickPartHint').waitFor({state:'visible'});
    const point=await page.evaluate(()=>{
      const stage=document.getElementById('stage'), box=stage.getBoundingClientRect();
      for(let y=box.top;y<box.bottom;y+=2)for(let x=box.left;x<box.right;x+=2){
        const hit=document.elementFromPoint(x,y);
        const hair=hit?.closest('[data-hair-color]');
        if(hair && hair.dataset.category!=='fronthair' && hair.dataset.hairColor==='#123456')return {x,y};
      }
    });
    assert.ok(point);
    await page.touchscreen.tap(point.x,point.y);
    await el('pickPartHint').waitFor({state:'hidden'});
    assert.ok(['#123456','#aabbcc'].includes(await el('pieceRootDye').inputValue()));
    const before=await el('pieceTipDye').inputValue();
    await click(el('pieceTipDyePick'));
    await click(el('pickPartHint'));
    assert.equal(await el('pieceTipDye').inputValue(),before);
    await el('pieceTipDyeCode').focus();
    await page.setViewportSize({width,height:380});
    await page.waitForTimeout(180);
    assert.ok(await el('pieceTipDyeCode').evaluate(e=>document.activeElement===e && e.getBoundingClientRect().bottom<=innerHeight));
    await type('pieceTipDye','102030');
    await page.setViewportSize({width,height:844});
    await page.waitForTimeout(180);
    const updated=await save();
    const slot=updated.edits[updated.selected.fronthair].center;
    assert.equal(slot.pieceDye.tip,'#102030');
    assert.equal(slot.pieceDye.balance,51);
    await el('open').setInputFiles({name:'look.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(updated))});
    await page.waitForFunction(()=>document.querySelector('#status').textContent==='已打开作品');
    assert.deepEqual((await save()).edits[updated.selected.fronthair].center.pieceDye,slot.pieceDye);
    console.log(width,'双色、吸色、取消、键盘、保存和回读通过');
    assert.deepEqual(errors,[]);
    await page.close();
  }
}finally{await browser.close();}
