const { test } = require("node:test");
const assert = require("node:assert/strict");
const { openBuilder } = require("./browser-setup");

test("藍色等級 2 的交戰卡能再依特徵篩選，包括多特徵的卡", async t => {
  const page = await openBuilder(t);
  await page.locator("#fKind").selectOption({ label: "交戰" });
  await page.locator("#fColor").selectOption({ label: "藍" });
  await page.locator("#fCost").selectOption("2");
  const cards = page.locator("#cardGrid .cardtile");
  assert.equal(await cards.count(), 5);
  const trait = page.locator("#fTrait");
  assert.equal(await trait.isVisible(), true, "選擇交戰後應顯示特徵");
  await trait.selectOption("摩斯拉");
  assert.equal(await cards.count(), 1);
  assert.match(await cards.innerText(), /SD02-007/);
  for (const value of ["碧奧蘭蒂", "衍生物"]) {
    await trait.selectOption(value);
    assert.equal(await cards.count(), 1);
    assert.match(await cards.innerText(), /BP02-T02/);
  }
});

test("特徵選項隨種類更新，保留共通特徵，清除無效選擇", async t => {
  const page = await openBuilder(t);
  const kind = page.locator("#fKind"), trait = page.locator("#fTrait");
  const choices = trait.locator('option:not([value=""])');
  assert.equal(await choices.count(), 69);
  await trait.selectOption("摩斯拉");
  await kind.selectOption({ label: "怪獸" });
  assert.equal(await choices.count(), 22);
  assert.equal(await trait.inputValue(), "摩斯拉");
  await kind.selectOption({ label: "交戰" });
  assert.equal(await choices.count(), 66);
  assert.equal(await trait.inputValue(), "摩斯拉");
  await kind.selectOption({ label: "戰略" });
  assert.equal(await trait.isVisible(), true);
  assert.deepEqual(await choices.allTextContents(), ["-0.0", "哥吉拉·極限之乘", "祭典哥吉拉"]);
  assert.equal(await trait.inputValue(), "");
  await trait.selectOption("祭典哥吉拉");
  assert.equal(await page.locator("#cardGrid .cardtile").count(), 2);
  await kind.selectOption({ label: "怒氣" });
  assert.equal(await trait.isVisible(), false);
  assert.equal(await trait.inputValue(), "");
  await page.getByRole("button", { name: "清除搜尋" }).click();
  assert.equal(await trait.isEnabled(), true);
  assert.equal(await choices.count(), 69);
});

test("主牌組逐張增減，遵守 50 張和跨牌組同卡號上限，減至零後移除", async t => {
  const page = await openBuilder(t);
  const main = page.locator("#mainDeckList");
  const totals = page.locator("#mainDeckTitle");
  // SD01 starts with two SD01-002 in the main deck and one in the monster deck.
  const godzilla = main.locator('[data-id="SD01-002"]');
  const plus = godzilla.getByText("+", { exact: true });
  const minus = godzilla.getByText("−", { exact: true });
  assert.equal(await plus.isVisible(), true, "主牌組內的怪獸卡應顯示加號");
  assert.equal(await plus.isDisabled(), true);
  const battle = main.locator('[data-id="SD01-008"]');
  await battle.getByText("−", { exact: true }).click();
  await battle.getByText("−", { exact: true }).click();
  assert.equal(await totals.innerText(), "主牌組 48 / 50");
  await plus.click();
  assert.equal(await godzilla.getByText("3", { exact: true }).isVisible(), true);
  assert.equal(await totals.innerText(), "主牌組 49 / 50");
  assert.equal(await plus.isDisabled(), true);
  assert.equal(await page.locator("#monsterDeckTitle").innerText(), "怪獸牌組 4 / 4");
  for (let n = 0; n < 3; n++) await minus.click();
  assert.equal(await godzilla.count(), 0);
  assert.equal(await page.locator("#cardModalBg").isVisible(), false);
  await page.reload();
  await page.waitForSelector(".deckrow");
  assert.equal(await totals.innerText(), "主牌組 46 / 50");
  assert.equal(await godzilla.count(), 0);
});

test("窄螢幕可用減號清空怪獸等級，主牌組同一卡片維持原數量", async t => {
  const page = await openBuilder(t, { hasTouch: true, viewport: { width: 320, height: 720 } });
  const monsters = page.locator("#monsterDeckList");
  const slot = monsters.locator('[data-id="SD01-002"]');
  const minus = slot.getByText("−", { exact: true });
  assert.equal(await minus.isVisible(), true, "怪獸牌組已選卡片應顯示減號");
  assert.equal(await slot.getByText("+", { exact: true }).count(), 0);
  assert.equal(await slot.getByText("1", { exact: true }).isVisible(), true);
  await minus.tap();
  assert.equal(await slot.count(), 0);
  assert.match(await monsters.innerText(), /等級 II：（未選擇）/);
  assert.equal(await page.locator("#monsterDeckTitle").innerText(), "怪獸牌組 3 / 4");
  const main = page.locator('#mainDeckList [data-id="SD01-002"]');
  assert.equal(await main.getByText("2", { exact: true }).isVisible(), true);
  assert.equal(await page.locator("#cardModalBg").isVisible(), false);
});

test("卡圖和卡名可預覽及開啟詳情，移到加減按鈕時收起預覽", async t => {
  const page = await openBuilder(t);
  const row = page.locator('#mainDeckList [data-id="SD01-008"]');
  const preview = page.locator("#hoverPreview"), details = page.locator("#cardModalBg");
  await row.getByText("新生丸", { exact: true }).hover();
  assert.equal(await preview.isVisible(), true);
  await row.getByText("+", { exact: true }).hover();
  assert.equal(await preview.isVisible(), false, "停用的加號不應顯示預覽");
  await row.getByText("−", { exact: true }).click();
  assert.equal(await details.isVisible(), false);
  await row.getByText("+", { exact: true }).hover();
  assert.equal(await preview.isVisible(), false);
  await row.getByText("+", { exact: true }).click();
  assert.equal(await details.isVisible(), false);
  await row.locator("img").hover();
  assert.equal(await preview.isVisible(), true);
  await row.getByText("−", { exact: true }).hover();
  assert.equal(await preview.isVisible(), false);
  await row.getByText("新生丸", { exact: true }).click();
  assert.equal(await details.isVisible(), true);
  assert.match(await details.innerText(), /SD01-008/);
});

test("滿牌時可在同一位置連按減號兩次，不受驗證訊息影響", async t => {
  const page = await openBuilder(t, { viewport: { width: 1440, height: 900 } });
  const row = page.locator('#mainDeckList [data-id="SD01-008"]');
  const minus = row.getByText("−", { exact: true });
  await minus.scrollIntoViewIfNeeded();
  const { x, y, width, height } = await minus.boundingBox();
  for (let i = 0; i < 2; i++) await page.mouse.click(x + width / 2, y + height / 2);
  assert.equal(await page.locator("#mainDeckTitle").innerText(), "主牌組 48 / 50");
  assert.equal(await row.getByText("2", { exact: true }).isVisible(), true);
});

test("鍵盤可在同一張卡上連續增減", async t => {
  const page = await openBuilder(t);
  const row = page.locator('#mainDeckList [data-id="SD01-008"]');
  await row.getByRole("button", { name: /主牌組減少一張.*新生丸/ }).focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  assert.equal(await page.locator("#mainDeckTitle").innerText(), "主牌組 48 / 50");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Space");
  await page.keyboard.press("Space");
  assert.equal(await page.locator("#mainDeckTitle").innerText(), "主牌組 50 / 50");
  assert.equal(await page.locator("#cardModalBg").isVisible(), false);
});
