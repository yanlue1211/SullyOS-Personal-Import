import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { createServer } from 'vite';
const { chromium } = await import(pathToFileURL(process.env.MEMORY_PLAYWRIGHT_MODULE).href);
const server = await createServer({ server: { host: '127.0.0.1', port: 5183, strictPort: true } });
await server.listen();
let browser;
try {
  for (const width of [320, 390]) {
    browser = await chromium.launch({ args: ['--no-sandbox', ...(process.env.MEMORY_SINGLE_PROCESS ? ['--single-process', '--no-zygote', '--disable-gpu'] : [])] });
    const context = await browser.newContext({ viewport: { width, height: 844 }, isMobile: true, hasTouch: true, acceptDownloads: true });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    let requests = 0;
    await context.route('**/overwrite-embed/v1/embeddings', async route => {
      requests++;
      const input = route.request().postDataJSON().input;
      assert.deepEqual(input, ['曾经的临时安排，现已取消']);
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: [{ embedding: [0, 1], index: 0 }] }) });
    });
    await page.goto('http://127.0.0.1:5183/test/fixtures/memory-overwrite.html');
    await page.getByText('覆盖测试角色', { exact: true }).click();
    await page.getByTitle('记忆宫殿设置').click();
    const patch = await page.evaluate(() => window.overwriteQA.patch);
    const file = { name: 'calibration.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(patch)) };
    page.once('dialog', dialog => dialog.dismiss());
    await page.getByLabel('选择原ID校准文件').setInputFiles(file);
    await page.getByRole('button', { name: '覆盖导入（原ID校准文件）', exact: true }).waitFor();
    assert.equal(requests, 0);
    assert.equal(await page.evaluate(async () => (await window.overwriteQA.MemoryNodeDB.getById('overwrite-node')).content), '以前的临时安排');

    // Actual shared Web Locks across two pages, not a mocked lock manager.
    const other = await context.newPage();
    await other.goto('http://127.0.0.1:5183/test/fixtures/memory-overwrite.html');
    await other.waitForFunction(() => !!window.overwriteQA);
    await other.evaluate(() => { void window.overwriteQA.hold(); });
    await other.waitForFunction(() => window.overwriteQA.held);
    assert.match(await page.evaluate(() => window.overwriteQA.tryExclusive()), /正在处理/);
    await other.evaluate(() => window.overwriteQA.release());
    await other.waitForFunction(() => !window.overwriteQA.held);
    assert.equal(await page.evaluate(() => window.overwriteQA.tryExclusive()), 'ok');

    page.on('dialog', dialog => dialog.accept());
    const downloaded = page.waitForEvent('download');
    await page.getByLabel('选择原ID校准文件').setInputFiles(file);
    const download = await downloaded;
    assert.match(download.suggestedFilename(), /覆盖前恢复文件/);
    await page.getByText(/原ID覆盖成功：1 条记忆、1 条新向量/).waitFor();
    assert.equal(requests, 1);
    const saved = await page.evaluate(async () => {
      const q = window.overwriteQA;
      return { node: await q.MemoryNodeDB.getById('overwrite-node'),
        vector: Array.from((await q.MemoryVectorDB.getByMemoryId('overwrite-node')).vector),
        otherVector: Array.from((await q.MemoryVectorDB.getByMemoryId('unchanged-node')).vector),
        waterline: localStorage.getItem('mp_lastMsgId_memory-overwrite-browser'),
        mirror: await q.DB.getAssetRaw('mp_hwm_v1_memory-overwrite-browser'),
        character: await q.DB.getCharacter('memory-overwrite-browser') };
    });
    assert.equal(saved.node.content, '曾经的临时安排，现已取消');
    assert.equal(saved.node.accessCount, 3);
    assert.deepEqual(saved.vector, [0, 1]);
    assert.deepEqual(saved.otherVector, [1, 0]);
    assert.equal(saved.waterline, '123');
    assert.equal(saved.mirror.msgId, 123);
    assert.equal(saved.character.hideBeforeMessageId, 123);
    assert.equal(saved.character.memories[0].summary, '档案自己保存的原话。现已取消');
    assert.equal(saved.character.memories[0].palaceMemoryId, 'overwrite-node');
    await page.getByLabel('选择原ID校准文件').setInputFiles(file);
    await page.getByText(/原ID覆盖成功：0 条记忆、0 条新向量/).waitFor();
    assert.equal(requests, 1);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    assert.deepEqual(errors, []);
    await context.close();
    await browser.close();
    console.log(`Memory overwrite ${width}px passed.`);
  }
  console.log('Memory overwrite 320/390px: real UI file selection, cancellation, downloaded recovery, successful atomic import, unchanged IDs/waterlines/vectors, idempotency and actual cross-tab Web Locks passed. Embedding transport was simulated.');
} finally { await browser?.close(); await server.close(); }
