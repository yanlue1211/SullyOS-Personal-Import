import { createRequire } from "node:module";
import assert from "node:assert/strict";
const { chromium } = createRequire(import.meta.url)("playwright");
for (const width of [320, 390]) {
  const browser = await chromium.launch({
    headless: true,
    executablePath: process.env.YIYU_CHROMIUM || undefined,
    args:
      process.env.YIYU_SINGLE_PROCESS === "1"
        ? ["--single-process", "--no-zygote"]
        : [],
  });
  try {
    const context = await browser.newContext({
      viewport: { width, height: 844 },
      isMobile: true,
      hasTouch: true,
    });
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto("http://127.0.0.1:5183/test/fixtures/yiyu.html");
    await page.waitForFunction(() => window.yiyuQA?.ready);
    await page.getByLabel("当前角色").selectOption("yiyu-a");
    const frame = page.frameLocator('iframe[title="一隅个人空间"]');
    await frame.getByRole("heading").waitFor();
    await frame.locator("#items button").first().waitFor();
    assert.equal(await frame.locator("#items button").count(), 20);
    assert.ok(
      await page.evaluate(
        () =>
          document.querySelector(".yy-bar").getBoundingClientRect().bottom <=
          innerHeight + 1,
      ),
    );
    const live = page
      .frames()
      .find((f) => f.parentFrame() === page.mainFrame());
    assert.equal(
      await live.evaluate(() => {
        try {
          return parent.document.body ? "leaked" : "empty";
        } catch {
          return "denied";
        }
      }),
      "denied",
    );
    assert.equal(
      await live.evaluate(async () => {
        try {
          await fetch("https://yiyu-canary.invalid");
          return "leaked";
        } catch {
          return "denied";
        }
      }),
      "denied",
    );
    assert.equal(
      await live.evaluate(() => typeof window.workroom),
      "undefined",
    );
    if (process.env.YIYU_SCREENSHOT_DIR)
      await page.screenshot({
        path: process.env.YIYU_SCREENSHOT_DIR + "/yiyu-" + width + ".png",
      });

    await page.getByRole("button", { name: "历史", exact: true }).click();
    await page.getByRole("heading", { name: "历史归档" }).waitFor();
    await page.waitForFunction(
      () => document.querySelectorAll(".yy-item").length === 20,
    );
    assert.equal(await page.locator(".yy-item").count(), 20);
    await page.getByRole("button", { name: "继续加载" }).click();
    await page.waitForFunction(
      () => document.querySelectorAll(".yy-item").length === 25,
    );
    assert.equal(await page.locator(".yy-item").count(), 25);
    await page.locator(".yy-item").first().click();
    await page.getByRole("button", { name: "私人收藏", exact: true }).click();
    await page.getByRole("button", { name: "收藏", exact: true }).click();
    await page.locator(".yy-item").waitFor();
    assert.equal(await page.locator(".yy-item").count(), 1);
    await page.getByRole("button", { name: "留下", exact: true }).click();
    await page.getByLabel("留下的内容").fill("新留下的一张纸条");
    await page.getByRole("button", { name: "放在这里" }).click();
    await page.frameLocator("iframe").getByRole("heading").waitFor();
    await page.getByRole("button", { name: "搜索", exact: true }).click();
    await page.getByLabel("搜索空间", { exact: true }).fill("新留下");
    await page.locator(".yy-item").waitFor();
    assert.equal(await page.locator(".yy-item").count(), 1);
    await page.getByRole("button", { name: "系统管理" }).click();
    await page.getByRole("button", { name: "美化与装修" }).click();
    await page.getByRole("button", { name: "恢复默认美化为草稿" }).click();
    await page.getByRole("heading", { name: "一隅 · 草稿预览" }).waitFor();
    assert.equal(
      await page.frameLocator("iframe").locator("#items button").count(),
      0,
    );
    await page.getByRole("button", { name: "保存为正式美化" }).click();
    await page.frameLocator("iframe").getByRole("heading").waitFor();
    await page
      .frameLocator("iframe")
      .locator("#items button")
      .first()
      .waitFor();
    assert.equal(
      await page.frameLocator("iframe").locator("#items button").count(),
      20,
    );
    await page.getByRole("button", { name: "我的留言" }).click();
    await page.locator(".yy-item").first().waitFor();
    assert.ok((await page.locator(".yy-item").count()) > 0);
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    await page.getByLabel("当前角色").selectOption("yiyu-b");
    await page
      .getByText("这里还没有正式美化。先接入，再让TA设计自己的空间。")
      .waitFor();
    assert.equal(await page.locator("iframe").count(), 0);
    assert.deepEqual(errors, []);
    console.log(
      `PASS ${width}px: frame, archive pagination, private favorites, placement, search, preview, publish, switching, overflow`,
    );
    await context.close();
  } finally {
    await browser.close();
  }
}
