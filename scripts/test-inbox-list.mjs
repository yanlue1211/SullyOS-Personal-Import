import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const base = process.env.INBOX_QA_URL || 'http://127.0.0.1:5183';
mkdirSync('output/inbox-list', { recursive: true });
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH, args: ['--no-sandbox'] });
try {
  for (const width of [320, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 844 }, isMobile: true, hasTouch: true });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.route('**/*', route => route.request().url().startsWith(base + '/') || route.request().url().startsWith('data:') ? route.continue() : route.abort());
    await page.goto(`${base}/test/fixtures/inbox-list.html`, { timeout: 120000 });
    await page.getByText('[语音]', { exact: true }).waitFor({ timeout: 60000 });
    const rows = page.locator('.sully-inbox-row');
    assert.equal(await rows.count(), 10);
    assert.equal(await page.locator('.sully-inbox-row[data-pinned=true]').count(), 3);
    assert.equal(await page.locator('.sully-inbox-row[data-pinned=true] .sully-inbox-name svg').count(), 0);
    assert.equal(await page.locator('.sully-inbox-row[data-pinned=true] .sr-only').count(), 3);
    const pinnedBackground = await rows.first().evaluate(e => getComputedStyle(e).backgroundColor);
    assert.notEqual(pinnedBackground, await rows.nth(3).evaluate(e => getComputedStyle(e).backgroundColor));
    assert.deepEqual(await rows.nth(0).locator('.sully-inbox-name').allTextContents(), ['小满']);
    assert.equal(await rows.nth(3).getAttribute('data-kind'), 'group');
    assert.equal(await rows.nth(3).locator('.sully-inbox-badge').textContent(), '99+');
    assert(await rows.nth(3).locator('.sully-inbox-preview').textContent().then(t => t.includes('阿禾：')));
    assert.equal(await page.getByText('[图片]', { exact: true }).count(), 1);
    assert.equal(await page.getByText('[视频]', { exact: true }).count(), 1);
    assert.equal(await page.getByText('[草稿]', { exact: true }).count(), 1);
    const layout = await page.evaluate(() => {
      const list = document.querySelector('.sully-inbox-list');
      const style = getComputedStyle(list);
      const avatar = document.querySelector('.sully-inbox-row[data-kind=group] .sully-inbox-avatar');
      const groupStyle = getComputedStyle(avatar);
      return { left: list.getBoundingClientRect().left, width: list.getBoundingClientRect().width,
        listBorder: style.borderTopWidth, listRadius: style.borderTopLeftRadius, avatar: groupStyle.borderRadius,
        groupBorder: groupStyle.borderTopWidth, nameWeight: getComputedStyle(document.querySelector('.sully-inbox-name')).fontWeight,
        rowHeight: document.querySelector('.sully-inbox-row').getBoundingClientRect().height,
        horizontalOverflow: document.documentElement.scrollWidth > innerWidth };
    });
    assert.deepEqual(layout, { left: 0, width, listBorder: '0px', listRadius: '0px', avatar: '50%', groupBorder: '0px', nameWeight: '400', rowHeight: 70, horizontalOverflow: false });
    assert.equal(await page.locator('.sully-inbox-account b').textContent(), '小言');
    assert.equal(await page.locator('.sully-inbox-account span').textContent(), '消息 · 129条未读');
    await page.screenshot({ path: `output/inbox-list/qq-${width}.png` });
    await page.keyboard.press('Tab');
    await rows.first().focus();
    assert.equal(await rows.first().evaluate(e => e.matches(':focus-visible')), true);
    assert.equal(await rows.first().evaluate(e => getComputedStyle(e).outlineStyle), 'none');
    assert.equal(await rows.first().locator('.sully-inbox-name').evaluate(e => getComputedStyle(e).textDecorationLine), 'underline');
    const search = page.getByLabel('搜索会话');
    await search.fill('周末');
    assert.equal(await rows.count(), 1);
    assert.equal(await search.evaluate(s => getComputedStyle(s).outlineStyle), 'none');
    assert.equal(await search.evaluate(s => getComputedStyle(s).boxShadow), 'none');
    assert.equal(await search.evaluate(s => getComputedStyle(s).borderTopWidth), '0px');
    await rows.first().click();
    assert.deepEqual(await page.evaluate(() => window.inboxListQA.visits), [['inbox-demo-group', true]]);
    await search.fill('示例角色1');
    assert.equal(await rows.count(), 1); // The underlying name remains searchable, not a different target.
    await rows.first().click();
    assert.deepEqual(await page.evaluate(() => window.inboxListQA.visits.at(-1)), ['inbox-demo-1', false]);
    await search.fill('');
    const first = rows.first();
    const box = await first.boundingBox();
    await page.mouse.move(box.x + 100, box.y + 20); await page.mouse.down();
    await page.getByText('取消置顶', { exact: true }).waitFor({ timeout: 2000 });
    await page.mouse.up();
    await page.getByText('取消置顶', { exact: true }).click();
    assert.equal(await rows.first().locator('.sully-inbox-name').textContent(), '阿禾');
    assert.equal(await rows.filter({ hasText: '小满' }).getAttribute('data-pinned'), 'false');
    await page.getByRole('button', { name: '更多操作' }).click();
    assert.equal(await page.locator('.sully-inbox-actions button').count(), 3);
    await page.getByText('添加朋友', { exact: true }).click();
    await page.getByRole('button', { name: '更多操作' }).click();
    await page.getByText('创建群聊', { exact: true }).click();
    assert.equal((await page.evaluate(() => window.inboxListQA.tools)).length, 2);
    await page.getByRole('button', { name: '更多操作' }).click();
    await page.getByText('美化设置', { exact: true }).click();
    await page.getByLabel('消息列表 CSS').waitFor();
    await page.getByRole('button', { name: '关闭' }).click();
    await page.getByRole('button', { name: '返回桌面' }).click();
    assert.equal(await page.evaluate(() => window.inboxListQA.closed), 1);
    await page.goto(`${base}/test/fixtures/inbox-list.html?custom=1`, { timeout: 120000 });
    await page.getByText('[语音]', { exact: true }).waitFor({ timeout: 60000 });
    assert.equal(await page.locator('.sully-inbox > .sully-inbox-search').count(), 1);
    assert.equal(await page.locator('.sully-inbox-identity').count(), 0);
    assert.equal(await page.locator('.sully-inbox-avatar').first().evaluate(e => getComputedStyle(e).borderRadius), '10px');
    assert.equal(await page.locator('.sully-inbox').evaluate(e => getComputedStyle(e).backgroundColor), 'rgb(253, 244, 247)');
    assert.deepEqual(errors, []);
    await page.close();
    console.log(`PASS ${width}px: flat list, round avatars, real previews/ordering/mentions/drafts, navigation, long-press, focus, custom CSS.`);
  }
} finally { await browser.close(); }
