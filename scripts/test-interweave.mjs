import { createRequire } from "node:module";
import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
async function waitForPersisted(page, predicate, arg) {
  const deadline = Date.now() + 10000;
  do {
    if ((await page.evaluate(predicate, arg)) === true) return;
    await delay(30);
  } while (Date.now() < deadline);
  assert.fail("IndexedDB value did not persist: " + predicate.toString());
}
const { chromium } = createRequire(import.meta.url)("playwright");
const browser = await chromium.launch({ headless: true });
try {
  for (const width of [320, 360, 390, 320, 390, 320, 390]) {
    const context = await browser.newContext({
        viewport: { width, height: 844 },
        isMobile: true,
        hasTouch: true,
      }),
      page = await context.newPage(),
      errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    const back = () => page.getByLabel("返回", { exact: true }).click();
    const graph = () =>
      page.getByRole("button", { name: "图谱", exact: true }).click();
    const edit = () =>
      page.getByRole("button", { name: "编辑", exact: true }).click();
    await page.goto("http://127.0.0.1:5183/test/fixtures/interweave.html");
    await page.waitForFunction(() => window.weaveQA?.ready);
    await page.getByRole("button", { name: /测试关系网/ }).click();
    assert.equal(await page.locator(".iw-node").count(), 7);
    assert.equal(await page.locator(".iw-edge").count(), 21);
    assert.equal(
      await page.getByRole("button", { name: "双向视角", exact: true }).count(),
      0,
    );
    assert.equal(await page.locator("textarea").count(), 0);
    const initialRevision = await page.evaluate(
      async () => (await window.weaveQA.readState()).revision,
    );
    await edit();
    await page.getByLabel("团体共同背景").waitFor();
    assert.equal(await page.locator("textarea").count(), 5);
    await graph();
    await page.locator(".iw-node").first().tap();
    assert.equal(await page.locator(".iw-overview .iw-summary-row").count(), 6);
    assert.equal(await page.locator(".iw-mascot").count(), 0);
    const summaryRow = page.locator(".iw-overview .iw-summary-row").first();
    const avatarBox = await summaryRow.locator(".iw-avatar").boundingBox();
    const textBox = await summaryRow.locator(".iw-summary-copy").boundingBox();
    assert.equal(avatarBox.width, 30);
    assert.equal(avatarBox.height, 30);
    assert(textBox.width > avatarBox.width * 4);
    assert.equal(await summaryRow.locator("small").evaluate(e => getComputedStyle(e).display), "block");
    assert.equal(await page.locator("textarea").count(), 0);
    await edit();
    await page.getByLabel("姓名", { exact: true }).waitFor();
    assert.equal(await page.locator("textarea").count(), 7);
    assert.equal(await page.locator(".iw-row").count(), 6);
    assert.equal(await page.locator(".iw-char-binding").getAttribute("open"), null);
    assert.equal(await page.locator(".iw-char-binding input:visible").count(), 0);
    await page.locator(".iw-char-binding > summary").click();
    assert.equal(await page.locator("input[type=checkbox]:checked").count(), 2);
    await page.getByLabel("默认头像来源").selectOption("weave-ui-7");
    await page.locator(".iw-row").first().click();
    assert.equal(await page.locator("textarea").count(), 16);
    assert.equal(await page.getByLabel("姓名", { exact: true }).count(), 0);
    assert.equal(
      await page.locator(".iw-relation-title").innerText(),
      "人物0 ↔ 人物1",
    );
    assert.equal(await page.locator("main").evaluate((e) => e.scrollTop), 0);
    assert.equal(
      await page
        .locator(".iw-field-row")
        .filter({ has: page.getByLabel("公开互动", { exact: true }) })
        .locator(".iw-permission summary")
        .innerText(),
      "全员可知",
    );
    assert.equal(
      await page
        .locator(".iw-field-row")
        .filter({
          has: page.getByLabel("人物0 对 人物1 的态度", { exact: true }),
        })
        .locator(".iw-permission summary")
        .innerText(),
      "双方可知",
    );
    const textarea = page.getByLabel("人物0 对 人物1 的态度", { exact: true });
    await textarea.fill("手机连续编辑\n段落完整");
    const beforeWidth = await textarea.evaluate((e) => e.clientWidth);
    await page.setViewportSize({ width, height: 570 });
    assert.equal(await textarea.evaluate((e) => e.clientWidth), beforeWidth);
    await page.setViewportSize({ width, height: 844 });
    assert.equal(await textarea.evaluate((e) => e.clientWidth), beforeWidth);
    await textarea.blur();
    await waitForPersisted(page, async () =>
      (await window.weaveQA.readState()).networks[0].pairs.some(
        (p) =>
          p.a === "person0" &&
          p.b === "person1" &&
          p.fields.aToB === "手机连续编辑\n段落完整",
      ),
    );
    const others = page
      .locator(".iw-field-row")
      .filter({ has: page.getByLabel("其他成员知情情况", { exact: true }) });
    await others.locator(".iw-permission summary").click();
    await others
      .getByLabel("知情权限", { exact: true })
      .selectOption("network");
    await page
      .getByLabel("其他成员知情情况", { exact: true })
      .fill("允许其他成员知道的内容");
    await waitForPersisted(
      page,
      async () =>
        (await window.weaveQA.readState()).networks[0].pairs[0].fieldAccess
          .othersKnowledge?.scope === "network",
    );
    assert.equal(
      await others.locator(".iw-permission summary").innerText(),
      "全员可知",
    );
    await page.getByRole("button", { name: "CP 文化", exact: true }).click();
    assert.equal(await page.locator("textarea").count(), 9);
    const cp = page.getByLabel("CP 名称与别名", { exact: true }),
      beforeCP = await page.evaluate(
        async () => (await window.weaveQA.readState()).revision,
      );
    await page.getByRole("button", { name: "粉圈关系", exact: true }).click();
    const fanBrief = page.getByLabel("粉圈关系（简略介绍）", { exact: true });
    const fanDetail = page.getByLabel("粉圈具体描述", { exact: true });
    await fanBrief.waitFor();
    assert.equal(await page.locator("textarea:visible").count(), 2);
    assert.equal(await page.locator(".iw-legacy-fans").count(), 0);
    assert.equal(await page.getByText("旧分类资料", { exact: false }).count(), 0);
    assert.deepEqual(await page.locator(".iw-fan-public").allTextContents(), ["全员可知", "全员可知"]);
    assert.equal(await page.locator(".iw-fields .iw-permission").count(), 0);
    await fanBrief.fill("关系差");
    await fanDetail.fill("测试粉圈曾合作，后来发生争议。");
    await fanDetail.blur();
    await waitForPersisted(page, async () => {
      const p = (await window.weaveQA.readState()).networks[0].pairs[0];
      return p.fields.fanRelation === "关系差" &&
        p.fields.fanInteraction === "测试粉圈曾合作，后来发生争议。" &&
        p.fieldAccess.fanRelation?.scope === "network" &&
        p.fieldAccess.fanInteraction?.scope === "network";
    });
    await page.getByRole("button", { name: "CP 文化", exact: true }).click();
    await cp.fill("自动保存CP");
    // A pause longer than the former save timer must not persist the draft.
    await delay(800);
    assert.notEqual(await page.evaluate(async () =>
      (await window.weaveQA.readState()).networks[0].pairs[0].fields.cpNames), "自动保存CP");
    assert.equal(await cp.inputValue(), "自动保存CP");
    await page.screenshot({ path: `/tmp/interweave-edit-${width}.png` });
    // Same handler used by Android and browser back. No pointer-induced blur.
    assert.equal(await page.evaluate(async () =>
      (await import("/utils/localBackHandlers.ts")).handleLocalBack()), true);
    await waitForPersisted(
      page,
      async (prior) => {
        const s = await window.weaveQA.readState();
        return (
          s.revision > prior &&
          s.networks[0].pairs[0].fields.cpNames === "自动保存CP"
        );
      },
      beforeCP,
    );
    await page.getByLabel("姓名", { exact: true }).waitFor();
    assert.equal(await page.locator(".iw-row").count(), 6);
    await back();
    assert.equal(await page.locator(".iw-node.iw-selected").count(), 1);
    await page.locator(".iw-edge").first().focus();
    assert.equal(
      await page
        .locator(".iw-edge")
        .first()
        .evaluate((e) => getComputedStyle(e).outlineStyle),
      "none",
    );
    await page.keyboard.press("Enter");
    assert.equal(await page.locator(".iw-edge-selected").count(), 1);
    assert.equal(await page.locator(".iw-node.iw-selected").count(), 2);
    await edit();
    assert.equal(await page.locator("textarea").count(), 16);
    assert.equal(
      await page.locator(".iw-relation-title").innerText(),
      "人物0 ↔ 人物1",
    );
    await graph();
    await page.getByRole("button", { name: "CP 图谱", exact: true }).click();
    assert.equal(await page.locator(".iw-node.iw-selected").count(), 0);
    await page.locator(".iw-edge").first().focus();
    await page.keyboard.press("Enter");
    await edit();
    assert.equal(await page.locator("textarea").count(), 9);
    await graph();
    await page.getByRole("button", { name: "粉圈图谱", exact: true }).click();
    assert.equal(await page.locator(".iw-edge").count(), 1);
    assert.equal(await page.locator(".iw-node").count(), 7);
    assert.equal(await page.locator(".iw-node.iw-selected").count(), 0);
    assert.equal(await page.locator(".iw-edge text").textContent(), "关系差");
    assert.equal(
      await page.getByText("尚未填写粉圈关系", { exact: true }).count(),
      0,
    );
    await page.getByRole("button", { name: "人物关系", exact: true }).click();
    const zoom = await page
      .locator(".iw-canvas svg>g")
      .getAttribute("transform");
    await page.getByLabel("放大", { exact: true }).click();
    assert.notEqual(
      await page.locator(".iw-canvas svg>g").getAttribute("transform"),
      zoom,
    );
    await page.screenshot({ path: `/tmp/interweave-graph-${width}.png` });
    await page.getByLabel("关系网菜单").click();
    await page.getByRole("button", { name: "读取预览", exact: true }).click();
    await page.getByLabel("预览角色").selectOption("weave-ui-2");
    assert(
      (await page.locator("pre").innerText()).includes(
        "允许其他成员知道的内容",
      ),
    );
    assert(!(await page.locator("pre").innerText()).includes("手机连续编辑"));
    assert((await page.locator("pre").innerText()).includes("粉圈关系：关系差"));
    assert((await page.locator("pre").innerText()).includes("粉圈具体描述：测试粉圈曾合作，后来发生争议。"));
    await back();
    const legacyTheme = await page.evaluate(async () => (await window.weaveQA.readState()).networks[0].theme);
    await page.getByLabel("关系网菜单").click();
    await page.getByRole("button", { name: "关系网管理", exact: true }).click();
    assert(await page.locator(".iw-app.iw-popcorn").count() === 1);
    assert(await page.getByRole("heading", { name: "显示主题", exact: true }).count() === 0);
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    assert.equal(await page.evaluate(async () => (await window.weaveQA.readState()).networks[0].theme), legacyTheme);
    await page.screenshot({ path: `/tmp/interweave-popcorn-${width}.png` });
    await back();
    const committed = await page.evaluate(() => window.weaveQA.readState());
    await page.reload();
    await page.waitForFunction(() => window.weaveQA?.ready);
    const restored = await page.evaluate(() => window.weaveQA.readState());
    assert.equal(
      restored.networks[0].pairs[0].fields.aToB,
      "手机连续编辑\n段落完整",
    );
    assert.equal(restored.networks[0].pairs[0].fields.cpNames, "自动保存CP");
    assert.equal(restored.people[0].charIds[0], "weave-ui-7");
    assert(restored.revision >= committed.revision);
    assert(restored.revision > initialRevision);
    assert.deepEqual(errors, []);
    console.log(
      `PASS ${width}px: exact selection, single/pair/back, all fields, actual permissions/preview, autosave+reload, keyboard width, avatars, zoom, fixed group theme, legacy data unchanged`,
    );
    await context.close();
  }
} finally {
  await browser.close();
}
