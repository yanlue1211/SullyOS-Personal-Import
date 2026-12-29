const {chromium}=require('playwright');
const fs=require('node:fs');
(async()=>{
 const browser=await chromium.launch({headless:true});
 const page=await browser.newPage({viewport:{width:390,height:844}});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 fs.mkdirSync('output/chat-message-spacing',{recursive:true});
 let count=0;
 try{
 for(const card of ['vr_card','phone_card','phone_ai','food','recall']) for(const style of ['plain','dog','yellow','green','large']){
  await page.goto(`http://127.0.0.1:5183/test/fixtures/chat-message-spacing.html?card=${card}&style=${style}`);
  const heart=page.locator('[data-test-message="0"] .inner-voice-chip');await heart.waitFor();
  await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
  const metrics=await page.evaluate(()=>{
   const heart=document.querySelector('[data-test-message="0"] .inner-voice-chip');
   const a=heart.getBoundingClientRect();const b=document.querySelector('[data-test-message="1"]').getBoundingClientRect();
   const hit=document.elementFromPoint(a.x+a.width/2,a.y+a.height/2);
   return {bottom:a.bottom,next:b.top,clickable:!!hit&&heart.contains(hit)};
  });
  if(metrics.bottom>metrics.next+.5||!metrics.clickable) throw new Error(`${card}/${style}: ${JSON.stringify(metrics)}`);
  await heart.click();await page.getByRole('dialog',{name:'角色心声'}).waitFor();await page.getByRole('button',{name:'关闭心声'}).click();
  const emoji=page.locator('[data-test-message="3"] .sully-emoji-msg');await emoji.first().waitFor();
  const img=await emoji.first().boundingBox(), next=await page.locator('[data-test-message="4"]').boundingBox();
  if(img&&next&&img.y+img.height>next.y+.5)throw new Error(`${card}/${style}: emoji overlap`);
  if(style!=='plain')await page.screenshot({path:`output/chat-message-spacing/${card}-${style}.png`,fullPage:true});
  count++;
 }
 for(const width of [320,390]) for(const card of ['anyu_card','moments_card']){
  await page.setViewportSize({width,height:844});
  await page.goto('http://127.0.0.1:5183/test/fixtures/chat-message-spacing.html?style=yellow&card='+card);
  const note=page.locator('[data-test-message="1"] .journal-note');
  const header=note.locator('summary');
  await header.click();
  const text=await note.innerText();
  if(!text.includes(card==='anyu_card'?'睡了一整晚':'去看海')||/动态ID|经历记录/.test(text))throw Error(card+' body');
  if(card==='anyu_card' ? text.split('恢复 +3 个百分点').length!==2 : text.includes('本人评论了这条朋友圈'))throw Error(card+' repeated summary');
  if(await note.evaluate(el=>el.scrollWidth>el.clientWidth+1 || el.getBoundingClientRect().right>innerWidth+1))throw Error(card+' overflow');
  await note.screenshot({path:'output/chat-message-spacing/'+card+'-'+width+'.png'});
  await header.click();
  if(await note.evaluate(el=>el.open))throw Error(card+' collapse');
 }
 if(errors.length)throw new Error(errors.join('\n'));
 console.log(`${count} browser geometry + heart click scenarios passed`);
 }catch(error){await page.screenshot({path:'output/chat-message-spacing/failure.png',fullPage:true});console.error('Page errors:',errors);throw error;}finally{await browser.close();}
})().catch(e=>{console.error(e);process.exit(1)});
