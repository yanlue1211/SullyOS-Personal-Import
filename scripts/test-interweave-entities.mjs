import { createRequire } from "node:module";
import assert from "node:assert/strict";
const { chromium } = createRequire(import.meta.url)("playwright");
(async () => {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({
    viewport: { width: 360, height: 844 },
    isMobile: true,
    hasTouch: true,
  });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("http://127.0.0.1:5183/test/fixtures/interweave.html");
  await page.waitForFunction(() => window.weaveQA?.ready);
  await page.getByRole("button", { name: /测试关系网/ }).click();
  // Genuine pointer drag and semantic layout save.
  const node = page.locator(".iw-node").first(),
    box = await node.boundingBox();
  await page.mouse.move(box.x + 20, box.y + 20);
  await page.mouse.down();
  await page.mouse.move(box.x + 45, box.y + 40, { steps: 5 });
  await page.mouse.up();
  await page.waitForFunction(() =>
    document.querySelector("header small").textContent.includes("已保存"),
  );
  assert(
    (await page.evaluate(() => window.weaveQA.readState())).networks[0].layout
      .person0,
  );
  await node.click();
  await page.getByRole("button", { name: "编辑", exact: true }).click();
  await page
    .getByRole("button", { name: "管理独立实体关系", exact: false })
    .click();
  await page
    .getByLabel("关系一方", { exact: true })
    .selectOption(
      JSON.stringify({ personId: "person0", charId: "weave-ui-0" }),
    );
  await page
    .getByLabel("关系另一方", { exact: true })
    .selectOption(
      JSON.stringify({ personId: "person1", charId: "weave-ui-1" }),
    );
  await page
    .getByRole("checkbox", { name: "覆盖对应共享关系的部分字段" })
    .check();
  await page.getByRole("button", { name: "创建关系", exact: true }).click();
  assert.equal(await page.locator("textarea").count(), 16);
  const relation = page.getByLabel("基础关系", { exact: true });
  assert.equal(await relation.inputValue(), "队友");
  const row = page.locator(".iw-field-row").filter({ has: relation });
  assert.equal(await row.getByText("继承共享资料", { exact: true }).count(), 1);
  await row.getByRole("button", { name: "主动清空", exact: true }).click();
  assert.equal(await relation.inputValue(), "");
  assert.equal(await row.getByText("主动清空", { exact: true }).count(), 1);
  await row.getByRole("button", { name: "恢复继承", exact: true }).click();
  assert.equal(await relation.inputValue(), "队友");
  await relation.fill("实例独立关系");
  await page.getByLabel("返回", { exact: true }).click();
  await page.getByRole("button", { name: "新建", exact: true }).count();
  await page
    .getByLabel("关系一方", { exact: true })
    .selectOption(
      JSON.stringify({ personId: "person0", charId: "weave-ui-0" }),
    );
  await page
    .getByLabel("关系另一方", { exact: true })
    .selectOption(
      JSON.stringify({ personId: "person1", charId: "weave-ui-1" }),
    );
  await page
    .getByRole("checkbox", { name: "覆盖对应共享关系的部分字段" })
    .check();
  await page.getByRole("button", { name: "创建关系", exact: true }).click();
  assert((await page.getByRole("alert").innerText()).includes("已存在"));
  assert.deepEqual(errors, []);
  await page.screenshot({ path: "/tmp/interweave-entity-360.png" });
  await browser.close();
  console.log(
    "PASS entity inheritance/clear/restore, duplicate guard, actual pointer drag/layout save",
  );
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
