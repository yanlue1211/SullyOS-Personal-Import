import {pathToFileURL} from 'node:url';
import {mkdir} from 'node:fs/promises';
const {chromium}=await import(pathToFileURL(process.env.YUEQI_PLAYWRIGHT_MODULE));
const browser=await chromium.launch({headless:true,args:['--autoplay-policy=no-user-gesture-required']});
await mkdir('test-results/yueqi',{recursive:true});
try{
 for(const width of [320,390]){
  const page=await browser.newPage({viewport:{width,height:844}});const errors=[];page.on('pageerror',e=>errors.push(String(e)));
  await page.goto('http://127.0.0.1:4183/test/fixtures/handsfree-browser.html');
  await page.evaluate(()=>window.__hfQA.level(0));
  await page.waitForFunction(()=>window.__hfQA.audioTime()>=.25);
  console.log('Hands-free source ready',width);
  await page.getByRole('button',{name:'开启免手持'}).click();
  await page.getByRole('status').filter({hasText:'等你开口'}).waitFor();
  if(await page.evaluate(()=>window.__hfQA.sent)!==0)throw Error('Synthetic microphone emitted a startup transient: '+JSON.stringify(await page.evaluate(()=>({times:window.__hfQA.sendTimes,meter:window.__hfQA.meter}))));
  await page.evaluate(()=>window.__hfQA.level(.08));
  await page.getByRole('status').filter({hasText:'听到你在说话'}).waitFor();await page.waitForTimeout(600);
  await page.evaluate(()=>window.__hfQA.interrupt());await page.waitForFunction(()=>window.__hfQA.analysisState()==='running');
  // Use the same audio-sample clock as the continuous meter. Headless audio
  // can advance at a different rate from wall-clock timers under CI load.
  await page.evaluate(()=>window.__hfQA.pauseFor(2.6));
  await page.getByRole('status').filter({hasText:'秒后发送'}).waitFor();
  await page.screenshot({path:`test-results/yueqi/${width}-handsfree-countdown.png`});
  if(await page.locator('body').evaluate(el=>el.scrollWidth>innerWidth))throw Error('Hands-free controls overflow');
  await page.waitForFunction(()=>window.__hfQA.audioTime()>=window.__hfQA.resumeAudioAt);
  const pause=await page.evaluate(()=>window.__hfQA.resumeAudioAt-window.__hfQA.pauseAudioStart);
  if(Math.abs(pause-2.6)>.001)throw Error('Test source pause duration changed: '+pause);
  await page.getByRole('status').filter({hasText:'听到你在说话'}).waitFor();
  if(await page.evaluate(()=>window.__hfQA.sent)!==0)throw Error('Mid-sentence pause sent too early: '+JSON.stringify(await page.evaluate(()=>({times:window.__hfQA.sendTimes,start:window.__hfQA.pauseAudioStart,resume:window.__hfQA.resumeAudioAt,meter:window.__hfQA.meter}))));
  console.log('Audio-clock mid-sentence pause preserved',width);
  await page.waitForTimeout(500);await page.evaluate(()=>window.__hfQA.level(0));
  await page.waitForFunction(()=>window.__hfQA.sent===1);
  await page.getByRole('status').filter({hasText:'等你开口'}).waitFor();
  await page.evaluate(()=>window.__hfQA.interrupt(true));
  await page.getByRole('status').filter({hasText:'停顿检测暂停'}).waitFor();
  await page.screenshot({path:`test-results/yueqi/${width}-handsfree-paused.png`});
  await page.getByRole('button',{name:'说完了',exact:true}).click();
  await page.waitForFunction(()=>window.__hfQA.sent===2);
  await page.evaluate(()=>window.__hfQA.unblock());
  await page.getByRole('button',{name:'关闭免手持'}).waitFor();
  if(errors.length)throw Error(errors.join('\n'));
  await page.getByRole('button',{name:'关闭免手持'}).click();
  // Quiet, modulated voice starts before calibration. The old fixed floor and
  // opening noise estimate could leave this stuck at "waiting" forever.
  await page.evaluate(()=>{const q=window.__hfQA;let index=0;const levels=[.004,.012,.005,.01,.006];q.lowSpeechTimer=setInterval(()=>q.level(levels[index++%levels.length]),100);});
  await page.getByRole('button',{name:'开启免手持'}).click();
  await page.getByRole('status').filter({hasText:'听到你在说话'}).waitFor();
  await page.screenshot({path:`test-results/yueqi/${width}-handsfree-soft-voice.png`});
  await page.waitForTimeout(500);
  await page.evaluate(()=>{clearInterval(window.__hfQA.lowSpeechTimer);return window.__hfQA.level(0);});
  await page.waitForFunction(()=>window.__hfQA.sent===3);
  await page.getByRole('button',{name:'关闭免手持'}).click();console.log('PASS: hands-free real audio, pause restart, interruption/manual finish, soft speech',width);await page.close();
 }
}finally{await browser.close();}
