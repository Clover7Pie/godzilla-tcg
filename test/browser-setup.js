const { before, after } = require("node:test");
const path = require("node:path");
const { chromium } = require("playwright");

let browser;
before(async () => { browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL }); });
after(async () => { await browser?.close(); });

async function openBuilder(t, options) {
  const page = await browser.newPage(options);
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
  return page;
}

module.exports = { openBuilder };
