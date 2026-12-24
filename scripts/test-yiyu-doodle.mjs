import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
const { chromium }=createRequire(import.meta.url)('playwright');
const rich={svg:"<svg viewBox='0 0 320 400'><defs><linearGradient id='sky'><stop offset='0' stop-color='#324477'/><stop offset='1' stop-color='#f9caaa'/></linearGradient></defs><rect width='320' height='400' fill='url(#sky)'/><path d='M20 320 Q100 220 160 310 T300 300 Z' fill='#788c84'/><circle cx='246' cy='55' r='20' fill='#fff'/></svg>"};
const old=[{color:'#123456',width:2,shape:'ellipse',fill:'#fedcba',points:[[20,20],[180,180]],ratio:'wide',opacity:.8}];
const body='完整原稿细节（只在原稿中显示）',caption='今晚送你晚霞。',oldBody='旧画长篇描述（不可放入前层）';
for(const width of [320,390]){
 const browser=await chromium.launch({headless:true,executablePath:process.env.YIYU_CHROMIUM||undefined,args:process.env.YIYU_SINGLE_PROCESS==='1'?['--single-process','--no-zygote']:[]});
 try{
  const page=await browser.newPage({viewport:{width,height:844},isMobile:true,hasTouch:true,acceptDownloads:true});
  const errors=[],external=[];
  page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>{if(r.url().includes('bad.invalid'))external.push(r.url());});
  await page.goto('http://127.0.0.1:5183/test/fixtures/yiyu.html');
  await page.waitForFunction(()=>window.yiyuQA?.ready);
  await page.getByLabel('当前角色').selectOption('yiyu-a');
  await page.frameLocator('iframe').locator('#items button').first().waitFor();
  await page.evaluate(async({rich,old,body,caption,oldBody})=>{
    const q=window.yiyuQA;
    await q.perform('yiyu-a',{action:'leave',items:[{type:'doodle',title:'原稿标题',text:body,caption,drawing:rich}]},"browser-new");
    await q.perform('yiyu-a',{action:'leave',items:[{type:'doodle',text:oldBody,drawing:old}]},"browser-old");
    let denied=false;
    try{await q.perform('yiyu-a',{action:'leave',items:[{type:'doodle',text:'恶意图',drawing:{svg:"<svg viewBox='0 0 100 100'><image href='https://bad.invalid/x'/></svg>"}}]},"browser-danger");}catch{denied=true;}
    if(!denied)throw Error('malicious SVG accepted');
  },{rich,old,body,caption,oldBody});
  const frame=page.frameLocator('iframe');
  const fresh=frame.locator('#items button').filter({hasText:caption});
  await fresh.waitFor();
  const image=fresh.locator('img[data-yy-doodle-ready]');
  await image.waitFor();
  await image.evaluate(img=>img.decode());
  assert.deepEqual(await image.evaluate(img=>[img.naturalWidth,img.naturalHeight]),[320,400]);
  assert.equal(await frame.getByText(body).count(),0);
  await fresh.click();
  await page.getByRole('button',{name:'看原稿',exact:true}).waitFor();
  assert.equal(await page.getByText(body,{exact:true}).count(),0);
  assert.equal(await page.getByRole('button',{name:'下载涂鸦',exact:true}).count(),0);
  await page.getByText(caption,{exact:true}).waitFor();
  await page.getByLabel('真实涂鸦').evaluate(img=>img.decode());
  await page.getByRole('button',{name:'查看涂鸦原稿',exact:true}).click();
  await page.getByText(body,{exact:true}).waitFor();
  const download=page.waitForEvent('download');
  await page.getByRole('button',{name:'下载涂鸦'}).click();
  const file=await download;
  assert.equal(file.suggestedFilename(),'原稿标题.svg');
  await page.getByRole('button',{name:'小隅',exact:true}).click();

  // Existing themed paper: only the old 256-unit outline existed in the theme.
  // The trusted renderer substitutes the exact wide filled original in its own
  // place instead of asking the role to regenerate the user's decoration.
  await page.evaluate(async()=>{
    const q=window.yiyuQA,s=await q.S.getSpace('yiyu-a');
    const design={...q.defaultDesign,html:'<main id="legacy"></main>',css:'main{padding:10px}button{min-height:44px}img{max-width:100%;height:auto}',js:`
      (async()=>{const p=await yiyu.list(),host=document.querySelector('#legacy');for(const i of p.items.filter(x=>x.type==='doodle')){
        const box=document.createElement('section');box.setAttribute('data-yy-item',i.id);
        const b=document.createElement('button');b.textContent=i.drawing?'展开旧画':'展开新画';
        b.onclick=()=>{box.innerHTML='<svg viewBox="0 0 256 256"><polyline points="20,20 180,180"/></svg><p></p><button>看原稿</button>';
          box.querySelector('p').textContent=i.text;
          box.querySelector('button').onclick=()=>yiyu.openItem(i.id);};
        box.append(b);host.append(box);
      }})()`,cabinetArt:{css:'.legacy-art{max-width:100%}',js:`function renderObject(i){let e=document.createElement('div');e.textContent='旧柜物件';return e}function renderDetail(i){let e=document.createElement('div');e.innerHTML='<svg viewBox="0 0 256 256"><polyline points="20,20 180,180"/></svg>';e.append(document.createTextNode(i.text));return e}`}};
    const draft=await q.S.saveDraft('yiyu-a',design,s.space.revision,s.draft?.at||0,s.space.generation);
    await q.S.publish('yiyu-a',s.space.revision,draft.at);
  });
  await frame.getByRole('button',{name:'展开旧画'}).waitFor();
  await frame.getByRole('button',{name:'展开旧画'}).click();
  const replacement=frame.locator('#legacy img[data-yy-doodle-ready]');
  await replacement.waitFor();
  await replacement.evaluate(img=>img.decode());
  assert.deepEqual(await replacement.evaluate(img=>[img.naturalWidth,img.naturalHeight]),[384,256]);
  assert.equal(await frame.locator('#legacy svg[viewBox="0 0 256 256"]').count(),0);
  assert.equal(await frame.getByText(oldBody).count(),0);
  await replacement.click();
  await page.getByText(oldBody,{exact:true}).waitFor();
  await page.getByRole('button',{name:'小隅',exact:true}).click();
  await frame.getByRole('button',{name:'展开新画'}).click();
  await page.getByText(caption,{exact:true}).waitFor();
  assert.equal(await page.getByText(body,{exact:true}).count(),0);
  await page.getByRole('button',{name:'小隅',exact:true}).click();

  // Custom cabinet first layer supports a declared / legacy real image as well.
  await page.evaluate(async()=>{
    const q=window.yiyuQA,items=(await q.S.list('yiyu-a')).items;
    const id=items.find(i=>i.type==='doodle'&&i.caption==='今晚送你晚霞。').id;
    await q.perform('yiyu-a',{action:'archive',id},'browser-archive-rich');
  });
  await page.getByRole('button',{name:'历史',exact:true}).click();
  const cabinet=page.frameLocator('iframe');
  // Cabinet row is labelled by the separate caption, not the full description.
  await cabinet.getByRole('button',{name:caption,exact:true}).click();
  const art=cabinet.locator('#cabinet-art img[data-yy-doodle-ready]');
  await art.waitFor();await art.evaluate(img=>img.decode());
  assert.deepEqual(await art.evaluate(img=>[img.naturalWidth,img.naturalHeight]),[320,400]);
  assert.equal(await cabinet.getByText(body).count(),0);
  await cabinet.getByText(caption,{exact:true}).waitFor();
  await cabinet.getByRole('button',{name:'看原稿'}).click();
  await page.getByText(body,{exact:true}).waitFor();
  assert.deepEqual(external,[]);assert.deepEqual(errors,[]);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  console.log('PASS '+width+'px: rich artwork decoding, old stroke exact replacement, separate caption/raw description, original download, legacy design and custom cabinet, malicious markup rejection');
 }finally{await browser.close();}
}
