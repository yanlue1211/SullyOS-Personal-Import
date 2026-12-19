import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
const { chromium } = await import(pathToFileURL(process.env.SONG_PLAYWRIGHT_MODULE).href);
const browser = await chromium.launch({executablePath: process.env.SONG_CHROMIUM_EXECUTABLE || undefined, args: ['--no-sandbox']});
try {
  for (const width of [320, 390]) {
    const page = await browser.newPage({viewport: {width, height: 844}, isMobile: true, hasTouch: true});
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto('http://127.0.0.1:5183/test/fixtures/song-archive.html');
    const lookup = page.getByRole('checkbox', {name: /允许角色主动搜索并识别歌曲/});
    const note=page.getByRole('button',{name:'音迹设置'});
    await note.waitFor();
    assert.equal(await lookup.isVisible(),false);
    await note.click();
    await lookup.waitFor();
    assert.equal(await lookup.isChecked(), false);
    await lookup.check();
    await page.waitForFunction(async () => await window.archiveTest.DB.getAsset('personal-song-archive-lookup-v1') === 'true');
    // Reopen and verify actual persisted UI state, not just an optimistic tick.
    await page.reload();
    await note.click();
    await page.waitForFunction(() => {
      const input = Array.from(document.querySelectorAll('input[type=checkbox]')).find(el=>el.closest('label')?.textContent.includes('允许角色主动搜索并识别歌曲'));
      return input?.checked && !input.disabled;
    });
    assert.equal(await lookup.isChecked(), true);
    await lookup.uncheck();
    await page.waitForFunction(async () => await window.archiveTest.DB.getAsset('personal-song-archive-lookup-v1') === 'false');
    await page.waitForFunction(() => {
      const input = Array.from(document.querySelectorAll('input[type=checkbox]')).find(el=>el.closest('label')?.textContent.includes('允许角色主动搜索并识别歌曲'));
      return input && !input.checked && !input.disabled;
    });
    assert.equal(await lookup.isChecked(), false);
    await page.getByRole('button',{name:'关闭设置'}).click();
    assert.equal(await lookup.isVisible(),false);
    await page.getByRole('button', {name: '批量选择', exact: true}).click();
    await page.getByPlaceholder('搜索歌曲名称或歌手').fill('首');
    await page.getByRole('button', {name: '全选当前结果'}).click();
    await page.getByRole('button', {name: '删除已选（2）'}).click();
    await page.getByRole('button', {name: '取消', exact: true}).click();
    assert.equal((await page.evaluate(() => window.archiveTest.listSongSoundRecords())).length, 3);
    await page.getByRole('button', {name: '删除已选（2）'}).click();
    await page.getByRole('button', {name: '删除档案', exact: true}).click();
    await page.getByRole('status').filter({hasText: '已删除 2 首'}).waitFor();
    assert.deepEqual((await page.evaluate(() => window.archiveTest.listSongSoundRecords())).map(r => r.songName), ['保留歌曲']);
    assert.equal(await page.evaluate(() => window.archiveTest.DB.getAsset('test-protected-song')), '歌曲文件保留');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    assert.deepEqual(errors, []);
    await page.close();
  }
  console.log('Song archive 320/390px: filtering, selection, cancellation, confirmed deletion and protected media passed.');
} finally { await browser.close(); }
