import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
const {chromium} = await import(pathToFileURL(process.env.VOICE_PLAYWRIGHT_MODULE).href);
const browser = await chromium.launch({executablePath:process.env.VOICE_CHROMIUM_EXECUTABLE || undefined,
  args:['--no-sandbox','--use-fake-ui-for-media-stream','--use-fake-device-for-media-stream']});
try {
  for (const width of [320,390]) {
    const context = await browser.newContext({viewport:{width,height:844},isMobile:true,hasTouch:true,permissions:['microphone']});
    const page = await context.newPage(), requests = [], errors = [];
    page.on('pageerror',e => errors.push(e.message));
    await page.route('**/voice-reference-test/v1/chat/completions',route => {
      const body=route.request().postDataJSON(); requests.push(body);
      return route.fulfill({json:{choices:[{message:{content:body.messages[0].content.includes('transcript') ? JSON.stringify({transcript:'本次原话',analysis:'带明显撒娇语气。'}) : '整体音乐风格轻快。'}}]}});
    });
    await page.goto('http://127.0.0.1:5183/test/fixtures/voice-reference.html');
    await page.getByRole('button',{name:'录制平常语气',exact:true}).click();
    await page.getByRole('button',{name:/停止录制/}).waitFor();
    await page.waitForTimeout(1300);
    await page.getByRole('button',{name:/停止录制/}).click();
    await page.getByLabel('新录音预览').waitFor();
    await page.getByRole('button',{name:'保存并启用',exact:true}).click();
    await page.getByRole('status').filter({hasText:'已保存并启用'}).waitFor();
    await page.getByLabel('已保存的平常语气').waitFor();
    assert.equal(requests.length,0,'record/save/preview must not invoke a model');
    const saved = await page.evaluate(() => window.voiceReferenceTest.getVoiceReference());
    assert.equal(saved.enabled,true);
    assert.equal(await page.getByLabel('识别时使用参照').isChecked(),true);
    assert.equal(await page.evaluate(async () => (await window.voiceReferenceTest.recognize()).transcript),'本次原话');
    assert.equal(requests[0].messages[1].content.filter(p=>p.type==='input_audio').length,2);
    assert.equal(requests[0].messages[1].content[1].input_audio.format,'wav');
    await page.evaluate(() => window.voiceReferenceTest.music());
    assert.equal(requests[1].messages[1].content.filter(p=>p.type==='input_audio').length,1);
    await page.getByLabel('识别时使用参照').uncheck();
    await page.getByRole('status').filter({hasText:'已关闭'}).waitFor();
    await page.evaluate(() => window.voiceReferenceTest.recognize());
    assert.equal(requests[2].messages[1].content.filter(p=>p.type==='input_audio').length,1);
    await page.getByRole('button',{name:'删除参照',exact:true}).click();
    await page.getByRole('button',{name:'取消',exact:true}).click();
    assert.equal((await page.evaluate(() => window.voiceReferenceTest.getVoiceReference())).audioRef,saved.audioRef);
    await page.getByRole('button',{name:'删除参照',exact:true}).click();
    await page.getByRole('dialog').getByRole('button',{name:'删除参照',exact:true}).click();
    await page.getByRole('status').filter({hasText:'已删除'}).waitFor();
    assert.equal(await page.evaluate(() => window.voiceReferenceTest.getVoiceReference()),null);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth>innerWidth),false);
    assert.deepEqual(errors,[]);
    await context.close();
  }
  console.log('Voice reference 320/390px: real browser capture/WAV/save/preview, zero model calls on save, labeled comparison, music isolation, disable and confirmed delete passed.');
} finally { await browser.close(); }
