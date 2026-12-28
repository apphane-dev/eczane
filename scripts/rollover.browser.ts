import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test, before, after } from "node:test";
import { chromium, type Browser, type Page } from "playwright";
import { translations, locales, cityPath } from "../src/lib/i18n.ts";
import { getCity } from "../src/lib/cities.ts";

const baseURL = "http://127.0.0.1:8791";
const { end, updatedAt } = JSON.parse(await readFile("dist/duty.json", "utf8"));
const html = await readFile("dist/en/antalya/index.html", "utf8");
const day = 86_400_000;
let browser: Browser;
before(async () => {
  assert.ok(end && html.includes('class="card__name"'), "Build with a scraped roster first");
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM });
});
after(() => browser.close());

async function openPage(offlineSupport = false) {
  const page = await browser.newPage({
    baseURL, serviceWorkers: offlineSupport ? "allow" : "block",
    permissions: ["geolocation"], geolocation: { latitude: 36.88, longitude: 30.7 },
  });
  page.setDefaultTimeout(10_000);
  await page.route("https://**/*", route => route.abort());
  return page;
}

async function unavailable(page: Page) {
  await page.locator("#stale-notice a").waitFor();
  assert.equal(await page.locator("#stale-notice a").getAttribute("href"), getCity("antalya")!.sourceUrl);
  const controls = ".card, .mapcard, dialog[open], a[href^='tel:'], .site-header__meta, .toolbar, main";
  assert.equal(await page.locator(controls).filter({ visible: true }).count(), 0);
  assert.equal(await page.locator("[data-provider][href]").count(), 0);
}

test("08:00 closes the modal and hides nearest and map until a fresh publication", async () => {
  const page = await openPage();
  let published = false;
  let views = 0;
  await page.route("**/en/antalya/", route => {
    views++;
    return route.fulfill({ contentType: "text/html", body: published ? html :
      html.replace(`data-duty-end="${end}"`, `data-duty-end="${end - day}"`) });
  });
  await page.route("**/duty.json", route => published
    ? route.fulfill({ json: { end, updatedAt } }) : route.fulfill({ status: 503 }));
  await page.clock.install({ time: new Date(end - day - 30_000) });
  await page.goto("/en/antalya/");
  await page.locator("#locate-btn").click();
  await page.locator("#nearest .card").first().waitFor();
  await page.locator("#view-map-btn").click();
  await page.locator(".mapcard [data-directions]").first().click();
  await page.locator("dialog[open]").waitFor();
  const failed = page.waitForResponse("**/duty.json");
  await page.clock.fastForward(30_000);
  await failed;
  await unavailable(page);
  assert.equal(await page.locator("body.map-view").count(), 0);
  assert.equal(views, 1);
  published = true;
  await page.clock.fastForward(61_000);
  await page.locator(".card").first().waitFor();
  assert.equal(views, 2);
  await page.locator(".card [data-directions]").first().click();
  await page.locator("dialog[open]").waitFor();
  // Change wall time without running the overdue timer.
  await page.clock.setFixedTime(new Date(end));
  const prevented = await page.locator("[data-provider=google]").evaluate(el =>
    !el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })));
  assert.equal(prevented, true);
  await unavailable(page);
  await page.close();
});

test("future or expired pages show only the official link in each language", async () => {
  for (const locale of locales) {
    const page = await openPage();
    await page.clock.setFixedTime(new Date(locale === "tr" ? end - day - 1 : end));
    const checked = page.waitForResponse("**/duty.json");
    await page.goto(cityPath(locale) + "/");
    await checked;
    await unavailable(page);
    assert.equal(await page.locator("#stale-notice a").innerText(), translations[locale].staleLink);
    await page.close();
  }
});

test("first install caches static cards and actions until the shift ends", async () => {
  const page = await openPage(true);
  await page.clock.setFixedTime(new Date(end - 1000));
  const requests: string[] = [];
  page.on("request", r => requests.push(r.url()));
  await page.goto("/en/antalya/");
  await page.locator(".card").first().waitFor();
  assert.ok(!requests.some(url => /\/api\/|pdfjs|verify\.|duty\.json/.test(url)));
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  await page.context().setOffline(true);
  await page.goto("/de/antalya/");
  await page.locator(".card [data-directions]").first().click();
  await page.locator("dialog[open]").waitFor();
  await page.clock.setFixedTime(new Date(end));
  await page.evaluate(() => window.dispatchEvent(new Event("pageshow")));
  await unavailable(page);
  await page.reload();
  await unavailable(page);
  await page.close();
});

test("reconnect loads a corrected static page once", async () => {
  const page = await openPage();
  await page.clock.setFixedTime(new Date(end - 1000));
  let views = 0;
  await page.route("**/en/antalya/", route => route.fulfill({
    contentType: "text/html", body: ++views === 1
      ? html.replace(`data-updated-at="${updatedAt}"`, 'data-updated-at="2000-01-01T00:00:00Z"')
      : html,
  }));
  await page.goto("/en/antalya/");
  const loaded = page.waitForEvent("load");
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await loaded;
  await page.locator(".card").first().waitFor();
  assert.equal(views, 2);
  await page.close();
});

test("without scripts the chamber link is visible and all actions stay hidden", async () => {
  const page = await browser.newPage({ baseURL, javaScriptEnabled: false });
  await page.route("https://**/*", route => route.abort());
  await page.goto("/en/antalya/");
  await unavailable(page);
  await page.close();
});
