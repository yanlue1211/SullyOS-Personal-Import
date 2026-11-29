import {pathToFileURL} from 'node:url';
import {mkdir} from 'node:fs/promises';
const {chromium}=await import(pathToFileURL(process.env.WORKROOM_PLAYWRIGHT_MODULE||process.env.PLAYWRIGHT_MODULE));
const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{})});
await mkdir('test-results/music-library',{recursive:true});
try {
 for(const width of [320,390]){
  const page=await browser.newPage({viewport:{width,height:844},isMobile:true,hasTouch:true});
  page.setDefaultTimeout(10000);
  const errors=[];page.on('pageerror',e=>errors.push(String(e)));
  await page.goto((process.env.MUSIC_SKIN_ORIGIN||'http://127.0.0.1:5193')+'/test/fixtures/music-management.html?beauty');
  const dialog=page.getByRole('dialog',{name:'音乐管理',exact:true});
  await page.getByText('我的曲库',{exact:true}).waitFor();
  if(await page.getByLabel('歌曲音频链接').isVisible())throw Error('Import form obscures library');
  await page.screenshot({path:`test-results/music-library/home-${width}.png`});
  await page.getByLabel('打开歌曲导入').click();
  await page.getByLabel('批量歌曲链接').fill('https://cdn.test/a.mp3\nhttps://cdn.test/b.mp3');
  await page.getByRole('button',{name:'识别链接',exact:true}).click();
  await page.getByLabel('第1首歌名').fill('我命名的第一首');
  await page.getByLabel('第1首歌手').fill('歌手甲');
  await page.getByLabel('第2首歌名').fill('我命名的第二首');
  await page.getByLabel('第2首歌手').fill('歌手乙');
  const confirm=page.getByRole('button',{name:'确认导入',exact:true});
  if(!await confirm.evaluate(el=>{const r=el.getBoundingClientRect();return el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));}))throw Error('Player blocks import confirmation');
  await page.screenshot({path:`test-results/music-library/bulk-${width}.png`});
  await page.getByRole('button',{name:'确认导入',exact:true}).click();
  await dialog.getByRole('button',{name:'返回',exact:true}).click();
  await page.locator('.music-library-tracks button').filter({hasText:'我命名的第二首'}).waitFor();
  if(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1))throw Error('Library overflow');
  await page.getByRole('button',{name:'歌词管理',exact:true}).click();
  await page.getByLabel('导入歌词 我命名的第二首').locator('..').waitFor();
  await page.screenshot({path:`test-results/music-library/lyrics-${width}.png`});
  await dialog.getByRole('button',{name:'返回',exact:true}).click();
  await page.getByRole('button',{name:'歌单管理',exact:true}).click();
  await page.getByLabel('歌单名称').fill('我的新歌单');
  await page.getByRole('button',{name:'新建',exact:true}).click();
  await page.getByLabel('选择歌单').locator('option',{hasText:'我的新歌单'}).waitFor({state:'attached'});
  if(errors.length)throw Error(errors.join('\n'));
  await page.close();
 }
 console.log('PASS: 320/390px library, editable bulk links, lyrics and playlist navigation');
}finally{await browser.close();}
