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
  await reopen(base);
  await at('#stage [data-figure-part="cloth-266:left"]').waitFor();
  const framing=async()=>{const svg=String(await download('#export'));return svg.match(/viewBox="([^"]+)"/)[1].trim().split(/\s+/).map(Number);};
  let frame=await framing();
  // Some body presets already extend beyond the ordinary template; exercise
  // the real extended case even if the catalog's neutral pose is updated.
  if(frame[2]<=474){
    for(const side of ['left','right'])base.figure.edits['cloth-266:'+side]={y:-45};
    await reopen(base);frame=await framing();
  }
  assert.ok(frame[2]>474 && frame[1]<0,'extended portrait '+frame);
  const reference=await download('#exportPortrait');
  const {png,x,y}=await page.evaluate(async input=>{
    const img=new Image();img.src='data:image/png;base64,'+input;await img.decode();
    const c=document.createElement('canvas');c.width=c.height=img.width;
    if(c.width!==1024)throw Error('not the portrait');
    const ctx=c.getContext('2d',{willReadFrequently:true});ctx.drawImage(img,0,0);
    const src=ctx.getImageData(0,0,c.width,c.height).data;
    // A visible point inside the upper-left silhouette of the actual export.
    let x,y;
    outer:for(let i=40;i<460;i+=2)for(let j=22;j<430;j+=2){
      if([[-6,0],[6,0],[0,-6],[0,6],[0,0]].every(([dx,dy])=>src[4*((j+dy)*1024+i+dx)+3]>245)){x=i;y=j;break outer;}
    }
    if(!x)throw Error('no opaque reference patch');
    ctx.clearRect(0,0,1024,1024);
    ctx.fillStyle='#ff00df';ctx.fillRect(x-5,y-5,10,10);
    return {x,y,png:c.toDataURL().split(',')[1]};
  },reference.toString('base64'));
  const mark=async()=>page.evaluate(async input=>{
    const i=new Image();i.src='data:image/png;base64,'+input;await i.decode();
    const c=document.createElement('canvas');c.width=c.height=1024;let ctx=c.getContext('2d');ctx.drawImage(i,0,0);
    const p=ctx.getImageData(0,0,1024,1024).data;let sx=0,sy=0,n=0;
    for(let k=0;k<p.length;k+=4)if(p[k]>240 && p[k+1]<20 && p[k+2]>202 && p[k+3]>220){sx+=(k/4)%1024+.5;sy+=Math.floor(k/4/1024)+.5;n++;}
    if(n<6)throw Error('reference mark not drawn: '+n);
    return [sx/n,sy/n];
  },(await download('#exportPortrait')).toString('base64'));
  const gap=xy=>Math.hypot(xy[0]-x,xy[1]-y);
  const file={name:'头饰-弧线.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')};
  const slot='[data-clothing-slot="headwear"]';
  await click(slot);await click('[data-garment-action=layer]');
  async function upload(source){
    await click('#openArtwork');await at('#artworkType').selectOption('cloth:headwear');
    if(source)await at('#artworkFrame').selectOption(source);
    await at('#artworkFile').setInputFiles(file);await at('#artworkDialog').waitFor({state:'hidden'});
  }
  await upload(); // default = current transparent portrait
  const good=await mark();assert.ok(gap(good)<2.5,'portrait paint drift: '+[good,x,y]);
  const saved=await save();await reopen(saved);assert.ok(gap(await mark())<2.5);
  await reopen(base);await click(slot);await upload('template');
  const old=await save(),before=await mark();assert.ok(gap(before)>3,'could not distinguish old placement: '+[frame,before,x,y]);
  const key=old.figure.clothes.headwear.at(-1)+':whole',art=old.figure.edits[key];
  await reopen(old);await click(slot);
  await click('[data-garment-action=single]'); // Select existing instance; do not add a copy.
  const id=key.split(':')[0];await click('[data-garment="'+id+'"]');
  await click('[data-workspace-mode=adjust]');
  const align=at('[data-align-portrait]');await align.tap();
  const corrected=await save(),fixed=await mark();
  assert.ok(gap(fixed)<2.5,'old corrected mark drift: '+[fixed,x,y]);
  assert.deepEqual(corrected.figure.clothes,old.figure.clothes);
  assert.equal(corrected.figure.edits[key].texture,art.texture);
  await click('#undo');assert.deepEqual(await mark(),before);
  await click('#redo');assert.deepEqual(await mark(),fixed);
  await reopen(corrected);assert.deepEqual(await mark(),fixed);
  // A duplicate can have its own corrected mount without dragging the
  // original off its saved position or changing the closet stacking order.
  const two=structuredClone(old),copy=id+'-copy-2',copyKey=copy+':whole';
  two.figure.clothes.headwear=[...two.figure.clothes.headwear,copy];
  two.figure.edits[copyKey]=structuredClone(two.figure.edits[key]);
  async function stageMatrix(garment){
    return at('#stage [data-figure-part="'+garment+':whole"]').getAttribute('transform');
  }
  await reopen(two);
  const originalMatrix=await stageMatrix(id);assert.equal(await stageMatrix(copy),originalMatrix);
  // Tap the second part as selected by the editor. Both saved instances are worn.
  await click('#workspaceModes [data-workspace-mode=library]');await click(slot);
  await click('[data-garment="'+id+'"]'); // select current instance in single mode
  await click('[data-workspace-mode=adjust]');
  // Parts share a user-defined label; the last tab belongs to the second instance.
  await at('#figurePanel .figure-parts button[aria-label="头饰-弧线"]').last().evaluate(e=>e.click());
  await align.tap();
  assert.equal(await stageMatrix(id),originalMatrix);
  assert.notEqual(await stageMatrix(copy),originalMatrix);
  const isolated=await save();
  assert.deepEqual(isolated.figure.edits[key],two.figure.edits[key]);
  assert.deepEqual(isolated.figure.clothes,two.figure.clothes);
  await reopen(isolated);assert.equal(await stageMatrix(id),originalMatrix);assert.notEqual(await stageMatrix(copy),originalMatrix);

  // Layered clothing imports preview and place layers against the same portrait.
  await reopen(base);await click('#openArtwork');
  await at('#artworkFrame').selectOption('portrait');
  await click('[data-artwork-kind=clothes]');await at('#artworkSetFiles').setInputFiles(file);
  await at('#artworkSetApply:enabled').waitFor();
  await at('#artworkPreview img[src^="blob:"]').evaluate(image=>image.decode());
  await at('#artworkSetApply').tap();await at('#artworkDialog').waitFor({state:'hidden'});
  const layered=await save(),setId=Object.keys(layered.figure.edits).find(k=>layered.figure.edits[k].garmentArt?.setId);
  assert.deepEqual(layered.figure.edits[setId].garmentArt.mount,corrected.figure.edits[key].garmentArt.mount);
  // Keep the original 10px mark in both import paths and across a save.
  await reopen(base);await click(slot);await click('[data-garment-action=layer]');await click('#openArtwork');
  await click('[data-artwork-kind=single]');await at('#artworkType').selectOption('cloth:headwear');
  assert.equal(await at('#artworkHD').isChecked(),false);
  await at('#artworkHD').check();await at('#artworkFrame').selectOption('portrait');
  await at('#artworkFile').setInputFiles(file);await at('#artworkDialog').waitFor({state:'hidden'});
  const hd=await save(),texture=Object.values(hd.figure.edits).find(edit=>edit.garmentArt?.group==='headwear').texture;
  const width=async src=>page.evaluate(async src=>{const img=new Image();img.src=src;await img.decode();return img.width;},src);
  assert.ok(await width(texture)>=10);
  await reopen(hd);assert.ok(gap(await mark())<2.5);
  await reopen(base);await click('#openArtwork');await click('[data-artwork-kind=clothes]');
  await at('#artworkHD').check();await at('#artworkSetFiles').setInputFiles(file);
  await at('#artworkSetApply:enabled').waitFor();
  assert.equal(await at('#artworkLayers img').first().getAttribute('src'),texture);
  assert.deepEqual(errors,[]);
  console.log('PASS 390px: portrait '+frame.join(',')+'; reference '+[x,y]+'; legacy '+before.map(n=>n.toFixed(2))+'; aligned '+fixed.map(n=>n.toFixed(2))+'; undo/redo, reopen, unchanged layer order and texture');
}finally{await browser.close();}
