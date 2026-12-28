import assert from "node:assert/strict";
import { test, before, after } from "node:test";
import { chromium, type Browser, type Page } from "playwright";
import { translations, locales, cityPath } from "../src/lib/i18n.ts";
import { getCity } from "../src/lib/cities.ts";
import { dutyDateAt } from "../src/lib/duty.ts";

const baseURL = "http://127.0.0.1:8791";
let browser: Browser;
before(async () => {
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

function snapshot(date: string) {
  return {
    updatedAt: date + "T05:01:00Z", dutyDate: date, province: "Antalya",
    pharmacies: [{ name: "Test " + date, district: "Kepez", address: "Test",
      phone: "02421112233", coordinates: { lat: 36.88, lng: 30.7 } }],
  };
}

async function unavailable(page: Page) {
  await page.locator("#stale-notice a").waitFor();
  assert.equal(await page.locator("#stale-notice a").getAttribute("href"), getCity("antalya")!.sourceUrl);
  assert.equal(await page.locator(".card, .mapcard, dialog[open], [data-provider][href], a[href^='tel:']").count(), 0);
  assert.equal(await page.locator(".site-header__meta, .toolbar, main").filter({visible:true}).count(), 0);
}

test("08:00 clears map, nearest, actions and modal. A later deploy restores the list", async () => {
  const page = await openPage();
  let deployed = snapshot("2026-12-31");
  let failures = 0;
  await page.route("**/antalya.json", route => route.fulfill({ json: deployed }));
  await page.route("**/api/antalya", route => {
    failures++;
    return route.fulfill({ status: 503 });
  });
  await page.clock.install({ time: new Date("2027-01-01T04:59:30Z") });
  await page.goto("/en/antalya/");
  await page.locator("#locate-btn").click();
  await page.locator("#nearest .card").waitFor();
  await page.locator("#view-map-btn").click();
  await page.locator(".mapcard [data-directions]").click();
  await page.locator("dialog[open]").waitFor();
  const failed = page.waitForResponse("**/api/antalya");
  await page.clock.fastForward(30_000);
  await failed;
  await unavailable(page);
  assert.equal(await page.locator("body.map-view").count(), 0);
  assert.ok(failures > 0);
  deployed = snapshot("2027-01-01");
  await page.clock.fastForward(61_000);
  await page.getByText("Test 2027-01-01", {exact:true}).first().waitFor();
  await page.locator(".card [data-directions]").click();
  await page.locator("dialog[open]").waitFor();
  // Change wall time without running the overdue timer.
  await page.clock.setFixedTime(new Date("2027-01-02T05:00:00Z"));
  const prevented = await page.locator("[data-provider=google]").evaluate(el =>
    !el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })));
  assert.equal(prevented, true);
  await unavailable(page);
  await page.close();
});

test("future or missing data leaves the official link in each language", async () => {
  for (const locale of locales) {
    const page = await openPage();
    await page.route("**/antalya.json", route => route.fulfill({
      json: locale === "tr" ? null : snapshot("2099-12-31"),
    }));
    await page.route("**/api/antalya", route => route.fulfill({ status: 503 }));
    const failed = page.waitForResponse("**/api/antalya");
    await page.goto(cityPath(locale) + "/");
    await failed;
    await unavailable(page);
    assert.equal(await page.locator("#stale-notice a").innerText(), translations[locale].staleLink);
    await page.close();
  }
});

test("first install caches the list UI and snapshot across languages", async () => {
  const page = await openPage(true);
  const requests: string[] = [];
  page.on("request", r => requests.push(r.url()));
  await page.goto("/en/antalya/");
  await page.locator(".card").first().waitFor();
  assert.ok(!requests.some(url => /api\/antalya|pdfjs|verify\./.test(url)));
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  await page.evaluate(() => localStorage.clear());
  await page.context().setOffline(true);
  await page.goto("/de/antalya/");
  await page.locator(".card").first().waitFor();
  await page.locator(".card [data-directions]").first().click();
  await page.locator("dialog[open]").waitFor();
  await page.close();
});

test("live relay verifies the current PDFs and saves the result offline", async () => {
  const page = await openPage(true);
  await page.context().route("**/antalya.json", route => route.fulfill({ json: snapshot("2000-01-01") }));
  const relay = page.waitForResponse("**/api/antalya", { timeout: 40_000 });
  await page.goto("/en/antalya/");
  assert.ok((await relay).ok());
  await page.locator(".card").first().waitFor();
  const names = await page.locator(".card__name").allTextContents();
  assert.ok(names.length > 5);
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  await page.context().setOffline(true);
  await page.reload();
  await page.locator(".card").first().waitFor();
  assert.deepEqual(await page.locator(".card__name").allTextContents(), names);
  await page.clock.setFixedTime(new Date(dutyDateAt(Date.now()) + "T05:00:00Z").getTime() + 86400000);
  await page.evaluate(() => window.dispatchEvent(new Event("pageshow")));
  await unavailable(page);
  await page.close();
});

test("reconnecting replaces a saved list only with a newer same-shift snapshot", async () => {
  const page = await openPage();
  const saved = snapshot("2026-12-28");
  await page.clock.setFixedTime(new Date("2026-12-28T07:00:00Z"));
  await page.addInitScript(data => {
    localStorage.setItem("eczane.antalya.verified", JSON.stringify(data));
  }, saved);
  let snapshotAvailable = false;
  await page.route("**/antalya.json", route => snapshotAvailable
    ? route.fulfill({ json: saved }) : route.abort());
  await page.goto("/en/antalya/");
  await page.getByText("Test 2026-12-28", { exact: true }).first().waitFor();
  snapshotAvailable = true;
  saved.updatedAt = "2026-12-28T06:00:00Z";
  saved.pharmacies[0].name = "Corrected";
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await page.locator(".card__name", { hasText: "Corrected" }).waitFor();
  assert.equal(await page.locator(".card").count(), 1);
  await page.close();
});
