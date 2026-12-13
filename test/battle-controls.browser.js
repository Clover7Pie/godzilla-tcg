// Run with Playwright installed: node --test test/battle-controls.browser.js
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { chromium } = require("playwright");

let browser;
before(async () => { browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL }); });
after(async () => { await browser?.close(); });

async function startMatch(t) {
  const page = await browser.newPage();
  t.after(() => page.close());
  page.setDefaultTimeout(10000);
  await page.route("**/*", route => {
    const url = new URL(route.request().url());
    const file = url.pathname.slice(1) || "index.html";
    if (url.hostname !== "localhost" || !/^(index\.html|js\/[\w-]+\.js|data\/(cards|decks)\.json|assets\/advance\.svg)$/.test(file)) {
      return route.abort();
    }
    return route.fulfill({ path: path.resolve(__dirname, "..", file) });
  });
  await page.goto("http://localhost/");
  await page.waitForSelector(".deckrow");
  // A repeatable SD01 opening hand with two playable 強襲Ⅰ copies,
  // two higher-grade monsters and two non-monsters.
  await page.evaluate(() => {
    let seed = 5;
    Math.random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  });
  await page.locator("#btnVsAI").click();
  await page.waitForSelector("#screen-game.active #btnRage:enabled");
  return page;
}

test("怒氣和進攻僅亮一個按鈕，再點同一個取消，不消耗手牌", async t => {
  const page = await startMatch(t);
  const rage = page.locator("#btnRage"), advance = page.locator("#btnAdvance");
  const pressed = () => page.locator('#actionBar [aria-pressed="true"]').evaluateAll(nodes => nodes.map(el => el.id));
  await rage.click();
  assert.deepEqual(await pressed(), ["btnRage"]);
  const frame = await rage.evaluate(el => getComputedStyle(el).outline);
  assert.match(frame, /3px solid/);
  assert.equal(await rage.textContent(), "怒氣+1(捨棄手牌1張怪獸)");
  assert.match(await page.locator("#hint").innerText(), /怪獸.*取消/);
  await advance.click();
  assert.deepEqual(await pressed(), ["btnAdvance"]);
  assert.equal(await advance.evaluate(el => getComputedStyle(el).outline), frame);
  await rage.click();
  assert.deepEqual(await pressed(), ["btnRage"]);
  await rage.click();
  assert.deepEqual(await pressed(), []);
  assert.equal(await page.locator("#myHand button").count(), 6);
});

test("連續捨怪獸每次只加一點怒氣，最後一張用完自動取消", async t => {
  const page = await startMatch(t);
  const rage = page.locator("#btnRage");
  const monsters = page.locator('#myHand [data-kind="怪獸"]');
  assert.equal(await monsters.count(), 4);
  await rage.click();
  for (let count = 1; count <= 4; count++) {
    await monsters.first().click();
    await page.waitForSelector("#btnEndMain:enabled");
    assert.equal(await page.locator("#myPlaymat .rage-slot b").textContent(), String(count));
    assert.equal(await monsters.count(), 4 - count);
    assert.equal(await rage.getAttribute("aria-pressed"), count < 4 ? "true" : "false");
  }
  assert.equal(await rage.isDisabled(), true);
});

test("換回合時怒氣暫停，手中仍有怪獸時在下個主要階段恢復", async t => {
  const page = await startMatch(t);
  const rage = page.locator("#btnRage");
  await rage.click();
  await page.locator("#btnEndMain").click();
  assert.equal(await rage.isDisabled(), true);
  assert.equal(await rage.getAttribute("aria-pressed"), "false");
  assert.equal(await page.locator("#myHand .playable").count(), 0);
  // The opposing SD01-005 forces two discards during the AI turn.
  for (const id of ["SD01-015", "SD01-012"]) {
    await page.locator("#choiceModalBg.open .opt-list button").filter({ hasText: id }).click();
  }
  await page.waitForSelector("#btnRage:enabled", { timeout: 15000 });
  assert.equal(await rage.getAttribute("aria-pressed"), "true");
  assert.equal(await page.locator('#myHand .playable:not([data-kind="怪獸"])').count(), 0);
});

test("手牌隨出牌、怒氣、進攻切換可用範圍，誤點不會出牌", async t => {
  const page = await startMatch(t);
  const usable = () => page.locator("#myHand button:enabled").evaluateAll(cards =>
    cards.filter(c => c.getAttribute("aria-disabled") !== "true").map(c => c.dataset.num).sort());
  const rage = page.locator("#btnRage");
  const expected = ["SD01-005", "SD01-005"];
  assert.deepEqual(await usable(), expected);
  await rage.click();
  assert.deepEqual(await usable(), [...expected, "SD01-006", "SD01-007"]);
  await page.locator('#myHand [data-kind="戰略"]').click({ force: true });
  assert.match(await page.locator("#hint").innerText(), /請.*怪獸卡/);
  assert.equal(await rage.getAttribute("aria-pressed"), "true");
  await page.locator("#btnAdvance").click();
  assert.equal((await usable()).length, 6);
  await page.locator("#btnAdvance").click();
  assert.deepEqual(await usable(), expected);
});

test("怪獸只能經由我方場上怪獸確認出現，可改選及取消，不開舊選單", async t => {
  const page = await startMatch(t);
  const hand = page.locator("#myHand button");
  const options = page.locator('#myHand [data-num="SD01-005"]');
  const target = page.locator("#myPlaymat .mat-monster");
  const dialog = page.locator("#choiceModalBg");
  const selected = page.locator('#myHand [aria-pressed="true"]');
  await page.locator('#myHand [data-num="SD01-007"]').click({ force: true });
  assert.equal(await selected.count(), 0);
  assert.equal(await dialog.isVisible(), false);
  await options.first().click();
  assert.equal(await dialog.isVisible(), false);
  assert.equal(await hand.count(), 6);
  assert.equal(await selected.getAttribute("data-uid"), await options.first().getAttribute("data-uid"));
  const gold = await selected.evaluate(el => getComputedStyle(el).outlineColor);
  assert.equal(gold, "rgb(232, 182, 76)");
  assert.ok((await target.evaluate(el => getComputedStyle(el).boxShadow)).includes(gold));
  assert.match(await target.getAttribute("aria-label"), /出現/);
  assert.doesNotMatch(await page.locator("#oppPlaymat .mat-monster").getAttribute("aria-label"), /出現/);
  await options.last().click();
  assert.equal(await selected.getAttribute("data-uid"), await options.last().getAttribute("data-uid"));
  await options.last().click();
  assert.equal(await selected.count(), 0);
  assert.doesNotMatch(await target.getAttribute("aria-label"), /出現/);
  await options.first().click();
  await page.locator("#btnRage").click();
  assert.doesNotMatch(await target.getAttribute("aria-label"), /出現/);
  await page.locator("#btnRage").click();
  await options.first().click();
  const uid = await selected.getAttribute("data-uid");
  await target.click();
  await page.waitForSelector("#btnEndMain:enabled");
  assert.equal(await target.getAttribute("data-field-uid"), uid);
  assert.equal(await hand.count(), 5);
  assert.equal(await selected.count(), 0);
  assert.equal(await page.locator("#myPlaymat .rage-slot b").textContent(), "1");
  assert.equal(await page.locator("#myHand .playable[data-kind='怪獸']").count(), 0);
  await page.locator("#myPlaymat .monster-stack-chip").click();
  assert.equal(await page.locator("#cardModalBg.open .stack-row").count(), 2);
});
