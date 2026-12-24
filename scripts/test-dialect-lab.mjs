import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
const {chromium}=await import(pathToFileURL(process.env.VOICE_PLAYWRIGHT_MODULE).href);
const browser=await chromium.launch({executablePath:process.env.VOICE_CHROMIUM_EXECUTABLE||undefined,args:['--no-sandbox']});
try {
  for(const width of [320,390]){
    const context=await browser.newContext({viewport:{width,height:844},isMobile:true,hasTouch:true});
    const page=await context.newPage(), requests=[], errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    const audio=JSON.stringify({event:'ready'})+'\n'+JSON.stringify({event:'audio',audio:'AAEC'})+'\n'+JSON.stringify({event:'final',is_final:true,reason:'TTS_STREAM_FINAL_REASON_CLOSED'});
    await page.route('https://*.cn-beijing.maas.aliyuncs.com/**',async route=>{
      const b=route.request().postDataJSON();requests.push(b);
      if(b.input.action==='create_voice')return route.fulfill({json:{output:{voice_id:'voice-'+b.input.target_model}}});
      if(b.input.action==='query_voice')return route.fulfill({json:{output:{status:'OK',target_model:b.input.voice_id.replace(/^voice-/,'')}}});
      return route.fulfill({json:{output:{audio:{data:'AAEC'},finish_reason:'stop'}}});
    });
    await page.route('https://own.example/**',async route=>{
      const target=new URL(route.request().url()).searchParams.get('target');
      const body=route.request().postDataJSON();requests.push({target,body});
      if(target.endsWith('voice_clone')||target.endsWith('get_voice'))return route.fulfill({json:{status:2,speaker_id:'S_test',speaker_status:[{model_type:5}]}});
      return route.fulfill({body:audio,contentType:'text/plain'});
    });
    await page.goto('http://127.0.0.1:5198/dialect-lab.html');
    await page.getByLabel('业务空间 ID 或 Base URL').fill('test');
    await page.getByLabel('百炼 API Key').fill('fake');
    await page.getByRole('button',{name:'保存百炼配置'}).click();
    await page.getByLabel('样本录音').setInputFiles({name:'test.wav',mimeType:'audio/wav',buffer:Buffer.from('mock no real audio')});
    assert(await page.getByRole('button',{name:'开始复刻'}).isDisabled());
    for(const [model,target] of [['flash','qwen-audio-3.1-tts-flash'],['plus','qwen-audio-3.1-tts-plus'],['cosyPlus','cosyvoice-v3.5-plus'],['cosyFlash','cosyvoice-v3.5-flash']]){
      await page.getByLabel('模型',{exact:true}).selectOption(model);
      await page.getByLabel(/我有此录音及声音/).check();
      await page.getByRole('button',{name:'开始复刻'}).click();
      await page.getByRole('status').filter({hasText:'已获取音色 ID'}).waitFor();
      assert.equal(await page.getByLabel('音色 ID',{exact:true}).inputValue(),'voice-'+target);
      await page.getByRole('button',{name:'查询音色状态'}).click();
      await page.getByRole('status').filter({hasText:'已就绪'}).waitFor();
      if(model==='flash'){
          await page.getByRole('button',{name:'合成三句（可能计费）'}).click();
          await page.getByRole('status').filter({hasText:'三句试听已完成'}).waitFor();
          assert.equal(await page.locator('audio').count(),3);
      }
    }
    await page.getByLabel('模型',{exact:true}).selectOption('seed');
    assert.equal(await page.getByLabel('音色 ID',{exact:true}).inputValue(),'');
    await page.getByLabel('火山 API Key').fill('fake-seed');
    await page.getByLabel('自己的 HTTPS 代理').fill('https://own.example/');
    await page.getByLabel('代理密钥').fill('fake-proxy');
    await page.getByRole('button',{name:'保存豆包配置'}).click();
    await page.getByLabel('已购音色槽位 ID').fill('S_test');
    await page.getByLabel(/我有此录音及声音/).check();
    assert(await page.getByRole('button',{name:'开始复刻'}).isDisabled());
    await page.getByLabel(/确认在此槽位训练/).check();
    await page.getByRole('button',{name:'开始复刻'}).click();
    await page.getByRole('status').filter({hasText:'已获取音色 ID'}).waitFor();
    assert.equal(await page.getByLabel('音色 ID',{exact:true}).inputValue(),'S_test');
    await page.getByLabel('方言',{exact:true}).selectOption('山东话');
    await page.getByRole('button',{name:'合成三句（可能计费）'}).click();
    await page.getByRole('status').filter({hasText:'三句试听已完成'}).waitFor();
    assert.equal(await page.locator('audio').count(),3);
    assert.equal(requests.filter(x=>x.target?.includes('streaming')).length,3);
    assert(requests.filter(x=>x.target?.includes('streaming')).every(x=>x.body.language_code==='zh-CN-x-shandong'));
    assert.equal(await page.getByLabel('方言',{exact:true}).locator('option[value="重庆话"]').evaluate(option=>option.disabled),true);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
    assert.deepEqual(errors,[]);
    await context.close();
  }
  console.log('Dialect lab: 320/390px all 5 model training ID, confirmation, model statuses and 3-line provider-mocked playback pass.');
}finally{await browser.close()}
