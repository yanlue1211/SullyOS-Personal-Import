import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
import assert from 'node:assert/strict';
const browser = await chromium.launch({headless:true, ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ? {executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE} : {})});
try {
 for (const width of [320,390]) {
  const page = await browser.newPage({viewport:{width,height:844}}), errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*', route => new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort());
  await page.goto('http://127.0.0.1:5183/test/fixtures/floating-settings.html');
  await page.getByRole('button',{name:'加载演示配置',exact:true}).click();
  const ball = () => page.getByRole('button',{name:'快捷导航悬浮球',exact:true});
  await ball().click(); await page.getByRole('button',{name:'API 配置',exact:true}).click();
  const panel=page.locator('.floating-settings-panel'); await panel.getByText('保存配置',{exact:true}).waitFor();
  assert.equal(await page.getByRole('textbox',{name:'原页面草稿'}).inputValue(),'草稿保留');
  assert.equal(await panel.getByText('备份与恢复 (ZIP)',{exact:true}).count(),0);
  assert.equal(await panel.getByRole('heading',{name:'系统设置',exact:true}).count(),0);
  const key=panel.locator('[data-api-secret]').first();await key.click();
  const secret=page.locator('dialog.api-secret-dialog');await secret.locator('input').fill('discarded-test-key');
  await secret.getByRole('button',{name:'取消',exact:true}).click();
  await key.click();assert.equal(await secret.locator('input').inputValue(),'demo-only');
  await secret.getByRole('button',{name:'取消',exact:true}).click();
  const bounds=await panel.boundingBox();assert(bounds.x>=0 && bounds.x+bounds.width<=width);
  await panel.getByRole('button',{name:'关闭',exact:true}).click();await ball().waitFor();
  await ball().click();await page.getByRole('button',{name:/打开设置.*切换聊天 API 预设/}).click();
  const picker=page.locator('dialog.api-preset-dialog'); await picker.getByRole('button',{name:'悬浮测试预设',exact:true}).click();
  await page.getByText('当前模型：alternate-model',{exact:true}).waitFor();
  assert.equal(await page.getByRole('textbox',{name:'原页面草稿'}).inputValue(),'草稿保留');
  assert.equal(await picker.count(),0);await ball().waitFor();
  await ball().click();await page.getByRole('button',{name:/打开设置.*语音与写歌/}).click();
  const stt=panel.locator('[data-stt-settings]').filter({has:page.getByText('语音转文字 · 通话麦克风',{exact:true})});await stt.getByText('语音转文字 · 通话麦克风',{exact:true}).waitFor();
  assert.equal(await stt.count(),1,'inspect the specific STT card, excluding separate TTS and voice prompt cards');
  assert.equal(await stt.getByRole('button').count(),3,'web exposes exactly the three API STT routes');
  for(const label of ['MiniMax ASR','鱼声 Fish ASR','ElevenLabs Scribe'])assert.equal(await stt.getByRole('button',{name:new RegExp(label)}).count(),1);
  assert.equal(await stt.getByText(/浏览器.*自带|App 系统语音识别/).count(),0,'web does not offer browser or native App STT');
  await panel.getByRole('button',{name:'关闭',exact:true}).click();
  assert.deepEqual(errors,[]);await page.close();
 }
 console.log('floating settings: 320/390, original draft, nested secret cancel, preset switch and close passed');
} finally {await browser.close();}
