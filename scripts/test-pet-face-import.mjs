import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {resolve,sep} from 'node:path';
import {chromium} from 'playwright';
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
try {
 const root=resolve('public'),origin='https://face.invalid';
 const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
 let oldMarkup=false;
 const errors=[];
 page.on('pageerror',e=>{errors.push(e.message);console.error(e.message)});
 page.setDefaultTimeout(8000);
 await page.route('**/*',async route=>{
   const url=new URL(route.request().url()),path=resolve(root,'.'+url.pathname);
   if(url.origin!==origin||!path.startsWith(root+sep))return route.abort();
   if(url.pathname==='/host')return route.fulfill({contentType:'text/html',body:'<meta name="viewport" content="width=device-width"><iframe style="width:100%;height:800px;border:none"></iframe>'});
   if(oldMarkup && url.pathname.endsWith('/vector-studio/index.html')){
     const html=(await readFile(path,'utf8')).replace(/<button type="button" data-dye-input="(\w+)"[^>]*>[^<]+<\/button><input hidden type="color" id="\1">/g,
       '<label>旧色<input type="color" id="$1"></label>').replaceAll('min="0" max="100" value="50" aria-label="全头渐变中点"','min="1" max="99" value="50" aria-label="全头渐变中点"');
     assert.ok(html.includes('旧色'));
     return route.fulfill({contentType:'text/html',body:html});
   }
   return route.fulfill({path}).catch(()=>route.abort());
 });
 await page.goto(origin+'/host');
 await page.evaluate(()=>{
   const frame=document.querySelector('iframe');
   const faces=[{name:'小小窝',selected:{fronthair:'fronthair_3',eyes:'eyes_2',mouth:'mouth_4',back2:'back2_10',skin:'skin_2'},
      tintColor:{fronthair:{color:'#137853'},eyes:{L:{color:'#3388ff'},R:{color:'#cc8844'}}}}];
   faces.push({...faces[0],name:'彼方',selected:{fronthair:'fronthair_custom',eyes:'eyes_custom'}},
     {...faces[0],name:'特别时光 520',selected:{fronthair:'fronthair_03',eyes:'eyes_02'}});
   addEventListener('message',e=>{
      if(e.data.type==='vector_pet_ready')frame.contentWindow.postMessage({type:'vector_pet_init',faces,charId:'a',spaceId:'qa',charName:'Test',project:window.reopen},location.origin);
      if(e.data.type==='vector_pet_save')window.saved=e.data.project;
   });
   frame.src='/like520/vector-studio/index.html?embed=desktop-pet#hair';
 });
 const f=page.frameLocator('iframe');
 const click=id=>f.locator(id).first().evaluate(x=>x.click());
 const read=async()=>{
   await page.evaluate(()=>window.saved=null);
   await click('#petSave');await page.waitForFunction(()=>window.saved);
   return page.evaluate(()=>window.saved);
 };
 await f.locator('header:not([inert])').waitFor({state:'attached',timeout:30000});
 await page.frames()[1].addStyleTag({path:'components/desktopPet/studioTide.css'});
 const apply=async styles=>{
   await click('#petFace');
   if(styles){await f.locator('#faceHair').check();await f.locator('#faceFeatures').check();}
   await f.locator('#faceApply').click();
   await f.locator('#faceImport').waitFor({state:'hidden'});
   await page.waitForTimeout(100);
 };
 const before=await read();
 await click('#petFace');
 assert.equal(await f.locator('#faceSkin').count(),0);
 await f.locator('#faceSource').selectOption({index:2});
 assert.ok(await f.locator('#faceHair').isEnabled());
 assert.ok(await f.locator('#faceFeatures').isEnabled());
 await f.locator('#faceSource').selectOption({index:1});
 assert.ok(await f.locator('#faceHair').isDisabled());
 assert.ok(await f.locator('#faceFeatures').isDisabled());
 await f.locator('#faceApply').click();
 await f.locator('#faceImport').waitFor({state:'hidden'});
 const colors=await read();
 assert.equal(colors.hairColor,'#137853');
 assert.equal(colors.edits[colors.selected.eyes]['right-iris'].color,'#cc8844');
 assert.deepEqual(colors.selected,before.selected);
 assert.deepEqual(colors.figure,before.figure);
 await click('#undo');
 await click('#petFace');
 await f.locator('#faceSource').selectOption({index:0});
 await f.locator('#faceImport button[value="cancel"]').click();
 await apply(false);
 const first=await read();
 assert.deepEqual(first.selected,before.selected);
 assert.deepEqual(first.figure,before.figure);
 assert.equal(first.hairColor,'#137853');
 assert.equal(first.edits[first.selected.eyes]['left-iris'].color,'#3388ff');
 assert.equal(first.edits[first.selected.eyes]['right-iris'].color,'#cc8844');
 await click('#undo');assert.deepEqual(await read(),before);
 await click('#redo');

 await click('[data-style="fronthair_04"]');
 const hair=await read();
 assert.equal(hair.selected.fronthair,'fronthair_04');
 assert.equal(hair.hairColor,'#137853');
 await apply(false);
 assert.deepEqual(await read(),hair);
 await apply(true);
 const final=await read();
 assert.equal(final.selected.fronthair,'fronthair_03');
 assert.equal(final.selected.back2,'back2_010');
 assert.equal(final.selected.eyes,'eyes_02');
 assert.equal(final.mouthStyle,'mouth_04');
 assert.deepEqual(final.figure,before.figure);
 const reopen=async project=>{
   await page.evaluate(p=>{
     window.reopen=p;
     document.querySelector('iframe').contentWindow.location.reload();
   },project);
   await page.waitForTimeout(200);
   await f.locator('header:not([inert])').waitFor({state:'attached',timeout:30000});
   return read();
 };
 const saved=await reopen(final);
 assert.equal(saved.hairColor,'#137853');
 assert.equal(saved.edits[saved.selected.eyes]['right-iris'].color,'#cc8844');
 assert.deepEqual(saved.selected,final.selected);
 hair.hairPieceColors=true;
 hair.hairColor='#ab8934';
 hair.edits.fronthair_04={center:{color:'#ee1133',angle:8,x:5,y:-4}};
 const highlights=await reopen(hair);
 await apply(false);
 const dyed=await read();
 assert.equal(dyed.hairColor,'#137853');
 assert.deepEqual(dyed.edits.fronthair_04,highlights.edits.fronthair_04);
 assert.equal(dyed.edits.fronthair_04.center.color,'#ee1133');
 assert.equal(dyed.edits.fronthair_04.center.angle,8);
 assert.deepEqual(dyed.selected,highlights.selected);
 const bow='cloth-8101220:whole';
 const look=structuredClone(final);
 look.figure.clothes.bow='cloth-8101220';
 look.figure.edits[bow]={color:'#123456',regionColors:{tails:'#abcdef'},x:12,angle:20,layer:1};
 const start=await reopen(look);
 assert.equal(start.figure.edits[bow].color,'#123456');
 await click('#sections button:last-child');
 await click('#figureNavigation button:has-text("领结")');
 await click('button:has-text("复原颜色")');
 const unpainted=(await read()).figure.edits[bow];
 assert.equal(unpainted.color,undefined);assert.equal(unpainted.regionColors,undefined);
 assert.equal(unpainted.x,12);assert.equal(unpainted.angle,20);
 await click('#undo');
 await click('button:has-text("复原形状")');
 const reset=(await read()).figure.edits[bow];
 assert.equal(reset.x,undefined);assert.equal(reset.angle,undefined);
 assert.equal(reset.color,'#123456');assert.equal(reset.regionColors.tails,'#abcdef');
 assert.equal(reset.layer,1);
 await page.frames()[1].evaluate(p=>window.restorePetVersion(p),start);
 assert.equal((await read()).figure.edits[bow].x,12);
 await click('#undo');
 assert.equal((await read()).figure.edits[bow].x,undefined);
 const savedOutfit=await page.frames()[1].evaluate(async p=>{
   const {petCloset}=await import('./petRuntime.js');
   const closet=petCloset('personal',p);
   await closet.save('测试领结');
   return (await closet.list()).rows.some(row=>row.kind==='outfit' && row.name==='测试领结');
 },start);
 assert.equal(savedOutfit,true);
 oldMarkup=true;
 const legacy={...dyed,hairColor:'#bce4ec',hairTipColor:'#e18779',hairBalance:75,
   hairGroupDyes:{fronthair:{root:'#112233',tip:'#445566',balance:22,follows:false}}};
 const upgraded=await reopen(legacy);
 assert.equal(await f.locator('[data-dye-input]').count(),6);
 assert.equal(await f.locator('#dyeSample input').getAttribute('max'),'100');
 oldMarkup=false;
 const current=await reopen(upgraded);
 for(const look of [upgraded,current]){
   for(const key of ['hairColor','hairTipColor','hairBalance','hairGroupDyes','selected'])
     assert.deepEqual(look[key],legacy[key]);
 }
 assert.deepEqual(errors,[]);
 console.log('Face import mobile passed');
}finally{await browser.close()}
